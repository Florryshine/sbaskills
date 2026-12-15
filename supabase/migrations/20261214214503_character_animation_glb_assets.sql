-- Private Storage bucket for imported GLB characters, environments and props.
-- Render workers access it with the service role; admin browsers upload using short-lived signed TUS tokens.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'character-animation-assets',
  'character-animation-assets',
  false,
  52428800,
  array['model/gltf-binary']::text[]
)
on conflict (id) do update
set name = excluded.name,
    public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;
