// Regression guard: every route under app/api/admin must perform a server-side admin check.
// Accepted evidence: the shared helper, the landing-admin helper, a cron secret, or an inline
// auth.getUser() + profiles.role === 'admin' check.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/^route\.(js|ts)$/.test(name)) out.push(p);
  }
  return out;
}

const SHARED = /requireAdminApi|requireLandingAdmin|CRON_SECRET/;
const INLINE = /auth\.getUser\(/;
const ROLE = /role['"]?\s*[!=]==?\s*['"]admin['"]|\.select\(['"]role['"]\)/;

test('every admin API route enforces admin authorization server-side', () => {
  const offenders = walk('app/api/admin').filter((f) => {
    const s = readFileSync(f, 'utf8');
    if (SHARED.test(s)) return false;
    return !(INLINE.test(s) && ROLE.test(s));
  });
  assert.deepEqual(offenders, [], `Routes missing an admin check:\n${offenders.join('\n')}`);
});
