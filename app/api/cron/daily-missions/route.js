import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase-admin';
import { generateDailyMissionForStudent, createDailyMissionNotification } from '@/lib/dailyMissionEngine';
import { authorizeCronRequest } from '@/lib/cronAuth';

export async function GET(request) {
  const authError = authorizeCronRequest(request, 'authorization');
  if (authError) return authError;

  const supabase = createAdminClient();
  // Resolve the active JAMB curriculum by exam type and effective years.
  // (The curriculum row was renamed from JAMB_UTME_2027 to JAMB_UTME_2026_2029
  // by the 2026-10-06 versioning migration, so a hardcoded code no longer
  // matches — this looks it up the same way daily-missions-v2 does.)
  let { data: curriculum } = await supabase
    .from('curricula')
    .select('id, code, exam_type')
    .eq('exam_type', 'JAMB')
    .eq('status', 'active')
    .lte('effective_from_year', 2027)
    .gte('effective_to_year', 2027)
    .order('effective_from_year', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!curriculum) {
    // Fallback: newest active JAMB curriculum regardless of effective years.
    ({ data: curriculum } = await supabase
      .from('curricula')
      .select('id, code, exam_type')
      .eq('exam_type', 'JAMB')
      .eq('status', 'active')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle());
  }

  if (!curriculum) return NextResponse.json({ error: 'JAMB curriculum not configured' }, { status: 500 });

  const { data: students, error } = await supabase
    .from('profiles')
    .select('id, target_exams, interests')
    .contains('target_exams', ['JAMB'])
    .limit(500);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  let generated = 0;
  let skipped = 0;
  for (const student of students || []) {
    try {
      const mission = await generateDailyMissionForStudent({
        userId: student.id,
        curriculumId: curriculum.id,
        subjects: student.interests || ['English', 'Mathematics', 'Biology'],
      });
      if (mission?.created) {
        await createDailyMissionNotification(student.id, mission.id);
        generated++;
      } else skipped++;
    } catch (e) {
      console.error('Daily mission failed for', student.id, e);
      skipped++;
    }
  }

  return NextResponse.json({
    success: true,
    date: new Date().toISOString().slice(0, 10),
    generated,
    skipped,
  });
}
