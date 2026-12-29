import type { Response } from 'express';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { csvCell, endPdf, pdfFonts } from '../../shared/grid/export.ts';

type Cell = string | number | null;
export interface ReportTable {
  title: string;
  columns: string[];
  /** Numbers stay numbers, so a spreadsheet can add them up. */
  rows: Cell[][];
  /** Which columns hold amounts: every number, or the listed positions */
  money?: true | number[];
}
interface ReportFile { school: string; title: string; date: string; tables: ReportTable[] }

const isMoney = (t: ReportTable, i: number) => (t.money === true ? i > 0 : (t.money?.includes(i) ?? false));
const show = (t: ReportTable, cell: Cell, i: number) =>
  cell === null ? '–' : typeof cell !== 'number' ? cell : cell.toLocaleString('en-IN', isMoney(t, i) ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 2 });

function csv({ tables }: ReportFile, res: Response) {
  const line = (cells: Cell[]) => cells.map((c) => csvCell({ label: '', type: typeof c === 'number' ? 'number' : 'text' }, c)).join(',');
  res.type('text/csv; charset=utf-8').send(`\uFEFF${tables.map((t) => [line([t.title]), line(t.columns), ...t.rows.map(line)].join('\r\n')).join('\r\n\r\n')}\r\n`);
}
async function xlsx({ tables }: ReportFile, res: Response) {
  const book = new ExcelJS.Workbook();
  for (const t of tables) {
    const sheet = book.addWorksheet(t.title.slice(0, 31), { views: [{ state: 'frozen', ySplit: 1 }] });
    sheet.addRow(t.columns).font = { bold: true };
    sheet.addRows(t.rows);
    t.columns.forEach((name, i) => Object.assign(sheet.getColumn(i + 1), { width: Math.max(14, name.length + 4), ...(isMoney(t, i) ? { numFmt: '#,##0.00' } : {}) }));
  }
  res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(Buffer.from(await book.xlsx.writeBuffer()));
}
async function pdf({ school, title, date, tables }: ReportFile, res: Response) {
  res.type('application/pdf');
  const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: title } });
  doc.pipe(res);
  const inner = doc.page.width - 80;
  const room = (height: number) => { if (doc.y + height > doc.page.height - 50) doc.addPage(); };
  doc.font(pdfFonts.bold).fontSize(15).fillColor('#0F172A').text(title);
  doc.font(pdfFonts.regular).fontSize(9).fillColor('#64748B').text(`${school}, ${date}`).moveDown(1.5);
  for (const t of tables) {
    const first = inner * (t.columns.length > 4 ? 0.28 : 0.4);
    const rest = (inner - first) / (t.columns.length - 1);
    const row = (cells: string[], bold: boolean) => {
      const y = doc.y;
      doc.font(bold ? pdfFonts.bold : pdfFonts.regular).fontSize(8.5).fillColor(bold ? '#475569' : '#0F172A');
      cells.forEach((text, i) => doc.text(text, 40 + (i ? first + (i - 1) * rest : 0), y, { width: (i ? rest : first) - 6, height: 11, ellipsis: true, lineBreak: false, align: i ? 'right' : 'left' }));
      doc.moveTo(40, y + 15).lineTo(40 + inner, y + 15).lineWidth(bold ? 0.8 : 0.4).strokeColor(bold ? '#94A3B8' : '#E2E8F0').stroke();
      doc.x = 40;
      doc.y = y + 20;
    };
    room(80);
    doc.font(pdfFonts.bold).fontSize(11).fillColor('#0F172A').text(t.title, 40).moveDown(0.5);
    row(t.columns, true);
    for (const cells of t.rows) { const before = doc.page; room(20); if (doc.page !== before) row(t.columns, true); row(cells.map((c, i) => show(t, c, i)), false); }
    if (!t.rows.length) doc.font(pdfFonts.regular).fontSize(9).fillColor('#64748B').text('Nothing recorded yet', 40);
    doc.moveDown(1.5);
  }
  await endPdf(doc, res);
}
export const REPORT_FORMATS = ['csv', 'xlsx', 'pdf'] as const;
export const sendReport = async (format: (typeof REPORT_FORMATS)[number], file: ReportFile, name: string, res: Response) => {
  res.setHeader('Content-Disposition', `attachment; filename="${name}-${file.date}.${format}"`);
  res.setHeader('Cache-Control', 'no-store');
  await { csv, xlsx, pdf }[format](file, res);
};
