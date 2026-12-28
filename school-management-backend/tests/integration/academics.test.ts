import { beforeAll, describe, expect, it } from 'vitest';
import { AcademicSession, AuditLog, ClassSubject } from '../../src/database/models/index.ts';
import { runAsSchool } from '../../src/shared/context.ts';
import { makeSchool, signIn, type TestSchool } from '../helpers/factory.ts';

let school: TestSchool;
let admin: Awaited<ReturnType<typeof signIn>>;
const add = async (path: string, body: object) => {
  const res = await admin.post(path, body);
  expect([path, res.status, res.body.error]).toEqual([path, 201, undefined]);
  return res.body.data as { id: string };
};
beforeAll(async () => { school = await makeSchool(); admin = await signIn(school, ['school_admin']); });

describe('sessions', () => {
  it('rejects overlaps and keeps exactly one current session', async () => {
    const one = await add('/academics/sessions', { name: '2026-27', startsOn: '2026-04-01', endsOn: '2027-03-31' });
    const two = await add('/academics/sessions', { name: '2027-28', startsOn: '2027-04-01', endsOn: '2028-03-31' });
    expect((await admin.post('/academics/sessions', { name: 'Clash', startsOn: '2027-03-01', endsOn: '2027-06-01' })).status).toBe(422);
    expect((await admin.post('/academics/sessions', { name: 'Backwards', startsOn: '2030-03-01', endsOn: '2029-06-01' })).status).toBe(422);
    const results = await Promise.all([one, two, one, two].map((s) => admin.put(`/academics/sessions/${s.id}/current`)));
    expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    expect(await runAsSchool(school.id, () => AcademicSession.count({ where: { isCurrent: true } }))).toBe(1);
  });
});
describe('classes', () => {
  it('allows the same section name in two classes but not twice in one', async () => {
    const [x, y] = [await add('/academics/classes', { name: 'Class 1', code: 'c1' }), await add('/academics/classes', { name: 'Class 2', code: 'c2' })];
    const section = await add('/academics/sections', { classId: x.id, name: 'A' });
    await add('/academics/sections', { classId: y.id, name: 'A' });
    expect((await admin.post('/academics/sections', { classId: x.id, name: 'a' })).status).toBe(409);
    expect((await admin.patch(`/academics/sections/${section.id}`, { classId: y.id })).status).toBe(422);
    const removal = await admin.delete(`/academics/classes/${x.id}`);
    expect([removal.status, removal.body.error.message]).toEqual([409, 'This record is in use and cannot be removed']);
    expect((await admin.get('/academics/classes')).body.data[0]).toMatchObject({ name: 'Class 1', sections: ['A'] });
  });
  it('changes only the fields that were sent', async () => {
    const c = await add('/academics/classes', { name: 'Class 9', code: 'c9', sortOrder: 9, isActive: false });
    expect((await admin.patch(`/academics/classes/${c.id}`, { name: 'Class IX' })).body.data).toMatchObject({ name: 'Class IX', sortOrder: 9, isActive: false });
    const logs = await runAsSchool(school.id, () => AuditLog.findAll({ where: { action: 'class.update', entityId: c.id } }));
    expect(logs).toMatchObject([{ before: { name: 'Class 9' }, after: { name: 'Class IX' } }]);
  });
  it('keeps the rows of subjects that stay assigned', async () => {
    const c = await add('/academics/classes', { name: 'Class 3', code: 'c3' });
    const [m, e, h] = await Promise.all(['Maths', 'English', 'Hindi'].map((name) => add('/academics/subjects', { name, code: name })));
    const put = (...subjects: object[]) => admin.put(`/academics/classes/${c.id}/subjects`, { subjects });
    const rowFor = (subjectId: string) => runAsSchool(school.id, () => ClassSubject.findOne({ where: { classId: c.id, subjectId } }));
    await put({ subjectId: m!.id }, { subjectId: e!.id });
    const before = await rowFor(m!.id);
    expect((await put({ subjectId: m!.id, isElective: true }, { subjectId: h!.id })).status).toBe(200);
    expect(await rowFor(m!.id)).toMatchObject({ id: before!.id, isElective: true });
    expect(await rowFor(e!.id)).toBeNull();
  });
});
describe('fee structures', () => {
  it('adds up exactly and stays within the session', async () => {
    const session = (await admin.get('/academics/sessions?sort=startsOn:asc')).body.data[0] as { id: string };
    const c = await add('/academics/classes', { name: 'Class 4', code: 'c4' });
    const [tuition, lab] = [await add('/fee-setup/categories', { name: 'Tuition' }), await add('/fee-setup/categories', { name: 'Lab' })];
    const body = (over: object = {}) => ({
      sessionId: session.id, classId: c.id, name: 'Annual', items: [{ categoryId: tuition.id, amount: '0.10' }, { categoryId: lab.id, amount: '0.2' }],
      installments: [{ name: 'Term 1', dueOn: '2026-05-01', amount: '0.1' }, { name: 'Term 2', dueOn: '2026-10-01', amount: '0.20' }], ...over,
    });
    const created = await add('/fee-setup/structures', body());
    expect(created).toMatchObject({ totalAmount: '0.30' });
    const mismatch = await admin.post('/fee-setup/structures', body({ name: 'Bad', installments: [{ name: 'One', dueOn: '2026-05-01', amount: '0.31' }] }));
    expect(mismatch.body.error.details[0].message).toBe('Installments add up to 0.31, but the fees add up to 0.30');
    expect((await admin.post('/fee-setup/structures', body({ name: 'Late', installments: [{ name: 'One', dueOn: '2027-05-01', amount: '0.30' }] }))).status).toBe(422);
    expect((await admin.post('/fee-setup/structures', body())).status).toBe(409);
    const updated = await admin.put(`/fee-setup/structures/${created.id}`, body({ items: [{ categoryId: tuition.id, amount: '500' }], installments: [{ name: 'All', dueOn: '2026-05-01', amount: '500' }] }));
    expect(updated.body.data.totalAmount).toBe('500.00');
    const detail = (await admin.get(`/fee-setup/structures/${created.id}`)).body.data;
    expect([detail.items.length, detail.installments.map((i: { name: string }) => i.name)]).toEqual([1, ['All']]);
    expect((await admin.delete(`/fee-setup/categories/${tuition.id}`)).status).toBe(409);
    for (const amount of ['-5', '0', '1.999', '1e3', 5]) expect((await admin.post('/fee-setup/structures', body({ items: [{ categoryId: tuition.id, amount }] }))).status).toBe(400);
  });
});
