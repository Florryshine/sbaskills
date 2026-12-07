-- Music Studio 2: licensed source-beat library.
-- Private source audio is deliberately separated from the public final-output bucket.

create table if not exists public.music_beats (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 160),
  genre text not null default 'other',
  bpm integer check (bpm is null or bpm between 40 and 240),
  musical_key text,
  duration_seconds numeric(10,2) check (duration_seconds is null or duration_seconds > 0),
  license_type text not null check (license_type in ('original','cc0','cc_by','licensed','public_domain')),
  attribution text,
  source_url text,
  storage_path text not null unique,
  mime_type text not null,
  file_size_bytes bigint not null check (file_size_bytes > 0 and file_size_bytes <= 52428800),
  status text not null default 'uploading' check (status in ('uploading','ready','archived')),
  uploaded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint music_beats_attribution_required check (
    license_type = 'original' or (attribution is not null and char_length(trim(attribution)) > 0)
  )
);

create index if not exists idx_music_beats_ready_created
  on public.music_beats(created_at desc) where status = 'ready';
create index if not exists idx_music_beats_genre_bpm
  on public.music_beats(genre,bpm) where status = 'ready';

alter table public.music_beats enable row level security;
revoke all on public.music_beats from anon, authenticated;
grant all on public.music_beats to service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values (
  'music-studio-beats','music-studio-beats',false,52428800,
  array['audio/mpeg','audio/mp3','audio/wav','audio/x-wav','audio/ogg','audio/flac','audio/mp4','audio/aac']
)
on conflict (id) do update set
  public=false,
  file_size_limit=52428800,
  allowed_mime_types=excluded.allowed_mime_types;
