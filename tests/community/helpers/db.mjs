// Real-Postgres test harness for the SBA community schema.
//
// Runs the actual migration file against PGlite (PostgreSQL compiled to WASM)
// with a minimal Supabase-shaped scaffold: `auth.uid()` reads
// `request.jwt.claims`, `authenticated` is a regular (non-BYPASSRLS) role and
// `service_role` bypasses RLS exactly as it does on Supabase. Every test
// therefore exercises the real RLS policies and the real SQL functions.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const here = path.dirname(fileURLToPath(import.meta.url));
export const repoRoot = path.resolve(here, '..', '..', '..');
// Every community migration, applied in filename order (the harness and the
// local dev stack must run exactly what Supabase will run).
const migrationsDir = path.join(repoRoot, 'supabase', 'migrations');
export const migrationPaths = readdirSync(migrationsDir)
  .filter((name) => /^\d+_(?:community.*|premium_class)\.sql$/.test(name))
  .sort()
  .map((name) => path.join(migrationsDir, name));
export const migrationPath = migrationPaths[0];

const SCAFFOLD = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role bypassrls nologin;
  create schema auth;
  create table auth.users (
    id uuid primary key,
    email text,
    raw_user_meta_data jsonb not null default '{}'::jsonb
  );
  create function auth.uid() returns uuid language sql stable
    as $$ select (nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub')::uuid $$;
  create function auth.role() returns text language sql stable
    as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role' $$;
  grant usage on schema auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to public;
  grant execute on function auth.role() to public;
`;

// Columns added to profiles by later migrations that the community relies on.
const PROFILE_EXTRAS = `
  alter table public.profiles add column if not exists avatar_url text;
  alter table public.profiles add column if not exists school_id uuid;
  alter table public.profiles add column if not exists is_active boolean not null default true;
  alter table public.profiles drop constraint if exists profiles_role_check;
  alter table public.profiles add constraint profiles_role_check
    check (role in ('student', 'admin', 'teacher', 'principal', 'tutor', 'parent'));
`;

// The existing notification table (from 20261005 + 20261208 migrations).
const NOTIFICATIONS = `
  create table if not exists public.student_notifications (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    type text not null,
    title text not null,
    body text not null,
    action_url text,
    metadata jsonb not null default '{}'::jsonb,
    read_at timestamptz,
    created_at timestamptz not null default now()
  );
  create index if not exists idx_student_notifications_user_created
    on public.student_notifications(user_id, created_at desc);
  alter table public.student_notifications enable row level security;
  drop policy if exists "Students read own notifications" on public.student_notifications;
  create policy "Students read own notifications" on public.student_notifications for select to authenticated using (auth.uid() = user_id);
  drop policy if exists "Students update own notifications" on public.student_notifications;
  create policy "Students update own notifications" on public.student_notifications for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
`;

// Supabase grants new objects in `public` to anon/authenticated/service_role via
// default privileges; migrations then revoke what clients must not touch.
// Simulate that so the migration's REVOKE statements are what actually holds.
const DEFAULT_PRIVILEGES = `
  alter default privileges in schema public grant select, insert, update, delete on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  alter default privileges in schema public grant usage, select on sequences to anon, authenticated, service_role;
`;
const BASE_GRANTS = `
  grant usage on schema public to anon, authenticated, service_role;
  grant select, insert, update, delete on all tables in schema public to anon, authenticated, service_role;
  grant execute on all functions in schema public to anon, authenticated, service_role;
  grant usage, select on all sequences in schema public to anon, authenticated, service_role;
`;

export async function createTestDb() {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec('create extension if not exists pgcrypto;');
  await db.exec(SCAFFOLD);
  const base = readFileSync(path.join(repoRoot, 'supabase', 'schema.sql'), 'utf8');
  await db.exec(base);
  await db.exec(PROFILE_EXTRAS);
  await db.exec(NOTIFICATIONS);
  await db.exec(BASE_GRANTS);
  await db.exec(DEFAULT_PRIVILEGES);
  for (const file of migrationPaths) await db.exec(readFileSync(file, 'utf8'));
  return db;
}

/** Run `fn` as a specific authenticated user (RLS applies). */
export async function asUser(db, userId, fn) {
  await db.exec('reset role');
  await db.exec('set role authenticated');
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [
    JSON.stringify({ sub: userId, role: 'authenticated' }),
  ]);
  try {
    return await fn(db);
  } finally {
    await db.exec('reset role');
    await db.query(`select set_config('request.jwt.claims', '', true)`);
  }
}

/** Run `fn` as the anon role (no JWT). */
export async function asAnon(db, fn) {
  await db.exec('reset role');
  await db.exec('set role anon');
  await db.query(`select set_config('request.jwt.claims', '', true)`);
  try {
    return await fn(db);
  } finally {
    await db.exec('reset role');
  }
}

/** Run `fn` as the service role (bypasses RLS). */
export async function asService(db, fn) {
  await db.exec('reset role');
  await db.exec('set role service_role');
  await db.query(`select set_config('request.jwt.claims', '', true)`);
  try {
    return await fn(db);
  } finally {
    await db.exec('reset role');
  }
}

/** Run as postgres (migrations, fixtures). */
export async function asAdmin(db, fn) {
  await db.exec('reset role');
  await db.query(`select set_config('request.jwt.claims', '', true)`);
  return fn(db);
}

export async function createUser(db, { id, name, role = 'student', email, avatar_url = null }) {
  const uid = id || crypto.randomUUID();
  await asAdmin(db, (d) =>
    d.query(
      `insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)
       on conflict (id) do nothing`,
      [uid, email || `${uid}@test.sba`, JSON.stringify({ role, full_name: name || '' })]
    )
  );
  await asAdmin(db, (d) =>
    d.query(
      `insert into public.profiles (id, full_name, email, role, avatar_url) values ($1, $2, $3, $4, $5)
       on conflict (id) do update set role = excluded.role, full_name = excluded.full_name, avatar_url = excluded.avatar_url`,
      [uid, name || `Student ${uid.slice(0, 4)}`, email || `${uid}@test.sba`, role, avatar_url]
    )
  );
  return uid;
}

export const q = (sql, params) => (db) => db.query(sql, params);
export const rows = (result) => result.rows;

/** Expect a SQL statement to fail with the given SQLSTATE (or one of them). */
export async function expectError(db, sql, params, codes) {
  try {
    await db.query(sql, params);
  } catch (error) {
    const code = error.code || (error.cause && error.cause.code);
    if (codes.includes(code)) return error;
    throw new Error(`Expected SQLSTATE ${codes.join('/')} but got ${code}: ${error.message}`);
  }
  throw new Error(`Expected query to fail with ${codes.join('/')} but it succeeded`);
}
