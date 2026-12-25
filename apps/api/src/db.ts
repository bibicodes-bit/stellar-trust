import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { getTableConfig, type PgDatabase, type PgTable } from "drizzle-orm/pg-core";
import { is, SQL, sql } from "drizzle-orm";
import { PgTable as PgTableClass } from "drizzle-orm/pg-core";
import * as schema from "./schema.ts";

export type Db = PgDatabase<any, typeof schema>;

/**
 * Creates missing tables from the Drizzle schema, so a fresh clone needs no
 * migration step. It never alters or drops an existing table.
 */
function ddl(): string[] {
  const tables = Object.values(schema).filter((t) => is(t, PgTableClass)) as PgTable[];
  return tables.flatMap((t) => {
    const c = getTableConfig(t);
    const cols = c.columns.map((col) => {
      let d = `"${col.name}" ${col.getSQLType()}`;
      if (col.primary) d += " PRIMARY KEY";
      if (col.notNull && !col.primary) d += " NOT NULL";
      if (col.isUnique) d += " UNIQUE";
      if (col.default !== undefined) {
        const v = col.default;
        d += ` DEFAULT ${is(v, SQL) ? "now()" : typeof v === "object" ? `'${JSON.stringify(v)}'::jsonb` : `'${v}'`}`;
      }
      return d;
    });
    for (const fk of c.foreignKeys) {
      const r = fk.reference();
      cols.push(
        `FOREIGN KEY ("${r.columns[0]!.name}") REFERENCES "${getTableConfig(r.foreignTable).name}" ("${r.foreignColumns[0]!.name}")`,
      );
    }
    return [
      `CREATE TABLE IF NOT EXISTS "${c.name}" (${cols.join(", ")})`,
      ...c.indexes.map(
        (i) =>
          `CREATE ${i.config.unique ? "UNIQUE " : ""}INDEX IF NOT EXISTS "${i.config.name}" ON "${c.name}" (${i.config.columns
            .map((x) => `"${(x as { name: string }).name}"`)
            .join(", ")})`,
      ),
    ];
  });
}

/** PostgreSQL when a URL is given. Otherwise PGlite: Postgres in-process. */
export async function openDb(o: { url?: string; dataDir?: string }): Promise<Db> {
  let db: Db;
  if (o.url) {
    const [{ drizzle }, { default: postgres }] = await Promise.all([
      import("drizzle-orm/postgres-js"),
      import("postgres"),
    ]);
    // Connection poolers such as Neon's may not keep prepared statements.
    db = drizzle(postgres(o.url, { prepare: false, onnotice: () => {} }), { schema }) as unknown as Db;
  } else {
    const [{ drizzle }, { PGlite }] = await Promise.all([
      import("drizzle-orm/pglite"),
      import("@electric-sql/pglite"),
    ]);
    if (o.dataDir) mkdirSync(o.dataDir, { recursive: true });
    db = drizzle(new PGlite(o.dataDir ? join(o.dataDir, "db") : undefined), { schema }) as unknown as Db;
  }
  for (const s of ddl()) await db.execute(sql.raw(s));
  return db;
}
