import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/require-admin-api';

const ENGINES = new Set(['story', 'stick', 'zach', 'motion']);
const ORIENTATIONS = new Set(['9:16', '16:9', '1:1']);

export async function POST(request) {
  const { response } = await requireAdminApi();
  if (response) return response;

  const token = process.env.GITHUB_DISPATCH_TOKEN;
  const repo = process.env.GITHUB_REPO || 'Florryshine/sbaskills';
  // This repository's default branch is master. GitHub workflow_dispatch
  // requires the workflow to exist on the default branch.
  const ref = process.env.GITHUB_BRANCH || 'master';
  if (!token) return NextResponse.json({ error: 'Set GITHUB_DISPATCH_TOKEN (Actions: write) on the server.' }, { status: 503 });

  const body = await request.json().catch(() => ({}));
  const engine = String(body.engine || 'story');
  const topic = String(body.topic || '').trim().slice(0, 300);
  const duration = Number(body.duration ?? 60);
  const orientation = String(body.orientation || '9:16');

  if (!ENGINES.has(engine)) return NextResponse.json({ error: 'Invalid engine. Choose Story Motion 2D, Stick Figure 2D, Zach 3D, or Motion Graphics.' }, { status: 400 });
  if (!topic) return NextResponse.json({ error: 'Topic is required.' }, { status: 400 });
  if (!Number.isFinite(duration) || duration < 30 || duration > 180) {
    return NextResponse.json({ error: 'Duration must be between 30 and 180 seconds.' }, { status: 400 });
  }
  if (!ORIENTATIONS.has(orientation)) return NextResponse.json({ error: 'Invalid video orientation.' }, { status: 400 });

  const inputs = {
    engine,
    topic,
    duration: String(Math.round(duration)),
    audience: String(body.audience || 'secondary school students').slice(0, 120),
    style: String(body.style || 'you decide').slice(0, 120),
    orientation,
  };
  const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/auto-story-video.yml/dispatches`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ ref, inputs }),
  });
  if (!res.ok) return NextResponse.json({ error: `GitHub refused the job (${res.status}).` }, { status: 502 });
  return NextResponse.json({ runs: `https://github.com/${repo}/actions/workflows/auto-story-video.yml`, engine });
}
