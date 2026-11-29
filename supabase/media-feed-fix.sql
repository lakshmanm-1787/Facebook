-- Run once in Supabase SQL Editor.
-- Adds explicit media type support for image/video posts and ensures the media bucket exists.
alter table public.posts add column if not exists media_type text
  check (media_type is null or media_type in ('image','video'));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'social-media', 'social-media', true, 52428800,
  array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','video/quicktime']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Public media can be viewed without signing in; uploads remain restricted to each user's folder.
drop policy if exists "Public can view social media files" on storage.objects;
create policy "Public can view social media files"
on storage.objects for select
using (bucket_id = 'social-media');

drop policy if exists "Authenticated users upload to own folder" on storage.objects;
create policy "Authenticated users upload to own folder"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'social-media'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists "Users update own media" on storage.objects;
create policy "Users update own media"
on storage.objects for update to authenticated
using (bucket_id = 'social-media' and (storage.foldername(name))[1] = (select auth.uid())::text)
with check (bucket_id = 'social-media' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "Users delete own media" on storage.objects;
create policy "Users delete own media"
on storage.objects for delete to authenticated
using (bucket_id = 'social-media' and (storage.foldername(name))[1] = (select auth.uid())::text);
