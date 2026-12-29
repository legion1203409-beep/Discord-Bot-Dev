import type pg from "pg";

/** Toată baza într-o formă care se poate pune la loc: structura, rândurile ca text și amprenta fiecărui tabel. */
export type Snapshot = {
  takenAt: string;
  before: string[];
  tables: Array<{ name: string; columns: Array<{ name: string; type: string }>; rows: Array<Array<string | null>>; print: string }>;
  after: string[];
};
type Db = Pick<pg.ClientBase, "query">;

const id = (name: string) => `"${name.replaceAll('"', '""')}"`;
const text = (value: string) => `'${value.replaceAll("'", "''")}'`;
const NOT_EXTENSION = (oid: string) => `NOT EXISTS (SELECT 1 FROM pg_depend e WHERE e.objid = ${oid} AND e.deptype = 'e')`;
const rowsOf = async <T>(db: Db, sql: string, values: unknown[] = []) => (await db.query(sql, values)).rows as T[];

/** Aceleași setări în ambele părți, altfel același rând ar arăta diferit. */
export async function sameFormat(db: Db): Promise<void> {
  await db.query("SET LOCAL search_path = public; SET LOCAL TimeZone = 'UTC'; SET LOCAL DateStyle = 'ISO, YMD'; SET LOCAL IntervalStyle = 'postgres'; SET LOCAL bytea_output = 'hex'; SET LOCAL extra_float_digits = 1; SET LOCAL statement_timeout = 0; SET LOCAL idle_in_transaction_session_timeout = 0");
}

/** Numărul rândurilor și suma amprentelor lor; ordinea rândurilor nu contează. */
export async function tablePrint(db: Db, table: string): Promise<string> {
  const [row] = await rowsOf<{ n: string; h: string }>(db, `SELECT count(*)::text AS n, coalesce(sum(('x' || substr(md5(t::text), 1, 15))::bit(60)::bigint::numeric), 0)::text AS h FROM public.${id(table)} t`);
  return `${row!.n}:${row!.h}`;
}

export async function publicTables(db: Db): Promise<string[]> {
  return (await rowsOf<{ name: string }>(db, `SELECT c.relname AS name FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','p') AND ${NOT_EXTENSION("c.oid")} ORDER BY 1`)).map((row) => row.name);
}

/** Citește tot, într-o singură fotografie a bazei. Ce nu știe să mute oprește mutarea, nu e sărit. */
export async function readSnapshot(db: Db): Promise<Snapshot> {
  await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  try {
    await sameFormat(db);
    const odd = await rowsOf<{ what: string }>(db, `
      SELECT 'vedere sau tabel special ' || relname AS what FROM pg_class c WHERE relnamespace = 'public'::regnamespace AND (relkind IN ('v','m','p','f') OR relispartition OR relrowsecurity) AND ${NOT_EXTENSION("c.oid")}
      UNION ALL SELECT 'funcție ' || proname FROM pg_proc p WHERE pronamespace = 'public'::regnamespace AND ${NOT_EXTENSION("p.oid")}
      UNION ALL SELECT 'declanșator ' || tgname FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE NOT tgisinternal AND c.relnamespace = 'public'::regnamespace
      UNION ALL SELECT 'tip ' || typname FROM pg_type t WHERE typnamespace = 'public'::regnamespace AND typtype IN ('d','r') AND ${NOT_EXTENSION("t.oid")}
      UNION ALL SELECT 'moștenire ' || inhrelid::regclass::text FROM pg_inherits i JOIN pg_class c ON c.oid = i.inhrelid WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace`);
    if (odd.length) throw new Error(`Baza are ceva ce nu știu să mut: ${odd.map((row) => row.what).join(", ")}`);
    const before: string[] = [], after: string[] = [];
    for (const type of await rowsOf<{ name: string; labels: string[] }>(db, `SELECT t.typname AS name, array_agg(e.enumlabel::text ORDER BY e.enumsortorder) AS labels FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid WHERE t.typnamespace = 'public'::regnamespace GROUP BY 1`)) {
      before.push(`CREATE TYPE public.${id(type.name)} AS ENUM (${type.labels.map(text).join(", ")})`);
    }
    for (const seq of await rowsOf<{ name: string; type: string; start: string; min: string; max: string; inc: string; cycle: boolean; last: string | null; kind: string | null; tab: string | null; col: string | null }>(db, `
      SELECT s.sequencename AS name, s.data_type::text AS type, s.start_value::text AS start, s.min_value::text AS min, s.max_value::text AS max, s.increment_by::text AS inc, s.cycle, s.last_value::text AS last,
        d.deptype::text AS kind, t.relname AS tab, a.attname AS col
      FROM pg_sequences s JOIN pg_class c ON c.relname = s.sequencename AND c.relnamespace = 'public'::regnamespace AND c.relkind = 'S'
      LEFT JOIN pg_depend d ON d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.refclassid = 'pg_class'::regclass AND d.refobjsubid > 0 AND d.deptype IN ('a','i')
      LEFT JOIN pg_class t ON t.oid = d.refobjid LEFT JOIN pg_attribute a ON a.attrelid = d.refobjid AND a.attnum = d.refobjsubid
      WHERE s.schemaname = 'public' ORDER BY 1`)) {
      const name = `public.${id(seq.name)}`;
      if (seq.kind !== "i") {
        before.push(`CREATE SEQUENCE ${name} AS ${seq.type} INCREMENT BY ${seq.inc} MINVALUE ${seq.min} MAXVALUE ${seq.max} START WITH ${seq.start}${seq.cycle ? " CYCLE" : ""}`);
        if (seq.tab && seq.col) after.push(`ALTER SEQUENCE ${name} OWNED BY public.${id(seq.tab)}.${id(seq.col)}`);
      }
      if (seq.last) after.push(seq.kind === "i"
        ? `SELECT setval(pg_get_serial_sequence(${text(`public.${id(seq.tab!)}`)}, ${text(seq.col!)}), ${seq.last}, true)`
        : `SELECT setval(${text(name)}, ${seq.last}, true)`);
    }
    const tables: Snapshot["tables"] = [];
    for (const name of await publicTables(db)) {
      const columns = await rowsOf<{ name: string; type: string; required: boolean; fallback: string | null; generated: string; identity: string }>(db, `
        SELECT a.attname AS name, format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull AS required, pg_get_expr(d.adbin, d.adrelid) AS fallback, a.attgenerated::text AS generated, a.attidentity::text AS identity
        FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
        WHERE a.attrelid = $1::regclass AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum`, [`public.${id(name)}`]);
      before.push(`CREATE TABLE public.${id(name)} (${columns.map((column) => `${id(column.name)} ${column.type}${
        column.generated ? ` GENERATED ALWAYS AS (${column.fallback}) STORED` : column.identity ? ` GENERATED ${column.identity === "a" ? "ALWAYS" : "BY DEFAULT"} AS IDENTITY` : column.fallback ? ` DEFAULT ${column.fallback}` : ""
      }${column.required ? " NOT NULL" : ""}`).join(", ")})`);
      const kept = columns.filter((column) => !column.generated).map(({ name: column, type }) => ({ name: column, type }));
      const { rows } = kept.length
        ? await (db.query as (query: { text: string; rowMode: "array" }) => Promise<{ rows: Array<Array<string | null>> }>).call(db, { text: `SELECT ${kept.map((column) => `${id(column.name)}::text`).join(", ")} FROM public.${id(name)}`, rowMode: "array" })
        : { rows: [] };
      tables.push({ name, columns: kept, rows, print: await tablePrint(db, name) });
    }
    // Cheile străine la urmă: au nevoie de cheile principale ale celorlalte tabele.
    after.push(...(await rowsOf<{ sql: string }>(db, `
      SELECT format('ALTER TABLE public.%I ADD CONSTRAINT %I %s', c.relname, k.conname, pg_get_constraintdef(k.oid)) AS sql
      FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid WHERE k.connamespace = 'public'::regnamespace AND k.contype IN ('p','u','c','x','f') AND ${NOT_EXTENSION("c.oid")}
      ORDER BY k.contype = 'f', k.contype <> 'p', 1`)).map((row) => row.sql));
    after.push(...(await rowsOf<{ sql: string }>(db, `
      SELECT pg_get_indexdef(i.indexrelid) AS sql FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid
      WHERE c.relnamespace = 'public'::regnamespace AND ${NOT_EXTENSION("c.oid")} AND NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conindid = i.indexrelid AND k.contype IN ('p','u','x')) ORDER BY 1`)).map((row) => row.sql));
    return { takenAt: new Date().toISOString(), before, tables, after };
  } finally {
    await db.query("ROLLBACK");
  }
}

const BATCH_ROWS = 500, BATCH_CHARS = 4_000_000;

/** Pune totul într-o bază goală, în tranzacția celui care cheamă, și verifică fiecare tabel. */
export async function writeSnapshot(db: Db, snapshot: Snapshot): Promise<number> {
  await sameFormat(db);
  const there = await publicTables(db);
  if (there.length) throw new Error(`Baza nouă nu e goală (${there.length} tabele).`);
  for (const sql of snapshot.before) await db.query(sql);
  let total = 0;
  for (const table of snapshot.tables) {
    const names = table.columns.map((column) => id(column.name)).join(", ");
    const insert = `INSERT INTO public.${id(table.name)} (${names}) OVERRIDING SYSTEM VALUE SELECT ${table.columns.map((column, at) => `r.c${at}::${column.type}`).join(", ")} FROM unnest(${table.columns.map((_, at) => `$${at + 1}::text[]`).join(", ")}) AS r(${table.columns.map((_, at) => `c${at}`).join(", ")})`;
    for (let start = 0; start < table.rows.length;) {
      let end = start, chars = 0;
      while (end < table.rows.length && end - start < BATCH_ROWS && (end === start || chars < BATCH_CHARS)) chars += table.rows[end++]!.reduce((sum, value) => sum + (value?.length ?? 0), 0);
      const part = table.rows.slice(start, end);
      await db.query(insert, table.columns.map((_, at) => part.map((row) => row[at] ?? null)));
      start = end;
    }
    total += table.rows.length;
  }
  for (const sql of snapshot.after) await db.query(sql);
  for (const table of snapshot.tables) {
    const print = await tablePrint(db, table.name);
    if (print !== table.print) throw new Error(`Tabelul ${table.name} nu a ieșit la fel (${print.split(":")[0]} rânduri în loc de ${table.print.split(":")[0]}).`);
  }
  return total;
}
