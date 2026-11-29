'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';

type Beat = { id: string; title: string; bpm: number | null; storage_path: string; status: string };
type AudioSource = { id: string; title: string; storage_path: string; duration_seconds?: number | null };

type Job = {
  id: string; status: string; stage?: string; stage_message?: string | null; progress?: number;
  audio_exports?: { wav?: { url: string }; mp3?: { url: string } } | null;
  audio_stems?: Array<{ role: string; url: string }>;
  error_message?: string | null;
};

export default function AudioProductionPanel({ contentAssetId, title, topic }: {
  contentAssetId: string | null; title: string; topic: string;
}) {
  const [beats, setBeats] = useState<Beat[]>([]);
  const [audioSources, setAudioSources] = useState<AudioSource[]>([]);
  const [beatId, setBeatId] = useState('');
  const [audioId, setAudioId] = useState('');
  const [targetBpm, setTargetBpm] = useState('');
  const [vocalGain, setVocalGain] = useState('0');
  const [beatGain, setBeatGain] = useState('-3');
  const [pitch, setPitch] = useState('0');
  const [offset, setOffset] = useState('0');
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [job, setJob] = useState<Job | null>(null);

  const loadSources = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [beatResponse, scriptResponse] = await Promise.all([
        fetch('/api/admin/music-studio/beats', { cache: 'no-store' }),
        fetch('/api/admin/music-studio/scripts', { cache: 'no-store' }),
      ]);
      const [beatJson, scriptJson] = await Promise.all([beatResponse.json(), scriptResponse.json()]);
      if (!beatResponse.ok) throw new Error(beatJson.error || 'Could not load beats');
      if (!scriptResponse.ok) throw new Error(scriptJson.error || 'Could not load saved songs');
      setBeats((beatJson.beats ?? []).filter((b: Beat) => b.status === 'ready'));
      const script = (scriptJson.data ?? []).find((item: any) => item.id === contentAssetId);
      const sources = (script?.media_files ?? [])
        .filter((media: any) => media.media_type === 'audio' && media.storage_path)
        .map((media: any) => ({ id: media.id, title: media.role || 'Saved song audio', storage_path: media.storage_path, duration_seconds: media.duration_seconds }));
      setAudioSources(sources);
      if (sources.length && !audioId) setAudioId(sources[0].id);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setLoading(false); }
  }, [contentAssetId, audioId]);

  useEffect(() => { if (contentAssetId) void loadSources(); }, [contentAssetId, loadSources]);

  const submit = async () => {
    if (!contentAssetId || !beatId || !audioId) return;
    const beat = beats.find((item) => item.id === beatId);
    const audio = audioSources.find((item) => item.id === audioId);
    if (!beat || !audio) return;
    setSubmitting(true); setError(''); setJob(null);
    try {
      const response = await fetch('/api/admin/music-studio/audio-production', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contentAssetId, title: title || 'Audio production', topic: topic || title || 'Music Studio',
          tracks: [
            { bucket: 'music-studio-beats', storage_path: beat.storage_path, role: 'instrumental',
              settings: { bpm: beat.bpm, gain_db: Number(beatGain) } },
            { bucket: 'music-studio-media', storage_path: audio.storage_path, role: 'lead-vocal',
              settings: { gain_db: Number(vocalGain), pitch_shift_semitones: Number(pitch), offset_ms: Number(offset) } },
          ],
          options: { target_bpm: targetBpm ? Number(targetBpm) : beat.bpm },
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
      } catch { /* transient poll errors do not change the job state */ }
    };
    const timer = window.setInterval(() => void poll(), 5000);
    void poll();
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [job?.id, job?.status]);

  return (
    <section className="mt-4 rounded-2xl border border-[#D8E6F5] bg-[#F7FAFE] p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold uppercase tracking-wide text-[#0B5BC1]">Audio Production</h3>
        <Button size="sm" variant="outline" onClick={() => void loadSources()} disabled={loading || !contentAssetId}>Refresh sources</Button>
      </div>
      <p className="mb-3 text-xs text-[#637B98]">Combine a saved vocal recording with a rights-cleared beat. Adjust tempo, balance, timing and pitch before mastering.</p>
      {!contentAssetId && <p className="text-xs text-amber-700">Save this song script first, then load its audio sources here.</p>}
      {contentAssetId && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label>Instrumental beat</Label>
            <select value={beatId} onChange={(e) => setBeatId(e.target.value)} className="h-10 w-full rounded-md border border-[#C8DDF5] bg-white px-2 text-sm">
              <option value="">Choose a saved beat</option>
              {beats.map((beat) => <option key={beat.id} value={beat.id}>{beat.title}{beat.bpm ? ` · ${beat.bpm} BPM` : ''}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <Label>Vocal / audio track</Label>
            <select value={audioId} onChange={(e) => setAudioId(e.target.value)} className="h-10 w-full rounded-md border border-[#C8DDF5] bg-white px-2 text-sm">
              <option value="">Choose saved audio</option>
              {audioSources.map((source) => <option key={source.id} value={source.id}>{source.title}</option>)}
            </select>
          </div>
          <div className="space-y-1"><Label>Target BPM (optional)</Label><Input type="number" min="40" max="240" value={targetBpm} onChange={(e) => setTargetBpm(e.target.value)} placeholder="Use beat BPM" /></div>
          <div className="space-y-1"><Label>Vocal gain (dB)</Label><Input type="number" min="-24" max="12" value={vocalGain} onChange={(e) => setVocalGain(e.target.value)} /></div>
          <div className="space-y-1"><Label>Beat gain (dB)</Label><Input type="number" min="-24" max="12" value={beatGain} onChange={(e) => setBeatGain(e.target.value)} /></div>
          <div className="space-y-1"><Label>Vocal pitch shift (semitones)</Label><Input type="number" min="-6" max="6" value={pitch} onChange={(e) => setPitch(e.target.value)} /></div>
          <div className="space-y-1"><Label>Vocal timing offset (ms)</Label><Input type="number" min="-30000" max="30000" value={offset} onChange={(e) => setOffset(e.target.value)} /></div>
          <div className="sm:col-span-2">
            <Button onClick={() => void submit()} disabled={submitting || !contentAssetId || !beatId || !audioId || loading} className="bg-[#0B5BC1] text-white">
              {submitting ? 'Queueing mix…' : 'Mix, master & export'}
            </Button>
          </div>
        </div>
      )}
      {loading && <p className="mt-2 text-xs text-[#637B98]">Loading saved audio and beats…</p>}
      {error && <p role="alert" className="mt-2 rounded-md bg-red-50 p-2 text-xs text-red-700">{error}</p>}
      {job && (
        <div className="mt-3 rounded-xl border border-[#D8E6F5] bg-white p-3">
          <div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold">Audio production job</span><span className="text-xs">{job.status}</span></div>
          {job.status !== 'completed' && job.status !== 'failed' && <Progress value={job.progress ?? 0} className="mt-2 h-2" />}
          <p className="mt-1 text-[11px] text-[#637B98]">{job.stage_message || job.stage || 'Queued'} · {job.progress ?? 0}%</p>
          {job.status === 'failed' && <p className="mt-2 text-xs text-red-600">{job.error_message || 'Audio production failed'}</p>}
          {job.status === 'completed' && (
            <div className="mt-2 flex flex-wrap gap-3 text-xs font-semibold text-[#0B5BC1]">
              {job.audio_exports?.wav?.url && <a href={job.audio_exports.wav.url} target="_blank" rel="noreferrer" className="underline">Master WAV</a>}
              {job.audio_exports?.mp3?.url && <a href={job.audio_exports.mp3.url} target="_blank" rel="noreferrer" className="underline">Master MP3</a>}
              {(job.audio_stems ?? []).map((stem) => <a key={stem.url} href={stem.url} target="_blank" rel="noreferrer" className="underline">{stem.role} stem</a>)}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
