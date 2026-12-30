"""Static audit of Next.js API routes: auth guards vs privileged clients."""
import os, re, sys, json
root = sys.argv[1]
api = os.path.join(root, 'app', 'api')
routes = []
for d, _, files in os.walk(api):
    if 'route.js' in files or 'route.ts' in files:
        routes.append(d)
routes.sort()
AUTH_HINTS = [
    r'requireAdminApi', r'requireSchoolStaff', r'CURRICULUM_WORKER_SECRET', r'x-paystack-signature', r'requireLandingAdmin', r'authorizeCronRequest', r'auth\.getUser\(',
    r'getUser\(\)', r'getSession\(', r'verifyJWT', r'jwt.verify', r'jsonwebtoken', r'verifyToken',
    r'requireAuth', r'requireUser', r'requireStudent', r'requireRole', r'getAuthUser', r'requireOwner',
    r'requireSuperAdmin', r'requireStaff', r'isAdmin\b', r'checkAdmin', r'verifyAdmin', r'verifySignature',
    r'paystack\.verify', r'verifyWebhook', r'x-cron-secret', r'CRON_SECRET', r'ADMIN_SECRET', r'ADMIN_TOKEN',
    r'PUBLIC_', r'isPublic', r'allowGuest', r'guest', r'optionalAuth', r'withAuth', r'withAdmin',
]
AUTH_RE = re.compile('|'.join(AUTH_HINTS))
PRIV_RE = re.compile(r'createAdminClient|createSupabaseAdmin|SUPABASE_SERVICE_ROLE_KEY|service_role|supabase-admin|landingSupabaseAdmin|createServiceClient|SERVICE_ROLE')
CRON_RE = re.compile(r'cron', re.I)
# Deliberately public routes that use a privileged client but only accept a
# tightly validated, non-sensitive payload. Each entry must state why it is safe.
PUBLIC_BUT_SAFE = {
    'app/api/landing/lead': 'public lead form; inserts a validated email into landing_leads only',
}
out = {'total': len(routes), 'priv_no_auth': [], 'no_auth_at_all': [], 'cron_unguarded': [], 'auth_helpers_used': {}}
for r in routes:
    rel = os.path.relpath(r, root)
    src = ''
    for f in ('route.js', 'route.ts'):
        p = os.path.join(r, f)
        if os.path.exists(p):
            src += open(p, encoding='utf-8', errors='ignore').read()
    priv = bool(PRIV_RE.search(src))
    authed = bool(AUTH_RE.search(src))
    # which helper
    used = sorted(set(m.group(0) for m in AUTH_RE.finditer(src)))
    for u in used:
        out['auth_helpers_used'][u] = out['auth_helpers_used'].get(u, 0) + 1
    if CRON_RE.search(rel) and not re.search(r'authorizeCronRequest|CRON_SECRET', src):
        out['cron_unguarded'].append(rel)
    if priv and not authed and rel not in PUBLIC_BUT_SAFE:
        out['priv_no_auth'].append(rel)
    elif not authed:
        out['no_auth_at_all'].append(rel)
print(json.dumps(out, indent=1))
# Exit non-zero if any privileged route lacks a guard — usable as a CI check.
sys.exit(1 if out['priv_no_auth'] or out['cron_unguarded'] else 0)
