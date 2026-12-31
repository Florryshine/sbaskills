'use client';

// Controller for /jamb/cbt — renders either the setup screen or the exam
// runner based on URL params:
//
//   /jamb/cbt                          → setup (custom CBT practice)
//   /jamb/cbt?run=1&subjects=A,B,C,D   → running custom CBT practice
//   /jamb/cbt?mode=mock&preset=<key>   → preset mock exam (science/arts/…)
//   /jamb/cbt?mode=mock&mockId=<uuid>  → admin-created mock exam

import { useEffect, useState } from 'react';
import CBTSetup from '@/components/cbt/CBTSetup';
import CBTRunner from '@/components/cbt/CBTRunner';
import { getPreset, combinationLabel } from '@/lib/jamb-exam';

function readParams() {
  if (typeof window === 'undefined') return {};
  const params = new URLSearchParams(window.location.search);
  return {
    run: params.get('run') === '1',
    subjects: (params.get('subjects') || '').split(',').map(decodeURIComponent).filter(Boolean),
    mode: params.get('mode') === 'mock' ? 'mock' : 'cbt',
    preset: params.get('preset') || '',
    mockId: params.get('mockId') || '',
  };
}

export default function CBTClient() {
  const [config, setConfig] = useState(null);
  const [mock, setMock] = useState(null);
  const [mockError, setMockError] = useState('');

  useEffect(() => {
    const params = readParams();

    if (params.mode === 'mock') {
      if (params.mockId) {
        (async () => {
          try {
            const { createBrowserClient } = await import('@/lib/supabase');
            const supabase = createBrowserClient();
            const { data, error } = await supabase
              .from('jamb_mock_exams')
              .select('id, name, description, subjects, duration_minutes, is_published')
              .eq('id', params.mockId)
              .maybeSingle();
            if (error) {
              setMockError(
                'This mock could not be loaded. The mock-exam table may still be awaiting its database migration — see the JAMB Mocks page for the ready-to-use preset mocks.'
              );
              return;
            }
            if (!data || !data.is_published) {
              setMockError('This mock is not available.');
              return;
            }
            setMock(data);
            setConfig({
              mode: 'mock',
              mockId: data.id,
              mockName: data.name,
              subjects: data.subjects || [],
              title: `Mock: ${data.name}`,
              durationOverride: data.duration_minutes || null,
            });
          } catch {
            setMockError('This mock could not be loaded. Please try again.');
          }
        })();
        return;
      }

      const preset = getPreset(params.preset);
      if (preset) {
        setConfig({
          mode: 'mock',
          mockId: null,
          mockName: preset.label,
          subjects: preset.subjects,
          title: `Mock Exam: ${combinationLabel(preset.subjects)}`,
        });
      } else {
        setMockError('Unknown mock. Pick a mock from the JAMB Mocks page.');
      }
      return;
    }

    if (params.run && params.subjects.length >= 2) {
      setConfig({ mode: 'cbt', subjects: params.subjects, title: `CBT: ${combinationLabel(params.subjects)}` });
      return;
    }

    setConfig(null);
  }, []);

  if (mockError) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="max-w-md rounded-3xl border bg-white p-8 text-center shadow-sm">
          <p className="text-4xl">📭</p>
          <h1 className="mt-3 text-xl font-black text-brand-blue">Mock not available</h1>
          <p className="mt-2 text-sm text-slate-500">{mockError}</p>
          <a href="/jamb/mock" className="mt-5 inline-block rounded-xl bg-brand-yellow px-5 py-3 text-sm font-extrabold text-brand-dark">
            Browse JAMB mocks
          </a>
        </div>
      </main>
    );
  }

  if (!config) {
    return (
      <CBTSetup
        onStart={({ subjects, title }) => {
          const query = `?run=1&subjects=${subjects.map(encodeURIComponent).join(',')}`;
          window.location.href = `/jamb/cbt${query}`;
        }}
      />
    );
  }

  return (
    <CBTRunner
      mode={config.mode}
      mockId={config.mockId}
      mockName={config.mockName}
      subjects={config.subjects}
      title={config.title}
    />
  );
}
