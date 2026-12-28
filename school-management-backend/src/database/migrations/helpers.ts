import type { QueryInterface } from 'sequelize';

export interface Migration {
  name: string;
  up: (qi: QueryInterface) => Promise<void>;
  down: (qi: QueryInterface) => Promise<void>;
}

export const ID = 'CHAR(36) CHARACTER SET ascii COLLATE ascii_bin';
const engine = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci';

interface TableOptions { softDelete?: boolean; appendOnly?: boolean }

const stamps = ({ softDelete, appendOnly }: TableOptions) => [
  'created_at DATETIME NOT NULL',
  ...(appendOnly ? [] : ['updated_at DATETIME NOT NULL']),
  ...(softDelete ? ['deleted_at DATETIME NULL'] : []),
];

/** `{id}` in a definition expands to the UUID column type. */
export function table(name: string, definitions: string[], options: TableOptions = {}) {
  const lines = [`id {id} NOT NULL PRIMARY KEY`, ...definitions.filter((d) => !isKey(d)), ...stamps(options), ...definitions.filter(isKey)];
  return `CREATE TABLE ${name} (\n  ${lines.join(',\n  ').replaceAll('{id}', ID)}\n) ${engine}`;
}
const isKey = (d: string) => /^(UNIQUE|KEY|CONSTRAINT|FOREIGN|CHECK)/.test(d);

/** A school-owned table. (school_id, id) is unique so other tables can reference it with a composite key. */
export function tenantTable(name: string, definitions: string[], options: TableOptions = {}) {
  return table(name, [
    'school_id {id} NOT NULL',
    ...definitions,
    `UNIQUE KEY uq_${name}_tenant (school_id, id)`,
    `CONSTRAINT fk_${name}_school FOREIGN KEY (school_id) REFERENCES schools (id)`,
  ], options);
}

/** Foreign key that also pins the school, so a row can never point at another school's record. */
export const tenantFk = (from: string, column: string, target: string) =>
  `CONSTRAINT fk_${from}_${column.replace(/_id$/, '')} FOREIGN KEY (school_id, ${column}) REFERENCES ${target} (school_id, id)`;

export function migration(name: string, statements: string[], tables: string[]): Migration {
  return {
    name,
    up: async (qi) => {
      for (const sql of statements) await qi.sequelize.query(sql);
    },
    down: async (qi) => {
      // One pinned connection, because the check setting is per session and some tables reference each other.
      await qi.sequelize.transaction(async (transaction) => {
        await qi.sequelize.query('SET FOREIGN_KEY_CHECKS = 0', { transaction });
        for (const t of [...tables].reverse()) await qi.sequelize.query(`DROP TABLE IF EXISTS ${t}`, { transaction });
        await qi.sequelize.query('SET FOREIGN_KEY_CHECKS = 1', { transaction });
      });
    },
  };
}
