'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { Density, SongSpec } from '@/lib/studio/types';

const DENSITIES: Array<{ value: Density; label: string }> = [
  { value: 'silence', label: 'No instrumental backing' },
  { value: 'low', label: 'Soft' },
  { value: 'mid', label: 'Medium groove' },
  { value: 'full', label: 'Full energy' },
  { value: 'drop', label: 'Drop / hook' },
];

export default function AdvancedArrangementPanel({ spec, onChange }: {
  spec: SongSpec | null;
  onChange: (spec: SongSpec) => void;
}) {
  const [instruction, setInstruction] = useState('');
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');

  if (!spec) return null;

  const updateDensity = (sectionId: string, density: Density) => {
    const next: SongSpec = JSON.parse(JSON.stringify(spec));
    const section = next.sections.find((item) => item.id === sectionId);
    if (!section) return;
    section.density = density;
    onChange(next);
  };

  const updateChords = (sectionId: string, value: string) => {
    const tokens = value.trim().split(/[\s,]+/).filter(Boolean);
    if (!tokens.length || tokens.some((chord) => !/^[A-G][#b]?(m|maj7|min|sus|dim|7|m7|6)?$/i.test(chord))) return;
    const next: SongSpec = JSON.parse(JSON.stringify(spec));
    const section = next.sections.find((item) => item.id === sectionId);
    if (!section) return;
    section.chords = Array.from({ length: section.bars }, (_, index) => tokens[index % tokens.length]);
    onChange(next);
  };

  const regenerate = async (sectionId: string) => {
    setBusyId(sectionId);
    setError('');
    try {
      const response = await fetch('/api/admin/music-studio/section-regenerate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ spec, sectionId, instruction }),
      });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || 'Could not regenerate this section');
      onChange(json.spec as SongSpec);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusyId('');
    }
  };

  return (
    <section className="rounded-xl border border-[#D8E6F5] bg-white p-4 space-y-3">
      <div>
        <h3 className="text-sm font-bold text-[#12345B]">Advanced arrangement</h3>
        <p className="mt-1 text-xs text-[#637B98]">Shape the energy and chord progression of each section, or rewrite one section without changing the rest of the song.</p>
      </div>
      <div className="space-y-1">
        <Label htmlFor="section-direction">Direction for regenerated lyrics (optional)</Label>
        <Input id="section-direction" value={instruction} onChange={(event) => setInstruction(event.target.value)}
          maxLength={800} placeholder="e.g. Make the chorus more catchy and easier for JAMB students to chant" />
      </div>
      <div className="space-y-3">
        {spec.sections.map((section) => (
          <div key={section.id} className="rounded-lg border border-[#E1EBF6] bg-[#F8FBFF] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase text-[#0B5BC1]">{section.label || section.name}</span>
              <span className="text-[10px] text-[#7188A4]">{section.bars} bars · {section.lines.length} lyric lines</span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="space-y-1">
                <Label className="text-[11px]">Energy / dynamics</Label>
                <select value={section.density} onChange={(event) => updateDensity(section.id, event.target.value as Density)}
                  className="h-9 w-full rounded-md border border-[#C8DDF5] bg-white px-2 text-xs">
                  {DENSITIES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <Label className="text-[11px]">Chord progression (one or more chords)</Label>
                <Input key={section.id + ':' + section.chords.join('-')} defaultValue={section.chords.join(' ')}
                  onBlur={(event) => updateChords(section.id, event.target.value)} className="h-9 text-xs" />
              </div>
            </div>
            {section.lines.length > 0 && (
              <Button size="sm" variant="outline" onClick={() => void regenerate(section.id)} disabled={Boolean(busyId)}
                className="border-[#B8D1EF] text-xs">
                {busyId === section.id ? 'Rewriting section…' : 'Regenerate this section’s lyrics'}
              </Button>
            )}
          </div>
        ))}
      </div>
      {error && <p role="alert" className="rounded-md bg-red-50 p-2 text-xs text-red-700">{error}</p>}
      <p className="text-[10px] text-[#7188A4]">Regenerating lyrics preserves the section’s line count and existing fact notes. Press Generate Song after editing to hear the updated arrangement.</p>
    </section>
  );
}
