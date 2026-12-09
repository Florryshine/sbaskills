'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Switch } from '@/components/ui/switch';

type SourceBucket = 'music-studio-beats' | 'music-studio-media' | 'lesson-videos';
type Beat = { id: string; title: string; bpm: number | null; storage_path: string; status: string };
type AudioSource = { id: string; title: string; storage_path: string; bucket: SourceBucket; duration_seconds?: number | null };
type Analysis = {
  analyzer?: string;
  version?: number;
  bpm?: number | null;
  tempo?: { bpm?: number | null; confidence?: number };
  beat_times?: number[];
  onset_times?: number[];
  downbeats?: { times?: number[]; confidence?: number; meter_assumption?: string };
  energy_envelope?: Array<{ time_sec: number; normalized: number; rms?: number }>;
  sections?: Array<{ start_sec: number; end_sec: number; label?: string }>;
  key?: { tonic?: string | null; mode?: string | null; confidence?: number; alternatives?: Array<{ tonic: string; mode: string; score: number }> };
  chord_candidates?: Array<{ start_sec: number; chord: string; confidence: number; alternatives?: string[] }>;
  rhythm?: { bpm?: number | null; confidence?: number };
};
type Stem = { role: string; music_analysis?: Analysis | null; settings?: { offset_ms?: number } };
type Job = {
  id: string; content_asset_id?: string | null; status: string; stage?: string; stage_message?: string | null; progress?: number;
  generation_mode?: string;
  generated_audio_storage_path?: string | null;
  audio_storage_path?: string | null;
  audio_exports?: { wav?: { url: string }; mp3?: { url: string } } | null;
  audio_stems?: Array<Stem & { export?: { url?: string }; export_url?: string }>;
  error_message?: string | null;
};

function firstBeat(analysis?: Analysis | null): number | null {
  if (!analysis) return null;
  const confidence = Number(analysis.downbeats?.confidence ?? analysis.tempo?.confidence ?? analysis.rhythm?.confidence ?? 0);
  if (confidence < 0.4) return null;
  const candidates = analysis.downbeats?.times;
  if (candidates?.length && Number(analysis.downbeats?.confidence ?? 0) >= 0.35) return candidates[0];
  return analysis.beat_times?.length ? analysis.beat_times[0] : null;
}

function Confidence({ value }: { value?: number }) {
  const score = Number(value ?? 0);
  const label = score >= 0.7 ? 'High' : score >= 0.4 ? 'Medium' : score > 0 ? 'Low' : 'Unavailable';
  return <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">{label} confidence</span>;
}

function EnergyChart({ points }: { points: Analysis['energy_envelope'] }) {
  if (!points?.length) return <p className="text-xs text-slate-500">Energy data unavailable.</p>;
  const stride = Math.max(1, Math.ceil(points.length / 180));
  const sampled = points.filter((_, index) => index % stride === 0);
  const path = sampled.map((point, index) => {
    const x = sampled.length <= 1 ? 0 : (index / (sampled.length - 1)) * 600;
    const y = 88 - Math.max(0, Math.min(1, point.normalized)) * 78;
    return `${index ? 'L' : 'M'} ${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join(' ');
  return (
    <div>
      <svg viewBox="0 0 600 100" role="img" aria-label="Audio energy envelope" className="h-24 w-full overflow-visible">
        <path d="M 0 10 H 600 M 0 49 H 600 M 0 88 H 600" stroke="#dbeafe" strokeWidth="1" fill="none" />
        <path d={path} stroke="#0B5BC1" strokeWidth="2.5" fill="none" strokeLinejoin="round" strokeLinecap="round" />
      </svg>
      <div className="flex justify-between text-[10px] text-slate-400">
        <span>0:00</span><span>{Math.round(points[points.length - 1].time_sec)}s</span>
      </div>
    </div>
  );
}

function TrackAnalysis({ stem }: { stem: Stem }) {
  const analysis = stem.music_analysis;
  if (!analysis) return <p className="text-xs text-slate-500">Analysis unavailable for this track. Re-run with analysis enabled.</p>;
  const bpm = analysis.tempo?.bpm ?? analysis.bpm ?? analysis.rhythm?.bpm;
  const beatConfidence = analysis.tempo?.confidence ?? analysis.rhythm?.confidence;
  return (
    <div className="mt-3 space-y-3 rounded-xl border border-blue-100 bg-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-xs font-bold uppercase tracking-wide text-slate-700">{stem.role} analysis</h4>
        <span className="text-[10px] text-slate-400">{analysis.analyzer || 'unknown analyzer'} · v{analysis.version ?? 1}</span>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <div className="rounded-lg bg-slate-50 p-2"><p className="text-[10px] text-slate-500">Detected BPM</p><p className="text-lg font-bold text-slate-800">{bpm ? Math.round(bpm * 10) / 10 : '—'}</p><Confidence value={beatConfidence} /></div>
        <div className="rounded-lg bg-slate-50 p-2"><p className="text-[10px] text-slate-500">Key candidate</p><p className="text-lg font-bold text-slate-800">{analysis.key?.tonic ? `${analysis.key.tonic} ${analysis.key.mode || ''}` : '—'}</p><Confidence value={analysis.key?.confidence} /></div>
        <div className="rounded-lg bg-slate-50 p-2"><p className="text-[10px] text-slate-500">Beat events</p><p className="text-lg font-bold text-slate-800">{analysis.beat_times?.length ?? 0}</p></div>
        <div className="rounded-lg bg-slate-50 p-2"><p className="text-[10px] text-slate-500">Onsets</p><p className="text-lg font-bold text-slate-800">{analysis.onset_times?.length ?? 0}</p></div><div className="rounded-lg bg-slate-50 p-2"><p className="text-[10px] text-slate-500">Sections</p><p className="text-lg font-bold text-slate-800">{analysis.sections?.length ?? 0}</p></div>
      </div>
      <div>
        <div className="mb-1 flex items-center justify-between"><p className="text-[11px] font-semibold text-slate-600">Energy envelope</p><span className="text-[10px] text-slate-400">RMS level over time</span></div>
        <EnergyChart points={analysis.energy_envelope} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><p className="mb-1 text-[11px] font-semibold text-slate-600">Detected sections</p>
          {analysis.sections?.length ? <div className="flex flex-wrap gap-1">{analysis.sections.slice(0, 12).map((section, index) => <span key={index} className="rounded bg-blue-50 px-2 py-1 text-[10px] text-blue-800">{section.label || `Part ${index + 1}`} · {Math.round(section.start_sec)}–{Math.round(section.end_sec)}s</span>)}</div> : <p className="text-xs text-slate-400">No reliable section changes found.</p>}
        </div>
        <div><p className="mb-1 text-[11px] font-semibold text-slate-600">Chord candidates</p>
          {analysis.chord_candidates?.length ? <div className="flex flex-wrap gap-1">{analysis.chord_candidates.slice(0, 10).map((chord, index) => <span key={index} className="rounded bg-amber-50 px-2 py-1 text-[10px] text-amber-900">{chord.chord} · {Math.round(chord.start_sec)}s</span>)}</div> : <p className="text-xs text-slate-400">No chord candidates available.</p>}
        </div>
      </div>
      <p className="text-[10px] text-slate-500">Downbeat hypothesis: {analysis.downbeats?.meter_assumption || "—"} · <Confidence value={analysis.downbeats?.confidence} /></p>\n      <div><p className="mb-1 text-[11px] font-semibold text-slate-600">Onset / transient preview</p>
        {analysis.onset_times?.length ? <div className="flex flex-wrap gap-1">{analysis.onset_times.slice(0, 16).map((time, index) => <span key={index} className="rounded bg-emerald-50 px-2 py-1 text-[10px] text-emerald-800">{time.toFixed(2)}s</span>)}</div> : <p className="text-xs text-slate-400">No onset timestamps detected.</p>}
      </div>
      <div><p className="mb-1 text-[11px] font-semibold text-slate-600">Beat grid preview</p>
        {analysis.beat_times?.length ? <div className="flex h-8 items-end gap-[2px] overflow-hidden rounded bg-slate-50 px-2 py-1">{analysis.beat_times.slice(0, 100).map((time, index) => <span key={index} title={`${time.toFixed(2)}s`} className="min-w-[2px] flex-1 rounded-t bg-blue-500" style={{ height: index % 4 === 0 ? '100%' : '55%' }} />)}</div> : <p className="text-xs text-slate-400">No beat timestamps detected.</p>}
      </div>
    </div>
  );
}

export default function AudioProductionPanel({ contentAssetId, title, topic }: {
  contentAssetId: string | null; title: string; topic: string;
}) {
  const [beats, setBeats] = useState<Beat[]>([]);
  const [audioSources, setAudioSources] = useState<AudioSource[]>([]);
  const [beatId, setBeatId] = useState('');
  const [audioId, setAudioId] = useState('');
  const [targetBpm, setTargetBpm] = useState('');
  const [vocalBpm, setVocalBpm] = useState('');
  const [vocalGain, setVocalGain] = useState('0');
  const [beatGain, setBeatGain] = useState('-3');
  const [pitch, setPitch] = useState('0');
  const [offset, setOffset] = useState('0');
  const [analyzeMusic, setAnalyzeMusic] = useState(true);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [job, setJob] = useState<Job | null>(null);

  const loadSources = useCallback(async () => {
    if (!contentAssetId) return;
    setLoading(true); setError('');
    try {
      const [beatResponse, scriptResponse, jobsResponse] = await Promise.all([
        fetch('/api/admin/music-studio/beats', { cache: 'no-store' }),
        fetch('/api/admin/music-studio/scripts', { cache: 'no-store' }),
        fetch('/api/admin/music-studio/jobs', { cache: 'no-store' }),
      ]);
      const [beatJson, scriptJson, jobsJson] = await Promise.all([beatResponse.json(), scriptResponse.json(), jobsResponse.json()]);
      if (!beatResponse.ok) throw new Error(beatJson.error || 'Could not load beats');
      if (!scriptResponse.ok) throw new Error(scriptJson.error || 'Could not load saved songs');
      if (!jobsResponse.ok) throw new Error(jobsJson.error || 'Could not load audio jobs');
      setBeats((beatJson.beats ?? []).filter((beat: Beat) => beat.status === 'ready'));
      const script = (scriptJson.data ?? []).find((item: { id: string }) => item.id === contentAssetId);
      const generatedPaths = new Set<string>((jobsJson.jobs ?? []).flatMap((item: Job) => [item.generated_audio_storage_path, item.audio_storage_path].filter((path): path is string => Boolean(path))));
      const sources: AudioSource[] = (script?.media_files ?? [])
        .filter((media: { media_type: string; storage_path?: string | null }) => media.media_type === 'audio' && media.storage_path)
        .map((media: { id: string; role: string; storage_path: string; duration_seconds?: number | null }) => ({
          id: media.id, title: media.role || 'Saved song audio', storage_path: media.storage_path,
          bucket: generatedPaths.has(media.storage_path) || media.storage_path.startsWith('music-render/') || media.storage_path.startsWith('music-audio-production/') ? 'music-studio-media' : 'lesson-videos',
          duration_seconds: media.duration_seconds,
        }));
      setAudioSources(sources);
      setAudioId((current) => sources.some((source) => source.id === current) ? current : (sources[0]?.id ?? ''));
      const latest = (jobsJson.jobs ?? []).find((item: Job) => item.content_asset_id === contentAssetId && item.generation_mode === 'audio_production');
      if (latest) setJob(latest);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setLoading(false); }
  }, [contentAssetId]);

  useEffect(() => { void loadSources(); }, [loadSources]);

  const currentStems = useMemo(() => job?.audio_stems ?? [], [job]);
  const instrumentalAnalysis = currentStems.find((stem) => /instrumental|beat/i.test(stem.role))?.music_analysis;
  const vocalAnalysis = currentStems.find((stem) => /vocal|lead/i.test(stem.role))?.music_analysis;

  const submit = async () => {
    if (!contentAssetId || !beatId || !audioId) return;
    const beat = beats.find((item) => item.id === beatId);
    const audio = audioSources.find((item) => item.id === audioId);
    if (!beat || !audio) return;
    setSubmitting(true); setError('');
    try {
      const response = await fetch('/api/admin/music-studio/audio-production', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contentAssetId, title: title || 'Audio production', topic: topic || title || 'Music Studio',
          tracks: [
            { bucket: 'music-studio-beats', storage_path: beat.storage_path, role: 'instrumental', settings: { bpm: beat.bpm, gain_db: Number(beatGain), analyze_music: analyzeMusic } },
            { bucket: audio.bucket, storage_path: audio.storage_path, role: 'lead-vocal', settings: { bpm: vocalBpm ? Number(vocalBpm) : null, gain_db: Number(vocalGain), pitch_shift_semitones: Number(pitch), offset_ms: Number(offset), analyze_music: analyzeMusic } },
          ],
          options: { target_bpm: targetBpm ? Number(targetBpm) : (beat.bpm ?? null) },
        }),
      });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || 'Could not queue audio production');
      setJob(json.job);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setSubmitting(false); }
  };

  useEffect(() => {
    if (!job?.id || job.status === 'completed' || job.status === 'failed') return;
    let cancelled = false;
    const poll = async () => {
      try {
        const response = await fetch('/api/admin/music-studio/jobs', { cache: 'no-store' });
        const json = await response.json();
        const current = (json.jobs ?? []).find((item: Job) => item.id === job.id);
        if (!cancelled && current) setJob(current);
      } catch { /* transient polling failures do not change the job state */ }
    };
    const timer = window.setInterval(() => void poll(), 5000);
    void poll();
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [job?.id, job?.status]);

  const applyMeasuredAlignment = () => {
    const beatStart = firstBeat(instrumentalAnalysis);
    const vocalStart = firstBeat(vocalAnalysis);
    if (beatStart == null || vocalStart == null) {
      setError('Auto-align needs reliable beat and vocal timestamps from both tracks.');
      return;
    }
    // Worker analysis is measured on downloaded source audio before FFmpeg applies this offset.
    const proposedOffset = Math.round((beatStart - vocalStart) * 1000);
    const next = Math.max(-30000, Math.min(30000, proposedOffset));
    setOffset(String(next));
    setError('');
  };

  return (
    <section className="mt-4 rounded-2xl border border-[#D8E6F5] bg-[#F7FAFE] p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div><h3 className="text-sm font-bold uppercase tracking-wide text-[#0B5BC1]">Music Intelligence & Audio Production</h3>
          <p className="mt-1 text-xs text-[#637B98]">Analyse saved audio, align it to a licensed beat, then mix and export WAV, MP3 and stems.</p></div>
        <Button size="sm" variant="outline" onClick={() => void loadSources()} disabled={loading || !contentAssetId}>Refresh</Button>
      </div>
      {!contentAssetId && <p className="text-xs text-amber-700">Save this song first to load its audio sources.</p>}
      {contentAssetId && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label>Instrumental beat</Label>
            <select value={beatId} onChange={(event) => setBeatId(event.target.value)} className="h-10 w-full rounded-md border border-[#C8DDF5] bg-white px-2 text-sm">
              <option value="">Choose a saved beat</option>{beats.map((beat) => <option key={beat.id} value={beat.id}>{beat.title}{beat.bpm ? ` · ${beat.bpm} BPM` : ''}</option>)}
            </select></div>
          <div className="space-y-1"><Label>Vocal / audio source</Label>
            <select value={audioId} onChange={(event) => setAudioId(event.target.value)} className="h-10 w-full rounded-md border border-[#C8DDF5] bg-white px-2 text-sm">
              <option value="">Choose saved audio</option>{audioSources.map((source) => <option key={source.id} value={source.id}>{source.title}</option>)}
            </select></div>
          <div className="space-y-1"><Label>Target BPM</Label><Input type="number" min="40" max="240" value={targetBpm} onChange={(event) => setTargetBpm(event.target.value)} placeholder={beats.find((beat) => beat.id === beatId)?.bpm ? `Beat: ${beats.find((beat) => beat.id === beatId)?.bpm}` : '40–240'} /></div>
          <div className="space-y-1"><Label>Manual vocal BPM override (optional)</Label><Input type="number" min="40" max="240" value={vocalBpm} onChange={(event) => setVocalBpm(event.target.value)} placeholder="Use detected BPM" /></div>
          <div className="space-y-1"><Label>Vocal gain (dB)</Label><Input type="number" min="-24" max="12" value={vocalGain} onChange={(event) => setVocalGain(event.target.value)} /></div>
          <div className="space-y-1"><Label>Beat gain (dB)</Label><Input type="number" min="-24" max="12" value={beatGain} onChange={(event) => setBeatGain(event.target.value)} /></div>
          <div className="space-y-1"><Label>Vocal pitch shift (semitones)</Label><Input type="number" min="-6" max="6" value={pitch} onChange={(event) => setPitch(event.target.value)} /></div>
          <div className="space-y-1"><Label>Vocal timing offset (ms)</Label><Input type="number" min="-30000" max="30000" value={offset} onChange={(event) => setOffset(event.target.value)} /></div>
          <div className="flex items-center gap-2 sm:col-span-2"><Switch checked={analyzeMusic} onCheckedChange={setAnalyzeMusic} id="analyze-music" /><Label htmlFor="analyze-music">Analyse each track (BPM, beats, energy, sections, key and chords)</Label></div>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button onClick={() => void submit()} disabled={submitting || loading || !contentAssetId || !beatId || !audioId} className="bg-[#0B5BC1] text-white">{submitting ? 'Queueing mix…' : job?.status === 'completed' ? 'Re-analyse, mix & export' : 'Analyse, mix & export'}</Button>
            <Button variant="outline" onClick={applyMeasuredAlignment} disabled={!instrumentalAnalysis || !vocalAnalysis}>Auto-align from first reliable beat</Button>
          </div>
        </div>
      )}
      {loading && <p className="mt-2 text-xs text-[#637B98]">Loading beats, saved audio and previous analysis…</p>}
      {error && <p role="alert" className="mt-2 rounded-md bg-red-50 p-2 text-xs text-red-700">{error}</p>}
      {job && (
        <div className="mt-4 rounded-xl border border-[#D8E6F5] bg-white p-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs font-semibold">Latest audio job</span><span className="text-xs capitalize">{job.status}</span></div>
          {job.status !== 'completed' && job.status !== 'failed' && <Progress value={job.progress ?? 0} className="mt-2 h-2" />}
          <p className="mt-1 text-[11px] text-[#637B98]">{job.stage_message || job.stage || 'Queued'} · {job.progress ?? 0}%</p>
          {job.status === 'failed' && <p className="mt-2 text-xs text-red-600">{job.error_message || 'Audio production failed'}</p>}
          {job.status === 'completed' && <div className="mt-2 flex flex-wrap gap-3 text-xs font-semibold text-[#0B5BC1]">
            {job.audio_exports?.wav?.url && <a href={job.audio_exports.wav.url} target="_blank" rel="noreferrer" className="underline">Master WAV</a>}
            {job.audio_exports?.mp3?.url && <a href={job.audio_exports.mp3.url} target="_blank" rel="noreferrer" className="underline">Master MP3</a>}
            {(job.audio_stems ?? []).map((stem, index) => stem.export?.url && <a key={index} href={stem.export.url} target="_blank" rel="noreferrer" className="underline">{stem.role} stem</a>)}
          </div>}
          {(job.audio_stems ?? []).map((stem, index) => <TrackAnalysis key={index} stem={stem} />)}
          <p className="mt-3 text-[10px] text-slate-400">Analysis is an estimate. Downbeat alignment assumes 4/4; section and chord labels are candidate results, not guaranteed musical structure.</p>
        </div>
      )}
    </section>
  );
}
