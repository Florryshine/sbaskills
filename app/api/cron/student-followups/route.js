import { NextResponse } from 'next/server';
import { authorizeCronRequest } from '@/lib/cronAuth';
import { runStudentFollowups } from '@/lib/student-followups';

export const maxDuration = 60;

export async function GET(request) {
  const authError = authorizeCronRequest(request, 'authorization');
  if (authError) return authError;

  try {
    const result = await runStudentFollowups();
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    console.error('[student-followups] Failed:', error);
    return NextResponse.json({ error: error.message || 'Student follow-ups failed.' }, { status: 500 });
  }
}
