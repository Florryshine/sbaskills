-- Persist which configured storage backend holds each completed Cartoon Studio video.
alter table public.cartoon_projects
  add column if not exists storage_provider text;

comment on column public.cartoon_projects.storage_provider is
  'Storage provider used for the rendered video (r2, supabase, or cloudinary).';

notify pgrst, 'reload schema';
