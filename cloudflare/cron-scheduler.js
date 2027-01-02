const API = 'https://api.github.com';

const ALLOWED_REPOSITORY_EVENTS = new Set([
  'cartoon-job',
  'character-job',
  'image-explainer-narration',
  'image-explainer-render',
  'motion-graphics-render',
  'music-audio-production-job',
  'music-render-job',
  'stick-figure-job',
  'stickman-job',
  'tegaki-job',
  'visual-learning-render',
  'whiteboard-job',
  'zach-3d-job',
]);

async function githubRequest(env, path, body, userAgent) {
  const response = await fetch(`${API}${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.GITHUB_DISPATCH_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': userAgent,
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 1000);
    throw new Error(`GitHub request failed: HTTP ${response.status} ${detail}`);
  }
  return response.status;
}

async function dispatchWorkflow(env, workflow) {
  const status = await githubRequest(
    env,
    `/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/actions/workflows/${workflow}/dispatches`,
    { ref: env.GITHUB_REF || 'master' },
    'SBA-Cloudflare-Cron-Scheduler',
  );
  return { workflow, status };
}

async function dispatchRepositoryEvent(env, eventType, clientPayload) {
  if (!ALLOWED_REPOSITORY_EVENTS.has(eventType)) {
    return Response.json({ error: 'Unsupported dispatch event' }, { status: 400 });
  }

  // The Cloudflare PAT has Actions:write. A small bridge workflow uses its
  // scoped GITHUB_TOKEN (contents:write) for repository_dispatch, avoiding
  // the need to grant the long-lived PAT broader repository-content access.
  const status = await githubRequest(
    env,
    `/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/actions/workflows/sba-engine-dispatch.yml/dispatches`,
    {
      ref: env.GITHUB_REF || 'master',
      inputs: {
        event_type: eventType,
        client_payload: JSON.stringify(clientPayload || {}),
      },
    },
    'SBA-Supabase-Dispatch-Proxy',
  );

  return Response.json({ ok: true, event_type: eventType, github_status: status }, { status: 202 });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === 'GET' && url.pathname === '/') {
      return Response.json({
        service: 'sba-cron-scheduler',
        status: 'healthy',
        schedule: '*/15 * * * *',
        dispatches: ['publish-cron.yml', 'social-cron.yml'],
        repositoryDispatchProxy: '/dispatch',
      });
    }

    if (request.method === 'POST' && url.pathname === '/dispatch') {
      if (!env.SUPABASE_DISPATCH_SECRET) {
        return Response.json({ error: 'Dispatch proxy is not configured' }, { status: 503 });
      }
      if (request.headers.get('authorization') !== `Bearer ${env.SUPABASE_DISPATCH_SECRET}`) {
        return Response.json({ error: 'Unauthorized' }, { status: 401 });
      }
      if (!env.GITHUB_DISPATCH_TOKEN || !env.GITHUB_OWNER || !env.GITHUB_REPO) {
        return Response.json({ error: 'GitHub dispatch is not configured' }, { status: 503 });
      }

      let body;
      try { body = await request.json(); }
      catch { return Response.json({ error: 'Invalid JSON body' }, { status: 400 }); }

      try {
        return await dispatchRepositoryEvent(env, body.event_type, body.client_payload);
      } catch (error) {
        console.error('Repository dispatch failed:', error?.message || error);
        return Response.json({ error: 'GitHub dispatch failed' }, { status: 502 });
      }
    }

    return Response.json({ error: 'Not found' }, { status: 404 });
  },

  async scheduled(_controller, env) {
    if (!env.GITHUB_DISPATCH_TOKEN || !env.GITHUB_OWNER || !env.GITHUB_REPO) {
      throw new Error('Missing GitHub scheduler configuration');
    }
    const outcomes = await Promise.allSettled([
      dispatchWorkflow(env, 'publish-cron.yml'),
      dispatchWorkflow(env, 'social-cron.yml'),
    ]);
    const failures = outcomes
      .filter((item) => item.status === 'rejected')
      .map((item) => String(item.reason?.message || item.reason));
    console.log(JSON.stringify({
      timestamp: new Date().toISOString(),
      outcomes: outcomes.map((item) =>
        item.status === 'fulfilled' ? item.value : { error: String(item.reason) }
      ),
    }));
    if (failures.length) throw new Error(failures.join('; '));
  },
};
