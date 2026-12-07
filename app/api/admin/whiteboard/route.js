import {NextResponse} from 'next/server';
import { requireAdminApi } from '@/lib/require-admin-api';

// Retired intentionally: the old endpoint inserted whiteboard jobs into
// video_scripts, where the legacy stock-video worker could claim them.
export async function POST() {
  const __adminGuard = await requireAdminApi();
  if (__adminGuard.response) return __adminGuard.response;
  return NextResponse.json(
    {error: 'This queue endpoint is retired. Use Video Studio to render directly in your browser.'},
    {status: 410}
  );
}
