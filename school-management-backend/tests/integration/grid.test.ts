import ExcelJS from 'exceljs';
import { beforeAll, describe, expect, it } from 'vitest';
import { User } from '../../src/database/models/index.ts';
import { runAsSchool } from '../../src/shared/context.ts';
import { csvCell } from '../../src/shared/grid/export.ts';
import { makeSchool, signIn, unique, type TestSchool } from '../helpers/factory.ts';

let school: TestSchool;
let admin: Awaited<ReturnType<typeof signIn>>;
const names = ['Asha', 'Bala', 'Chitra', 'Dev', 'Esha_1', 'Esha%2'];
beforeAll(async () => {
  school = await makeSchool();
  admin = await signIn(school, ['school_admin']);
  await runAsSchool(school.id, () => User.bulkCreate(names.map((name, i) => ({ name, email: `${unique('g')}@example.test`, userType: 'staff' as const, status: i % 2 ? ('active' as const) : ('invited' as const), phone: i === 0 ? '=1+1' : null }))));
});
const list = async (params: Record<string, string>) => admin.get(`/users?${new URLSearchParams(params).toString()}`);
const filter = (f: object) => ({ filter: JSON.stringify(f) });
const only = { op: 'and', conditions: [{ field: 'email', operator: 'starts_with', value: 'g' }] };
const got = (r: { body: { data: { name: string }[] } }) => r.body.data.map((d) => d.name);

describe('grid queries', () => {
  it('pages with a total and stable order', async () => {
    const one = await list({ ...filter(only), pageSize: '4', sort: 'status:asc,name:desc' });
    const two = await list({ ...filter(only), pageSize: '4', page: '2', sort: 'status:asc,name:desc' });
    expect(one.body.meta).toEqual({ page: 1, pageSize: 4, total: 6 });
    expect([...got(one), ...got(two)]).toEqual(['Esha%2', 'Dev', 'Bala', 'Esha_1', 'Chitra', 'Asha']);
  });
  it('treats wildcard characters as text', async () => {
    expect(got(await list({ search: 'esha%' }))).toEqual(['Esha%2']);
    expect(got(await list({ search: 'a_1' }))).toEqual(['Esha_1']);
  });
  it('combines nested AND and OR groups', async () => {
    const res = await list({ ...filter({ op: 'and', conditions: [...only.conditions, { field: 'status', operator: 'in', value: ['invited'] },
      { op: 'or', conditions: [{ field: 'name', operator: 'equals', value: 'Asha' }, { field: 'name', operator: 'contains', value: 'hit' }] }] }), sort: 'name:asc' });
    expect(got(res)).toEqual(['Asha', 'Chitra']);
  });
  it('filters timestamps by whole day', async () => {
    const today = new Date().toISOString().slice(0, 10);
    expect((await list(filter({ op: 'and', conditions: [...only.conditions, { field: 'createdAt', operator: 'equals', value: today }] }))).body.meta.total).toBe(6);
    expect((await list(filter({ op: 'and', conditions: [...only.conditions, { field: 'createdAt', operator: 'gt', value: today }] }))).body.meta.total).toBe(0);
  });
  it.each([
    ['unknown sort', { sort: 'passwordHash:asc' }], ['SQL in sort', { sort: 'name;DROP TABLE users:asc' }], ['bad direction', { sort: 'name:sideways' }],
    ['unknown filter', filter({ op: 'and', conditions: [{ field: 'passwordHash', operator: 'contains', value: 'a' }] })],
    ['prototype key', filter({ op: 'and', conditions: [{ field: 'constructor', operator: 'equals', value: 'a' }] })],
    ['bad operator', filter({ op: 'and', conditions: [{ field: 'name', operator: 'gt', value: 'a' }] })],
    ['object value', filter({ op: 'and', conditions: [{ field: 'name', operator: 'equals', value: { $ne: 1 } }] })],
    ['bad JSON', { filter: '{' }], ['page size', { pageSize: '100000' }],
  ])('rejects %s', async (_n, params) => {
    expect((await list(params as Record<string, string>)).status).toBe(400);
  });
});

describe('export', () => {
  const url = (p: Record<string, string>) => `/users/export?${new URLSearchParams({ ...filter(only), ...p }).toString()}`;
  it('writes CSV with filters, chosen columns and formula protection', async () => {
    const res = await admin.get(url({ format: 'csv', columns: 'name,phone', sort: 'name:asc' }));
    expect(res.text.replace('\uFEFF', '').split('\r\n').slice(0, 3)).toEqual(['Name,Phone', "Asha,'=1+1", 'Bala,']);
    expect(csvCell({ label: '', type: 'money' }, '-5.00')).toBe('-5.00');
    expect(csvCell({ label: '', type: 'text' }, 'a "b", c')).toBe('"a ""b"", c"');
  });
  it.each(['xlsx', 'pdf'])('writes a valid %s file', async (format) => {
    const res = await admin.get(url({ format })).buffer(true).parse((r, cb) => {
      const parts: Buffer[] = [];
      r.on('data', (d: Buffer) => parts.push(d));
      r.on('end', () => cb(null, Buffer.concat(parts)));
    });
    const body = res.body as Buffer;
    if (format === 'pdf') expect(body.subarray(0, 5).toString()).toBe('%PDF-');
    else {
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(body as never);
      expect(book.worksheets[0]!.rowCount).toBe(7);
    }
  });
  it('needs the export permission and known columns', async () => {
    const principal = await signIn(school, ['principal']);
    expect((await principal.get(url({ format: 'csv' }))).status).toBe(200);
    expect((await admin.get(url({ format: 'csv', columns: 'passwordHash' }))).status).toBe(400);
    const role = await admin.post('/roles', { name: 'Viewer', permissions: ['user.view', 'announcement.view', 'leave.apply'] });
    const viewer = await signIn(school, ['staff']);
    await admin.put(`/users/${viewer.user.id}/roles`, { roleIds: [role.body.data.id] });
    expect((await viewer.get('/users')).status).toBe(200);
    expect((await viewer.get(url({ format: 'csv' }))).status).toBe(403);
  });
});

describe('saved views', () => {
  it('belong to one user and allow one default', async () => {
    const first = await admin.post('/grid-views', { module: 'users', name: 'Mine', isDefault: true, state: { density: 'compact' } });
    expect(first.status).toBe(201);
    await admin.post('/grid-views', { module: 'users', name: 'Other', isDefault: true, state: {} });
    const mine = (await admin.get('/grid-views?module=users')).body.data as { name: string; isDefault: boolean }[];
    expect(mine.filter((v) => v.isDefault).map((v) => v.name)).toEqual(['Other']);
    const stranger = await signIn(school, ['school_admin']);
    expect((await stranger.get('/grid-views?module=users')).body.data).toEqual([]);
    expect((await stranger.delete(`/grid-views/${first.body.data.id}`)).status).toBe(404);
    expect((await admin.post('/grid-views', { module: 'users', name: 'Bad', state: { evil: 1 } })).status).toBe(400);
  });
});

describe('files', () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  it('stores by content type and serves to the same school only', async () => {
    const up = await admin.request('post', '/files?category=logo').attach('file', png, { filename: '../../evil.html', contentType: 'text/html' });
    expect(up.status).toBe(201);
    expect(up.body.data).toMatchObject({ name: 'evil.png', mimeType: 'image/png' });
    const down = await admin.get(`/files/${up.body.data.id}`);
    expect(down.headers['content-type']).toBe('image/png');
    expect(Buffer.compare(down.body as Buffer, png)).toBe(0);
  });
  it('refuses disguised content, missing permission and server-only categories', async () => {
    const html = Buffer.from('<html><script>alert(1)</script></html>');
    expect((await admin.request('post', '/files?category=logo').attach('file', html, { filename: 'a.png', contentType: 'image/png' })).status).toBe(400);
    expect((await admin.request('post', '/files?category=receipt').attach('file', png, 'a.png')).status).toBe(400);
    const teacher = await signIn(school, ['teacher']);
    expect((await teacher.request('post', '/files?category=logo').attach('file', png, 'a.png')).status).toBe(403);
  });
});
