'use client';

import { useCallback, useEffect, useState } from 'react';
import { AudioLines, Music2, Trash2, UploadCloud } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { createBrowserClient } from '@/lib/supabase';

type Beat = {
  id: string; title: string; genre: string; bpm: number | null; musical_key: string | null;
  duration_seconds: number | null; license_type: string; attribution: string | null;
  source_url: string | null; file_size_bytes: number; previewUrl: string | null; status: string;
};

const LICENSE_LABELS: Record<string, string> = {
  original: 'Original — created/owned by me',
  cc0: 'CC0 — public domain dedication',
  cc_by: 'Creative Commons Attribution',
  licensed: 'I have a commercial licence',
  public_domain: 'Public domain',
};

export default function BeatLibrary() {
  const [open, setOpen] = useState(false);
  const [beats, setBeats] = useState<Beat[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [title, setTitle] = useState('');
  const [genre, setGenre] = useState('other');
  const [bpm, setBpm] = useState('');
  const [musicalKey, setMusicalKey] = useState('');
  const [licenseType, setLicenseType] = useState('original');
  const [attribution, setAttribution] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch('/api/admin/music-studio/beats', { cache: 'no-store' });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || 'Could not load beat library');
      setBeats(json.beats ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { if (open) void load(); }, [open, load]);

  const upload = async () => {
    if (!file || !title.trim()) { setError('Add a title and choose an audio file.'); return; }
    if (licenseType !== 'original' && !attribution.trim()) { setError('Add the creator/licence attribution before uploading.'); return; }
    setUploading(true); setError('');\n    const inferredMime = file.type || ({ mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', flac: 'audio/flac', m4a: 'audio/mp4', aac: 'audio/aac' } as Record<string, string>)[file.name.split('.').pop()?.toLowerCase() || ''] || '';
    try {
      const preparedResponse = await fetch('/api/admin/music-studio/beats', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title, genre, bpm: bpm || null, musicalKey: musicalKey || null,
          licenseType, attribution, sourceUrl, fileName: file.name, mimeType: inferredMime,
          fileSizeBytes: file.size,
        }),
      });
      const prepared = await preparedResponse.json();
      if (!preparedResponse.ok) throw new Error(prepared.error || 'Could not prepare upload');

      const supabase = createBrowserClient();
      const { error: uploadError } = await supabase.storage.from(prepared.bucket)
        .uploadToSignedUrl(prepared.path, prepared.token, file, { contentType: inferredMime, upsert: false });
      if (uploadError) throw new Error(`Audio upload failed: ${uploadError.message}`);

      const completeResponse = await fetch('/api/admin/music-studio/beats', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: prepared.beat.id }),
      });
      const complete = await completeResponse.json();
      if (!completeResponse.ok) throw new Error(complete.error || 'Could not finalize the beat upload');
      setTitle(''); setBpm(''); setMusicalKey(''); setAttribution(''); setSourceUrl(''); setFile(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setUploading(false); }
  };

  const remove = async (beat: Beat) => {
    if (!confirm(`Delete "${beat.title}" from the private beat library?`)) return;
    const response = await fetch(`/api/admin/music-studio/beats?id=${encodeURIComponent(beat.id)}`, { method: 'DELETE' });
    const json = await response.json();
    if (!response.ok) { setError(json.error || 'Could not delete beat'); return; }
    await load();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="border-[#B8D1EF] bg-white">
          <Music2 className="mr-1.5 h-4 w-4" /> Beat Library
          {beats.length > 0 && <span className="ml-1 rounded-full bg-[#EAF3FF] px-1.5 text-[11px]">{beats.length}</span>}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[88vh] overflow-y-auto border-[#C8DDF5] bg-white text-[#12345B] sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Private source-beat library</DialogTitle>
          <DialogDescription className="text-[#526B89]">
            Upload beats you created or have rights to use. Source audio stays private; it is not published as a public asset.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 rounded-xl border border-[#D8E6F5] bg-[#F7FAFF] p-3 sm:grid-cols-2">
          <div className="space-y-1"><Label>Beat title</Label><Input value={title} onChange={e => setTitle(e.target.value)} placeholder="My Afrobeats instrumental" /></div>
          <div className="space-y-1"><Label>Genre</Label><Input value={genre} onChange={e => setGenre(e.target.value)} placeholder="Afrobeats, Gospel, Amapiano…" /></div>
          <div className="space-y-1"><Label>BPM (optional)</Label><Input type="number" min="40" max="240" value={bpm} onChange={e => setBpm(e.target.value)} placeholder="e.g. 104" /></div>
          <div className="space-y-1"><Label>Key (optional)</Label><Input value={musicalKey} onChange={e => setMusicalKey(e.target.value)} placeholder="e.g. C minor" /></div>
          <div className="space-y-1 sm:col-span-2">
            <Label>Rights / licence</Label>
            <select className="h-10 w-full rounded-md border border-[#C8DDF5] bg-white px-3 text-sm" value={licenseType} onChange={e => setLicenseType(e.target.value)}>
              {Object.entries(LICENSE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          {licenseType !== 'original' && <div className="space-y-1 sm:col-span-2"><Label>Attribution / licence details (required)</Label><Input value={attribution} onChange={e => setAttribution(e.target.value)} placeholder="Creator, licence terms, and required credit" /></div>}
          <div className="space-y-1 sm:col-span-2"><Label>Source / licence URL (optional)</Label><Input value={sourceUrl} onChange={e => setSourceUrl(e.target.value)} placeholder="https://…" /></div>
          <div className="space-y-1 sm:col-span-2">
            <Label>Audio file (MP3, WAV, OGG, FLAC, M4A or AAC; max 50 MB)</Label>
            <Input type="file" accept="audio/mpeg,audio/mp3,audio/wav,audio/x-wav,audio/ogg,audio/flac,audio/mp4,audio/aac,.mp3,.wav,.ogg,.flac,.m4a,.aac" onChange={e => setFile(e.target.files?.[0] ?? null)} />
          </div>
          <div className="sm:col-span-2">
            <Button onClick={() => void upload()} disabled={uploading || !file || !title.trim()} className="bg-[#0B5BC1] text-white">
              <UploadCloud className="mr-2 h-4 w-4" /> {uploading ? 'Uploading securely…' : 'Upload beat'}
            </Button>
          </div>
        </div>
        {error && <p role="alert" className="rounded-md bg-red-50 p-2 text-sm text-red-700">{error}</p>}
        <div className="space-y-2">
          <div className="flex items-center justify-between"><h3 className="text-sm font-bold">Saved beats</h3><Button variant="ghost" size="sm" onClick={() => void load()}>Refresh</Button></div>
          {loading && <p className="text-sm text-[#637B98]">Loading…</p>}
          {!loading && beats.length === 0 && <p className="text-sm text-[#637B98]">No beats uploaded yet.</p>}
          {beats.map(beat => (
            <div key={beat.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-[#D8E6F5] p-3">
              <AudioLines className="h-5 w-5 shrink-0 text-[#0B5BC1]" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{beat.title}</p>
                <p className="text-xs text-[#637B98]">{beat.genre} · {beat.bpm ? `${beat.bpm} BPM` : 'BPM unknown'} · {LICENSE_LABELS[beat.license_type] ?? beat.license_type}</p>
                {beat.attribution && <p className="truncate text-[11px] text-[#637B98]">{beat.attribution}</p>}
              </div>
              {beat.previewUrl && <audio controls preload="none" src={beat.previewUrl} className="h-9 max-w-[190px]" />}
              <Button variant="ghost" size="icon" aria-label={`Delete ${beat.title}`} onClick={() => void remove(beat)}><Trash2 className="h-4 w-4" /></Button>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
