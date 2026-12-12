import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/require-admin-api';

export async function POST(request) {
  const { response } = await requireAdminApi();
  if (response) return response;
  const { GITHUB_DISPATCH_TOKEN: token, GITHUB_REPO: repo = 'Florryshine/sbaskills', GITHUB_BRANCH: ref = 'main' } = process.env;
  if (!token) return NextResponse.json({ error: 'Set GITHUB_DISPATCH_TOKEN (Actions: write) on the server.' }, { status: 503 });
  const body = await request.json().catch(() => ({}));
  const inputs = Object.fromEntries(['engine', 'topic', 'duration', 'audience', 'style', 'orientation']
    .filter((k) => body[k]).map((k) => [k, String(body[k]).slice(0, 300)]));
  if (!inputs.topic) return NextResponse.json({ error: 'Topic is required.' }, { status: 400 });
  const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/auto-story-video.yml/dispatches`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
    body: JSON.stringify({ ref, inputs }),
  });
  if (!res.ok) return NextResponse.json({ error: `GitHub refused the job (${res.status}).` }, { status: 502 });
  return NextResponse.json({ runs: `https://github.com/${repo}/actions/workflows/auto-story-video.yml` });
}
