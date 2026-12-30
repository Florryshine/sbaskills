// Next.js response helpers for community API routes.
import { NextResponse } from 'next/server';
import { toCommunityError } from './shared.js';

export { toCommunityError } from './shared.js';

export function jsonResponse(error) {
  const err = toCommunityError(error);
  if (err.status >= 500) console.error('[community]', err.code, err.message, err.extra);
  return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
}

export function ok(data, init) {
  return NextResponse.json(data, init);
}
