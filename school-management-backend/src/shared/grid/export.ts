import { createRequire } from 'node:module';
import { finished } from 'node:stream/promises';
import type { Response } from 'express';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import type { WhereOptions } from 'sequelize';
import { z } from 'zod';
import type { AuthContext } from '../auth-context.ts';
import { audit } from '../audit.ts';
import { badRequest, forbidden, unprocessable } from '../errors.ts';
import { readAs, type ApiRouter } from '../http/router.ts';
import type { Permission } from '../rbac/catalogue.ts';
import { summarize, type SummaryQuery } from './summary.ts';
import { gridQuerySchema, runGrid, visibleFields, type GridDefinition, type GridField, type GridQuery } from './grid.ts';

const require = createRequire(import.meta.url);
export const pdfFonts = {
  regular: require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans.ttf'),
  bold: require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf'),
};
/** Waits until the file is sent. Otherwise the router would think nothing was answered and add its own reply. */
export async function endPdf(doc: PDFKit.PDFDocument, res: Response) {
  const sent = finished(res);
  doc.end();
  await sent;
}
const MAX_ROWS = { csv: 50_000, xlsx: 50_000, pdf: 2_000 };
const exportQuery = gridQuerySchema.extend({
  format: z.enum(['csv', 'xlsx', 'pdf']),
  columns: z.string().max(1000).optional(),
});

function display(field: GridField, value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 16).replace('T', ' ');
  if (field.type === 'boolean') return value ? 'Yes' : 'No';
  if (field.type === 'enum') return String(value).replaceAll('_', ' ').replace(/^./, (m) => m.toUpperCase());
  return typeof value === 'object' ? JSON.stringify(value) : String(value as string | number);
}
/** Spreadsheets run text that starts with these characters as a formula. */
export const csvCell = (field: GridField, value: unknown) => {
  let text = display(field, value);
  if (field.type !== 'number' && field.type !== 'money' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

async function* batches(def: GridDefinition, query: GridQuery, auth: AuthContext, scope?: WhereOptions) {
  for (let page = 1; ; page++) {
    const { rows, meta } = await runGrid(def, { ...query, page, pageSize: 1000 }, auth, scope);
    if (rows.length) yield rows;
    if (page * 1000 >= meta.total) return;
  }
}

async function exportGrid(def: GridDefinition, query: z.output<typeof exportQuery>, auth: AuthContext, res: Response, scope?: WhereOptions) {
  const allowed = visibleFields(def, auth);
  const requested = query.columns?.split(',').filter(Boolean) ?? allowed;
  const unknown = requested.find((k) => !allowed.includes(k));
  if (unknown) throw badRequest(`Unknown column: ${unknown}`);
  const columns = requested.map((key) => ({ key, field: def.fields[key]! }));
  const { meta } = await runGrid(def, { ...query, page: 1, pageSize: 1 }, auth, scope);
  const limit = MAX_ROWS[query.format];
  if (meta.total > limit) throw unprocessable(`This export has ${meta.total} rows. The limit for ${query.format.toUpperCase()} is ${limit}. Add a filter and try again.`);

  await audit({ action: 'export', entityType: def.name, summary: `${query.format.toUpperCase()}, ${meta.total} rows` });
  res.setHeader('Content-Disposition', `attachment; filename="${def.name}-${new Date().toISOString().slice(0, 10)}.${query.format}"`);
  res.setHeader('Cache-Control', 'no-store');

  if (query.format === 'csv') {
    res.type('text/csv; charset=utf-8');
    res.write(`\uFEFF${columns.map((c) => csvCell({ label: '', type: 'text' }, c.field.label)).join(',')}\r\n`);
    for await (const rows of batches(def, query, auth, scope))
      res.write(rows.map((r) => columns.map((c) => csvCell(c.field, r[c.key])).join(',')).join('\r\n') + '\r\n');
    res.end();
    return;
  }
  if (query.format === 'xlsx') {
    res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    const book = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: res, useStyles: true });
    const sheet = book.addWorksheet(def.title.slice(0, 31), { views: [{ state: 'frozen', ySplit: 1 }] });
    sheet.columns = columns.map((c) => ({ header: c.field.label, key: c.key, width: Math.max(14, c.field.label.length + 4), style: c.field.type === 'money' ? { numFmt: '#,##0.00' } : {} }));
    sheet.getRow(1).font = { bold: true };
    for await (const rows of batches(def, query, auth, scope))
      for (const r of rows)
        sheet.addRow(columns.map((c) => (r[c.key] !== null && (c.field.type === 'number' || c.field.type === 'money') ? Number(r[c.key]) : display(c.field, r[c.key])))).commit();
    await book.commit();
    return;
  }
  res.type('application/pdf');
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 32 });
  doc.pipe(res);
  const width = (doc.page.width - 64) / columns.length;
  const line = (cells: string[], font: string) => {
    if (doc.y > doc.page.height - 56) { doc.addPage(); header(); }
    const y = doc.y;
    doc.font(font).fontSize(7.5).fillColor('#0F172A');
    cells.forEach((text, i) => doc.text(text, 32 + i * width, y, { width: width - 6, height: 10, ellipsis: true, lineBreak: false }));
    doc.moveTo(32, y + 13).lineTo(doc.page.width - 32, y + 13).lineWidth(0.4).strokeColor('#E2E8F0').stroke();
    doc.x = 32;
    doc.y = y + 17;
  };
  const header = () => line(columns.map((c) => c.field.label), pdfFonts.bold);
  doc.font(pdfFonts.bold).fontSize(13).fillColor('#172554').text(def.title);
  doc.font(pdfFonts.regular).fontSize(8).fillColor('#64748B').text(`${meta.total} rows, generated ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`).moveDown();
  header();
  for await (const rows of batches(def, query, auth, scope)) for (const r of rows) line(columns.map((c) => display(c.field, r[c.key])), pdfFonts.regular);
  await endPdf(doc, res);
}

interface GridRouteOptions {
  access: 'school' | 'platform';
  permission: Permission | readonly Permission[];
  scope?: (auth: AuthContext) => WhereOptions | undefined | Promise<WhereOptions | undefined>;
}
/** Every grid by the address of its list. */
export const gridRegistry = new Map<string, { def: GridDefinition; options: GridRouteOptions }>();
/** Counts and totals over a grid, with the access check and record scope of its list. */
export async function summarizeRoute(auth: AuthContext, path: string, query: SummaryQuery) {
  const grid = gridRegistry.get(path);
  if (!grid) throw new Error(`No grid at ${path}`);
  const { access, permission, scope } = grid.options;
  return readAs(auth, { access, permission }, async () => summarize(grid.def, query, auth, await scope?.(auth)));
}
/** Adds the list endpoint and its export, sharing one definition and one record scope. */
export function gridRoutes(r: ApiRouter, path: string, def: GridDefinition, options: GridRouteOptions) {
  const { access, permission, scope } = options;
  const base = path === '/' ? '' : path;
  gridRegistry.set(`${r.prefix}${base}`, { def, options });
  r.get(path, { access, permission, query: gridQuerySchema }, async ({ query, auth }) => runGrid(def, query, auth, await scope?.(auth)));
  r.get(`${base}/export`, { access, permission, query: exportQuery }, async ({ query, auth, res }) => {
    if (access === 'school' && !auth.can('reports.export')) throw forbidden('You do not have permission to export data');
    return exportGrid(def, query, auth, res, await scope?.(auth));
  });
}
