const API = 'https://api.github.com';

async function dispatchWorkflow(env, workflow) {
  const response = await fetch(
    `${API}/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/actions/workflows/${workflow}/dispatches`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.GITHUB_DISPATCH_TOKEN}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'SBA-Cloudflare-Cron-Scheduler',
      },
      body: JSON.stringify({ ref: env.GITHUB_REF || 'master' }),
    },
  );

  // GitHub returns 204 when the workflow_dispatch event is accepted.
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 1000);
    throw new Error(`GitHub dispatch failed for ${workflow}: HTTP ${response.status} ${detail}`);
  }
  return { workflow, status: response.status };
}

export default {
  async fetch() {
    return Response.json({
      service: 'sba-cron-scheduler',
      status: 'healthy',
      schedule: '*/15 * * * *',
      dispatches: ['publish-cron.yml', 'social-cron.yml'],
    });
  },

  async scheduled(_controller, env, ctx) {
    if (!env.GITHUB_DISPATCH_TOKEN || !env.GITHUB_OWNER || !env.GITHUB_REPO) {
      throw new Error('Missing GitHub scheduler configuration');
    }

    // Dispatch independently so one failed workflow does not prevent the other.
    const outcomes = await Promise.allSettled([
      dispatchWorkflow(env, 'publish-cron.yml'),
      dispatchWorkflow(env, 'social-cron.yml'),
    ]);
    const failures = outcomes
      .filter((item) => item.status === 'rejected')
      .map((item) => String(item.reason?.message || item.reason));

    console.log(JSON.stringify({
      timestamp: new Date().toISOString(),
      outcomes: outcomes.map((item) => item.status === 'fulfilled' ? item.value : { error: String(item.reason) }),
    }));

    if (failures.length) throw new Error(failures.join('; '));
  },
};
