// Copies a Supabase export into a Neon database (docs/neon-migration-plan.md, Phases 2 and 5).
//
//   node --env-file=.env.neon-rehearsal scripts/neon/migrate.mjs <exportDir> --scope vt|roi [--reset]
//
// <exportDir> is a folder written by backups/tools/exportSupabase.mjs (one JSON file per table,
// auth_users.json, manifest.json). This script never connects to Supabase; it only writes to
// the database in NEON_DATABASE_URL.
//
// What it does, in order:
//   1. creates tables, checks, indexes, views, functions and security rules from
//      scripts/neon/schema-from-supabase.sql (van-training tables or roi_* tables, by --scope)
//   2. creates the login rows in neon_auth."user" with the SAME ids the accounts had on
//      Supabase, so no data needs re-pointing (accounts have no password until the person
//      sets one through "forgot password")
//   3. loads every table's rows and checks the counts against the export's manifest
//   4. adds the foreign keys last, which proves every row still points at something real
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const exportDir = args.find((a) => !a.startsWith('--'));
const scope = args[args.indexOf('--scope') + 1];
const reset = args.includes('--reset');
if (!exportDir || !['vt', 'roi'].includes(scope)) {
  throw new Error('usage: migrate.mjs <exportDir> --scope vt|roi [--reset]');
}
const url = process.env.NEON_DATABASE_URL;
if (!url) throw new Error('NEON_DATABASE_URL is not set');
const host = new URL(url).hostname;
if (!host.endsWith('.neon.tech')) throw new Error(`Refusing to run: ${host} is not a Neon host`);

// The admin email is hardcoded in the app; read it from there so it is never written here.
const adminEmail = /ADMIN_EMAIL = '([^']+)'/.exec(
  readFileSync(join(here, '../../src/pages/AdminPortal.tsx'), 'utf8'),
)?.[1];
if (!adminEmail) throw new Error('Could not find ADMIN_EMAIL in src/pages/AdminPortal.tsx');

const isRoi = (text) => /\broi_/.test(text);
const inScope = (text) => (scope === 'roi' ? isRoi(text) : !isRoi(text));

/** Split a SQL file into statements, respecting quotes, $tag$ bodies and -- comments. */
function splitSql(sql) {
  const out = [];
  let cur = '';
  let i = 0;
  while (i < sql.length) {
    const rest = sql.slice(i);
    if (rest.startsWith('--')) {
      const end = sql.indexOf('\n', i);
      i = end === -1 ? sql.length : end;
      continue;
    }
    const dollar = /^\$[A-Za-z_]*\$/.exec(rest);
    if (dollar) {
      const close = sql.indexOf(dollar[0], i + dollar[0].length);
      cur += sql.slice(i, close + dollar[0].length);
      i = close + dollar[0].length;
      continue;
    }
    const ch = sql[i];
    if (ch === "'" || ch === '"') {
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === ch && sql[j + 1] === ch) j += 2;
        else if (sql[j] === ch) break;
        else j++;
      }
      cur += sql.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    if (ch === ';') {
      if (cur.trim()) out.push(cur.trim());
      cur = '';
      i++;
      continue;
    }
    cur += ch;
    i++;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

const schemaSql = readFileSync(join(here, 'schema-from-supabase.sql'), 'utf8')
  .replaceAll(
    "(select id from auth.users where email = '__ADMIN_EMAIL__')",
    `(select id from neon_auth."user" where email = '__ADMIN_EMAIL__')`,
  )
  .replaceAll('__ADMIN_EMAIL__', adminEmail);

const statements = splitSql(schemaSql).filter(inScope);
const isFk = (s) => /ADD CONSTRAINT .* FOREIGN KEY/s.test(s);
const ddl = statements.filter((s) => !isFk(s));
const foreignKeys = statements
  .filter(isFk)
  .map((s) => s.replace('REFERENCES auth.users(id)', 'REFERENCES neon_auth."user"(id)'));
const tables = ddl.map((s) => /^CREATE TABLE public\.(\w+)/.exec(s)?.[1]).filter(Boolean);
const views = ddl.map((s) => /^CREATE VIEW public\.(\w+)/.exec(s)?.[1]).filter(Boolean);
const functions = ddl.map((s) => /^CREATE OR REPLACE FUNCTION (public\.\w+\([^)]*\))/.exec(s)?.[1]).filter(Boolean);

const manifest = JSON.parse(readFileSync(join(exportDir, 'manifest.json'), 'utf8'));
const authUsers = JSON.parse(readFileSync(join(exportDir, 'auth_users.json'), 'utf8'));
const readRows = (table) => JSON.parse(readFileSync(join(exportDir, `${table}.json`), 'utf8'));

const db = new pg.Client({ connectionString: url });
await db.connect();
console.log(`Target: ${host} | scope: ${scope} | export taken: ${manifest.exported_at}`);

try {
  const pre = await db.query(
    `select to_regprocedure('auth.uid()') is not null as uid, to_regprocedure('auth.jwt()') is not null as jwt,
            to_regclass('neon_auth."user"') is not null as users,
            exists (select 1 from pg_roles where rolname = 'authenticated') as role`,
  );
  const p = pre.rows[0];
  if (!p.uid || !p.jwt || !p.users || !p.role) {
    throw new Error(`Target is missing Neon Auth / Data API pieces: ${JSON.stringify(p)}`);
  }

  const existing = await db.query(
    `select tablename from pg_tables where schemaname = 'public' and tablename = any($1)`,
    [tables],
  );
  if (existing.rowCount > 0 && !reset) {
    throw new Error(`Target already has ${existing.rowCount} of these tables. Re-run with --reset to replace them.`);
  }

  await db.query('begin');

  if (reset) {
    for (const v of views) await db.query(`drop view if exists public.${v} cascade`);
    for (const t of tables) await db.query(`drop table if exists public.${t} cascade`);
    for (const f of functions) await db.query(`drop function if exists ${f} cascade`);
    console.log('Reset: dropped existing tables, views and functions for this scope');
  }

  // 1. structure (everything except foreign keys)
  for (const s of ddl) await db.query(s);
  console.log(`Structure: ${tables.length} tables, ${views.length} views, ${functions.length} functions, ${ddl.filter((s) => s.startsWith('CREATE POLICY')).length} rules`);

  // 2. logins, keeping their Supabase ids
  let wanted = authUsers;
  if (scope === 'roi') {
    const allowed = new Set(readRows('roi_allowed_emails').map((r) => r.email.toLowerCase()));
    wanted = authUsers.filter((u) => allowed.has((u.email ?? '').toLowerCase()));
  }
  for (const u of wanted) {
    const clash = await db.query(`select id from neon_auth."user" where lower(email) = lower($1) and id <> $2`, [u.email, u.id]);
    if (clash.rowCount) throw new Error(`A different Neon account already uses the email of user ${u.id}`);
    await db.query(
      `insert into neon_auth."user" (id, name, email, "emailVerified", "createdAt", "updatedAt")
       values ($1, $2, $3, $4, $5, now()) on conflict (id) do nothing`,
      [u.id, u.email.split('@')[0], u.email, Boolean(u.email_confirmed_at), u.created_at],
    );
  }
  console.log(`Logins: ${wanted.length} accounts present with their original ids`);

  // 3. data
  const mismatches = [];
  for (const table of tables) {
    const rows = readRows(table);
    const cols = await db.query(
      `select column_name, is_identity from information_schema.columns
       where table_schema = 'public' and table_name = $1 and is_generated = 'NEVER' order by ordinal_position`,
      [table],
    );
    const list = cols.rows.map((c) => `"${c.column_name}"`).join(', ');
    for (let i = 0; i < rows.length; i += 500) {
      await db.query(
        `insert into public.${table} (${list}) overriding system value
         select ${list} from jsonb_populate_recordset(null::public.${table}, $1::jsonb)`,
        [JSON.stringify(rows.slice(i, i + 500))],
      );
    }
    for (const c of cols.rows.filter((c) => c.is_identity === 'YES')) {
      await db.query(
        `select setval(pg_get_serial_sequence($1, $2), greatest((select coalesce(max("${c.column_name}"), 0) from public.${table}), 1))`,
        [`public.${table}`, c.column_name],
      );
    }
    const n = Number((await db.query(`select count(*) as n from public.${table}`)).rows[0].n);
    const expected = manifest.tables[table];
    if (n !== expected) mismatches.push(`${table}: loaded ${n}, export has ${expected}`);
    console.log(`  ${table}: ${n}${n === expected ? '' : `  <-- expected ${expected}`}`);
  }
  if (mismatches.length) throw new Error(`Row counts differ:\n${mismatches.join('\n')}`);

  // 4. foreign keys last: fails loudly if any row points at something missing
  for (const s of foreignKeys) await db.query(s);
  console.log(`Foreign keys: ${foreignKeys.length} added, all rows resolve`);

  // Server-only function: not callable through the Data API.
  if (scope === 'vt') {
    await db.query('revoke all on function public.increment_ai_usage(uuid, text[]) from public, authenticated, anonymous');
  }

  await db.query('commit');
  console.log('Done. All changes committed.');
} catch (err) {
  await db.query('rollback').catch(() => {});
  console.error(`FAILED, nothing was changed: ${err.message}`);
  process.exitCode = 1;
} finally {
  await db.end();
}
