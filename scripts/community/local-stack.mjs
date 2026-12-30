#!/usr/bin/env node
// DEVELOPMENT-ONLY: a tiny Supabase-compatible server (Auth + PostgREST subset)
// backed by the same PostgreSQL engine the community tests use (PGlite/WASM).
//
// It lets the real Next.js app — middleware, route handlers and React pages —
// run end-to-end on a laptop without a Supabase project or any credentials.
// Everything is in memory and resets on restart. Never use in production.
//
//   node scripts/community/local-stack.mjs            # http://localhost:54321
//   NEXT_PUBLIC_SUPABASE_URL=http://localhost:54321 \
//   NEXT_PUBLIC_SUPABASE_ANON_KEY=local-anon SUPABASE_SERVICE_ROLE_KEY=local-service \
//   NEXT_PUBLIC_COMMUNITY_REALTIME=poll npm run dev
//
// Seeded accounts (any password): admin@sba.local, tutor@sba.local,
// ada@sba.local, bayo@sba.local, chika@sba.local
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { createTestDb, asUser, asService, asAdmin, createUser } from '../../tests/community/helpers/db.mjs';

const PORT = Number(process.env.LOCAL_STACK_PORT || 54321);
const SERVICE_KEY = 'local-service';
const tokens = new Map(); // token -> userId

const db = await createTestDb();
const seeded = {};
for (const [name, role] of [['Admin Ayo', 'admin'], ['Tutor Tunde', 'tutor'], ['Ada Student', 'student'], ['Bayo Other', 'student'], ['Chika Third', 'student']]) {
  const email = `${name.split(' ')[0].toLowerCase()}@sba.local`;
  const id = await createUser(db, { name, role, email });
  seeded[email] = id;
}
// Some starter content so the UI has something to show.
await asUser(db, seeded['tutor@sba.local'], async (d) => {
  const general = (await d.query(`select id from public.communities where slug = 'general'`)).rows[0].id;
  const channel = (await d.query(`select id from public.community_channels where community_id = $1 and slug = 'general'`, [general])).rows[0].id;
  await d.query(`select public.community_send_message($1, $2)`, [channel, 'Welcome to the General Community! Ask anything — champions help champions. 🏆']);
});
console.log('[local-stack] seeded users:', Object.keys(seeded).join(', '));

// ---------------------------------------------------------------------------
// Minimal PostgREST query-string grammar
// ---------------------------------------------------------------------------
// `metadata->>dedupe_key` style columns → (metadata->>'dedupe_key')
function quote2(name) {
  if (name.includes('->>')) {
    const [col, key] = name.split('->>');
    return `("${col}"->>'${key}')`;
  }
  return `"${name.replace(/"/g, '""')}"`;
}

// Re-bind placeholders created before we knew the final count: rebuild with a fresh list.
function compileFilters(parts) {
  const values = [];
  const sql = parts.map((part) => {
    const index = part.indexOf('=');
    const col = quote2(part.slice(0, index));
    const [op, ...rest] = part.slice(index + 1).split('.');
    let value = rest.join('.');
    if (op === 'in') value = value.replace(/^\(/, '').replace(/\)$/, '');
    const v = (x) => { values.push(x); return `$${values.length}`; };
    switch (op) {
      case 'eq': return value === 'null' ? `${col} is null` : `${col} = ${v(value)}`;
      case 'is': return value === 'null' ? `${col} is null` : `${col} is not null`;
      case 'neq': return `${col} <> ${v(value)}`;
      case 'gt': return `${col} > ${v(value)}`;
      case 'gte': return `${col} >= ${v(value)}`;
      case 'lt': return `${col} < ${v(value)}`;
      case 'lte': return `${col} <= ${v(value)}`;
      case 'like': return `${col} like ${v(value.replace(/\*/g, '%'))}`;
      case 'ilike': return `${col} ilike ${v(value.replace(/\*/g, '%'))}`;
      case 'in': { const list = value.split(',').map((x) => v(x)); return `${col} in (${list.join(',')})`; }
      default: throw new Error(`Unsupported filter operator: ${op}`);
    }
  });
  return { sql, values };
}

async function runAs(token, fn) {
  await db.exec('reset role');
  await db.query(`select set_config('request.jwt.claims', '', false)`);
  if (token === SERVICE_KEY) {
    await db.exec('set role service_role');
  } else if (tokens.has(token)) {
    await db.exec('set role authenticated');
    await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: tokens.get(token), role: 'authenticated' })]);
  } else {
    await db.exec('set role anon');
  }
  try {
    return await fn();
  } finally {
    await db.exec('reset role').catch(() => {});
    await db.query(`select set_config('request.jwt.claims', '', false)`).catch(() => {});
  }
}

const STATUS = { '42501': 403, P0001: 400, P0002: 400, '23505': 409, '23503': 409, '22023': 400, '28000': 401, '42P01': 404, '42883': 404 };

function send(res, status, body, headers = {}) {
  const text = body === undefined ? '' : JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-expose-headers': '*', ...headers });
  res.end(text);
}

function jsonError(res, error) {
  const code = error.code || 'XX000';
  send(res, STATUS[code] || 400, { code, message: error.message, details: error.detail || null, hint: error.hint || null });
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : null;
}

async function handleTable(req, res, url, token) {
  const table = url.pathname.replace('/rest/v1/', '');
  if (!/^[a-z_]+$/.test(table)) return send(res, 404, { code: '42P01', message: 'relation does not exist' });
  const parts = [...url.searchParams.entries()].filter(([k]) => !['select', 'order', 'limit', 'offset', 'on_conflict', 'columns', 'or'].includes(k)).map(([k, v]) => `${k}=${v}`);
  const orParts = url.searchParams.get('or') ? url.searchParams.get('or').replace(/^\(/, '').replace(/\)$/, '').split(/,(?![^(]*\))/) : [];
  const all = [...parts, ...orParts];
  const { sql: filterSql, values } = compileFilters(all);
  const where = filterSql.length ? ` where ${filterSql.join(' and ')}` : '';
  const order = url.searchParams.getAll('order').map((o) => { const [c, d] = o.split('.'); return `${quote2(c)} ${d === 'desc' ? 'desc' : 'asc'}`; }).join(', ');
  const range = req.headers.range ? req.headers.range.match(/(\d+)-(\d+)/) : null;
  const limit = url.searchParams.get('limit') || (range ? Number(range[2]) - Number(range[1]) + 1 : null);
  const offset = range ? Number(range[1]) : Number(url.searchParams.get('offset') || 0);
  const wantsObject = String(req.headers.accept || '').includes('vnd.pgrst.object');
  const wantsCount = String(req.headers.prefer || '').includes('count=exact');
  const returnsRepresentation = String(req.headers.prefer || '').includes('return=representation') || url.searchParams.has('select');
  const method = req.method;

  await runAs(token, async () => {
    try {
      let rows;
      let count = null;
      if (method === 'GET' || method === 'HEAD') {
        if (wantsCount) count = (await db.query(`select count(*)::int as n from public.${table}${where}`, values)).rows[0].n;
        if (method === 'HEAD') {
          return send(res, 200, undefined, { 'content-range': count === null ? '*/0' : `*/${count}` });
        }
        const sql = `select * from public.${table}${where}${order ? ` order by ${order}` : ''}${limit ? ` limit ${Number(limit)}` : ''} offset ${Number(offset)}`;
        rows = (await db.query(sql, values)).rows;
      } else if (method === 'POST') {
        const body = await readBody(req);
        const list = Array.isArray(body) ? body : [body];
        if (!list.length) return send(res, 201, []);
        const cols = Object.keys(list[0]);
        const placeholders = list.map((row, i) => `(${cols.map((_, j) => `$${i * cols.length + j + 1}`).join(',')})`).join(',');
        const onConflict = url.searchParams.get('on_conflict');
        const merge = String(req.headers.prefer || '').includes('resolution=merge-duplicates');
        const conflict = onConflict ? (merge ? ` on conflict (${onConflict}) do update set ${cols.filter((c) => !onConflict.split(',').includes(c)).map((c) => `"${c}" = excluded."${c}"`).join(', ')}` : ` on conflict (${onConflict}) do nothing`) : '';
        const sql = `insert into public.${table} (${cols.map((c) => `"${c}"`).join(',')}) values ${placeholders}${conflict}${returnsRepresentation ? ' returning *' : ''}`;
        rows = (await db.query(sql, list.flatMap((r) => cols.map((c) => (typeof r[c] === 'object' && r[c] !== null ? JSON.stringify(r[c]) : r[c]))))).rows;
        if (!returnsRepresentation) return send(res, 201, null, { 'content-range': `*/${list.length}` });
      } else if (method === 'PATCH') {
        const body = await readBody(req);
        const keys = Object.keys(body);
        const setSql = keys.map((k, i) => `"${k}" = $${values.length + i + 1}`).join(', ');
        const params = [...values, ...keys.map((k) => (typeof body[k] === 'object' && body[k] !== null ? JSON.stringify(body[k]) : body[k]))];
        rows = (await db.query(`update public.${table} set ${setSql}${where}${returnsRepresentation ? ' returning *' : ''}`, params)).rows;
      } else if (method === 'DELETE') {
        rows = (await db.query(`delete from public.${table}${where}${returnsRepresentation ? ' returning *' : ''}`, values)).rows;
      }
      const payload = wantsObject ? (rows && rows[0] ? rows[0] : null) : rows || [];
      if (wantsObject && !payload) return send(res, 406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' });
      const headers = {};
      if (wantsCount && method === 'GET') headers['content-range'] = `${offset}-${offset + (rows?.length || 0) - 1}/${count}`;
      return send(res, method === 'POST' ? 201 : 200, payload, headers);
    } catch (error) {
      return jsonError(res, error);
    }
  });
}

async function handleRpc(req, res, url, token) {
  const fn = url.pathname.replace('/rest/v1/rpc/', '');
  if (!/^[a-z_0-9]+$/.test(fn)) return send(res, 404, { code: '42883', message: 'function not found' });
  const args = (await readBody(req)) || {};
  const keys = Object.keys(args);
  const sql = `select * from public.${fn}(${keys.map((_, i) => `$${i + 1}`).join(',')})`;
  await runAs(token, async () => {
    try {
      const values = keys.map((k) => (Array.isArray(args[k]) ? `{${args[k].join(',')}}` : (typeof args[k] === 'object' && args[k] !== null ? JSON.stringify(args[k]) : args[k])));
      const result = await db.query(sql, values);
      const wantsObject = String(req.headers.accept || '').includes('vnd.pgrst.object');
      // PostgREST returns a scalar/composite result directly and a setof result as an array.
      const { rows: meta } = await db.query(`select proretset from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = $1`, [fn]);
      const isSetof = meta[0]?.proretset;
      if (!isSetof && result.rows.length === 1 && result.fields.length === 1) {
        return send(res, 200, result.rows[0][result.fields[0].name]);
      }
      return send(res, 200, wantsObject ? result.rows[0] : result.rows);
    } catch (error) {
      return jsonError(res, error);
    }
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (req.method === 'OPTIONS') return send(res, 204, undefined);
  const auth = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  try {
    if (url.pathname.startsWith('/auth/v1/')) {
      if (url.pathname === '/auth/v1/token' && req.method === 'POST') {
        const body = await readBody(req);
        const grant = url.searchParams.get('grant_type');
        let email = body?.email;
        if (grant === 'refresh_token') {
          const existing = [...tokens.entries()].find(([, id]) => id === body?.refresh_token);
          if (!existing) return send(res, 400, { error_description: 'Invalid refresh token' });
          email = Object.entries(seeded).find(([, id]) => id === existing[1])?.[0];
        }
        const userId = seeded[String(email || '').toLowerCase()];
        if (!userId || grant === 'password' && !body?.password) return send(res, 400, { error_description: 'Invalid login credentials' });
        const token = randomUUID();
        tokens.set(token, userId);
        return send(res, 200, { access_token: token, token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: randomUUID(), user: { id: userId, email, aud: 'authenticated', role: 'authenticated', user_metadata: {} } });
      }
      if (url.pathname === '/auth/v1/user' && req.method === 'GET') {
        const userId = tokens.get(auth);
        if (!userId) return send(res, 401, { message: 'invalid claim: missing sub claim' });
        const email = Object.entries(seeded).find(([, id]) => id === userId)?.[0];
        return send(res, 200, { id: userId, email, aud: 'authenticated', role: 'authenticated', user_metadata: {} });
      }
      if (url.pathname === '/auth/v1/logout') { tokens.delete(auth); return send(res, 204, undefined); }
      return send(res, 404, { message: 'not found' });
    }
    if (url.pathname.startsWith('/rest/v1/rpc/')) return handleRpc(req, res, url, auth);
    if (url.pathname.startsWith('/rest/v1/')) return handleTable(req, res, url, auth);
    if (url.pathname === '/health') return send(res, 200, { ok: true, users: Object.keys(seeded) });
    return send(res, 404, { message: 'not found' });
  } catch (error) {
    return jsonError(res, error);
  }
});

server.listen(PORT, () => {
  console.log(`[local-stack] listening on http://localhost:${PORT}`);
  console.log('[local-stack] Next.js env: NEXT_PUBLIC_SUPABASE_URL=http://localhost:%d NEXT_PUBLIC_SUPABASE_ANON_KEY=local-anon SUPABASE_SERVICE_ROLE_KEY=%s NEXT_PUBLIC_COMMUNITY_REALTIME=poll', PORT, SERVICE_KEY);
});
void asService; void asAdmin;
