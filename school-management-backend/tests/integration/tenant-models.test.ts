import { Op } from 'sequelize';
import { beforeAll, describe, expect, it } from 'vitest';
import { inTransaction, sequelize, tenantQuery } from '../../src/database/connection.ts';
import { tenantModels } from '../../src/database/define.ts';
import { ClassSubject, Department, SchoolClass, Section, StoredFile, Subject, User } from '../../src/database/models/index.ts';
import { MissingTenantContextError, runAsPlatform, runAsSchool } from '../../src/shared/context.ts';
import { makeSchool, type TestSchool } from '../helpers/factory.ts';

let a: TestSchool;
let b: TestSchool;
let classA: string;
beforeAll(async () => {
  [a, b] = [await makeSchool('A'), await makeSchool('B')];
  classA = await runAsSchool(a.id, async () => {
    const row = await SchoolClass.create({ name: 'Class A', code: 'A', sortOrder: 5 });
    await Section.create({ classId: row.id, name: 'S1' });
    return row.id;
  });
});

it('keeps a snapshot unchanged when the record changes', () => {
  const row = Department.build({ name: 'Before' });
  const before = row.get({ plain: true });
  row.set('name', 'After');
  expect([before.name, row.name]).toEqual(['Before', 'After']);
});

describe('tenant guard on models', () => {
  it.each([...tenantModels.keys()])('%s refuses every query without a context', async (name) => {
    const { model } = tenantModels.get(name)!;
    await expect(model.findAll()).rejects.toThrow(MissingTenantContextError);
    await expect(model.count()).rejects.toThrow(MissingTenantContextError);
    await expect(model.update({ id: 'x' }, { where: { id: 'x' } })).rejects.toThrow(MissingTenantContextError);
    await expect(model.destroy({ where: { id: 'x' } })).rejects.toThrow(MissingTenantContextError);
  });

  it('hides another school from every read path', async () => {
    await runAsSchool(b.id, async () => {
      expect(await SchoolClass.findByPk(classA)).toBeNull();
      expect(await SchoolClass.findOne({ where: { id: classA } })).toBeNull();
      expect(await SchoolClass.findAll({ where: { [Op.or]: [{ id: classA }, { schoolId: a.id }] } })).toEqual([]);
      expect(await SchoolClass.count()).toBe(0);
      expect(await SchoolClass.findAndCountAll()).toMatchObject({ count: 0, rows: [] });
      expect(await SchoolClass.sum('sortOrder')).toBeFalsy();
      expect(await SchoolClass.max('sortOrder')).toBeFalsy();
      expect(await Section.findAll({ include: [{ association: 'class' }] })).toEqual([]);
      expect(await tenantQuery('SELECT id FROM classes WHERE school_id = :schoolId')).toEqual([]);
    });
  });

  it('cannot change another school through any write path', async () => {
    await runAsSchool(b.id, async () => {
      expect(await SchoolClass.update({ name: 'Taken' }, { where: { id: classA } })).toEqual([0]);
      expect(await SchoolClass.destroy({ where: { id: classA } })).toBe(0);
      await SchoolClass.increment('sortOrder', { where: { id: classA } });
      await expect(SchoolClass.create({ name: 'X', code: 'X', schoolId: a.id })).rejects.toThrow(/another school/);
      await expect(SchoolClass.bulkCreate([{ name: 'X', code: 'X', schoolId: a.id }])).rejects.toThrow(/another school/);
      await expect(SchoolClass.destroy({ truncate: true })).rejects.toThrow(/truncated/);
    });
    const loaded = await runAsSchool(a.id, () => SchoolClass.findByPk(classA));
    await expect(runAsSchool(b.id, () => loaded!.update({ name: 'Taken' }))).rejects.toThrow(/another school/);
    await expect(runAsSchool(b.id, () => loaded!.destroy())).rejects.toThrow(/another school/);
    const fresh = await runAsSchool(a.id, () => SchoolClass.findByPk(classA));
    expect(fresh).toMatchObject({ name: 'Class A', sortOrder: 5 });
  });

  it('scopes soft delete and restore', async () => {
    const file = await runAsSchool(a.id, () => StoredFile.create({ storageKey: `${a.id}/k`, originalName: 'f', mimeType: 'image/png', size: 1, category: 'logo' }));
    const where = { id: file.id };
    await runAsSchool(b.id, () => StoredFile.destroy({ where }));
    expect(await runAsSchool(a.id, () => StoredFile.count({ where }))).toBe(1);
    await runAsSchool(a.id, () => StoredFile.destroy({ where }));
    await runAsSchool(b.id, () => StoredFile.restore({ where }));
    expect(await runAsSchool(a.id, () => StoredFile.count({ where }))).toBe(0);
    await runAsSchool(a.id, () => StoredFile.restore({ where }));
    expect(await runAsSchool(a.id, () => StoredFile.count({ where }))).toBe(1);
  });

  it('cannot move a row to another school', async () => {
    await runAsSchool(a.id, () => expect(SchoolClass.update({ schoolId: b.id }, { where: { id: classA } })).rejects.toThrow());
  });

  it('lets MySQL reject cross-school links even in platform mode', async () => {
    const subject = await runAsSchool(b.id, () => Subject.create({ name: 'Maths', code: 'M' }));
    await expect(runAsSchool(b.id, () => Section.create({ classId: classA, name: 'S9' }))).rejects.toThrow(/foreign key/i);
    await expect(runAsPlatform(() => ClassSubject.create({ schoolId: b.id, classId: classA, subjectId: subject.id }))).rejects.toThrow(/foreign key/i);
  });

  it('requires :schoolId in raw queries', () => {
    expect(() => tenantQuery('SELECT * FROM users')).toThrow(/:schoolId/);
  });

  it('keeps concurrent contexts apart', async () => {
    const counts = await Promise.all(Array.from({ length: 30 }, (_, i) => runAsSchool(i % 2 ? a.id : b.id, () => SchoolClass.count())));
    expect(counts).toEqual(Array.from({ length: 30 }, (_, i) => (i % 2 ? 1 : 0)));
  });
});

describe('transactions', () => {
  it('rolls back nested work that never mentions the transaction', async () => {
    await runAsSchool(a.id, async () => {
      await expect(inTransaction(async () => {
        await Department.create({ name: 'Ghost' });
        await inTransaction(() => Department.create({ name: 'Nested ghost' }));
        throw new Error('stop');
      })).rejects.toThrow('stop');
      expect(await Department.count({ where: { name: ['Ghost', 'Nested ghost'] } })).toBe(0);
    });
  });
});

describe('schema', () => {
  it('matches the models', async () => {
    const [rows] = (await sequelize.query(
      "SELECT table_name AS t, column_name AS c, is_nullable AS n, extra AS e FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name <> 'schema_migrations'",
    )) as [{ t: string; c: string; n: string; e: string }[], unknown];
    const db = new Map<string, string>(rows.filter((r) => !r.e.includes('GENERATED')).map((r) => [`${r.t}.${r.c}`, r.n]));
    const problems: string[] = [];
    for (const model of Object.values(sequelize.models)) {
      for (const attribute of Object.values(model.getAttributes())) {
        const key = `${model.getTableName() as string}.${attribute.field}`;
        const nullable = db.get(key);
        if (!nullable) problems.push(`missing column ${key}`);
        else if (attribute.allowNull !== undefined && (nullable === 'YES') !== attribute.allowNull) problems.push(`nullability differs ${key}`);
        db.delete(key);
      }
    }
    expect([...problems, ...[...db.keys()].map((k) => `no model attribute ${k}`)]).toEqual([]);
  });
  it('scopes every tenant table to a school', async () => {
    expect(await runAsPlatform(() => User.count({ where: { userType: 'staff', schoolId: null } }))).toBe(0);
    for (const { model, tenancy } of tenantModels.values()) if (tenancy === 'required') expect(model.getAttributes()).toHaveProperty('schoolId');
  });
});
