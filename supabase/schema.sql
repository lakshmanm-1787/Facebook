-- SocialConnect database schema
-- Run the entire file in Supabase Dashboard -> SQL Editor -> New query.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default 'Campus Member',
  bio text,
  department text,
  avatar_url text,
  cover_url text,
  created_at timestamptz not null default now()
);

create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  content text,
  media_url text,
  created_at timestamptz not null default now(),
  constraint post_has_content_or_media check (coalesce(length(trim(content)),0)>0 or media_url is not null)
);
create table if not exists public.post_likes (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(post_id,user_id)
);
create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  content text not null check(length(trim(content))>0),
  created_at timestamptz not null default now()
);
create table if not exists public.reels (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  caption text,
  video_url text not null,
  created_at timestamptz not null default now()
);
create table if not exists public.friendships (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  receiver_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check(status in ('pending','accepted','rejected')),
  created_at timestamptz not null default now(),
  unique(sender_id,receiver_id),
  check(sender_id<>receiver_id)
);
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  receiver_id uuid not null references public.profiles(id) on delete cascade,
  content text not null check(length(trim(content))>0),
  created_at timestamptz not null default now()
);
create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  created_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);
create table if not exists public.group_members (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key(group_id,user_id)
);
create table if not exists public.saved_posts (
  user_id uuid not null references public.profiles(id) on delete cascade,
  post_id uuid not null references public.posts(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(user_id,post_id)
);
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  event_date timestamptz not null,
  location text,
  category text,
  created_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);
create table if not exists public.event_rsvps (
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(event_id,user_id)
);
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  message text not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

-- Enable Row Level Security on every user-data table.
alter table public.profiles enable row level security;
alter table public.posts enable row level security;
alter table public.post_likes enable row level security;
alter table public.comments enable row level security;
alter table public.reels enable row level security;
alter table public.friendships enable row level security;
alter table public.messages enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.saved_posts enable row level security;
alter table public.events enable row level security;
alter table public.event_rsvps enable row level security;
alter table public.notifications enable row level security;

-- Profiles: visible to signed-in users; only owner can modify.
create policy "Profiles readable by authenticated" on public.profiles for select to authenticated using (true);
create policy "Users insert own profile" on public.profiles for insert to authenticated with check (id = auth.uid());
create policy "Users update own profile" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- Posts: signed-in users can read; owner can create/update/delete.
create policy "Posts readable" on public.posts for select to authenticated using (true);
create policy "Create own posts" on public.posts for insert to authenticated with check (user_id = auth.uid());
create policy "Update own posts" on public.posts for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "Delete own posts" on public.posts for delete to authenticated using (user_id = auth.uid());

-- Likes and comments.
create policy "Likes readable" on public.post_likes for select to authenticated using (true);
create policy "Like as self" on public.post_likes for insert to authenticated with check (user_id = auth.uid());
create policy "Unlike as self" on public.post_likes for delete to authenticated using (user_id = auth.uid());
create policy "Comments readable" on public.comments for select to authenticated using (true);
create policy "Comment as self" on public.comments for insert to authenticated with check (user_id = auth.uid());
create policy "Delete own comments" on public.comments for delete to authenticated using (user_id = auth.uid());

-- Reels.
create policy "Reels readable" on public.reels for select to authenticated using (true);
create policy "Create own reels" on public.reels for insert to authenticated with check (user_id = auth.uid());
create policy "Delete own reels" on public.reels for delete to authenticated using (user_id = auth.uid());

-- Friend requests: sender and receiver can view; sender creates; receiver responds.
create policy "Participants read friendships" on public.friendships for select to authenticated using (sender_id = auth.uid() or receiver_id = auth.uid());
create policy "Send own friend request" on public.friendships for insert to authenticated with check (sender_id = auth.uid());
create policy "Receiver responds" on public.friendships for update to authenticated using (receiver_id = auth.uid()) with check (receiver_id = auth.uid());

-- Messages: only sender/receiver can read; sender creates.
create policy "Message participants read" on public.messages for select to authenticated using (sender_id = auth.uid() or receiver_id = auth.uid());
create policy "Sender sends message" on public.messages for insert to authenticated with check (sender_id = auth.uid());

-- Groups and membership.
create policy "Groups readable" on public.groups for select to authenticated using (true);
create policy "Create group" on public.groups for insert to authenticated with check (created_by = auth.uid());
create policy "Group members readable" on public.group_members for select to authenticated using (true);
create policy "Join as self" on public.group_members for insert to authenticated with check (user_id = auth.uid());
create policy "Leave own group" on public.group_members for delete to authenticated using (user_id = auth.uid());

-- Saved posts.
create policy "Read own saved posts" on public.saved_posts for select to authenticated using (user_id = auth.uid());
create policy "Save own posts" on public.saved_posts for insert to authenticated with check (user_id = auth.uid());
create policy "Unsave own posts" on public.saved_posts for delete to authenticated using (user_id = auth.uid());

-- Events and RSVPs.
create policy "Events readable" on public.events for select to authenticated using (true);
create policy "Create own events" on public.events for insert to authenticated with check (created_by = auth.uid());
create policy "Event RSVPs readable" on public.event_rsvps for select to authenticated using (true);
create policy "RSVP as self" on public.event_rsvps for insert to authenticated with check (user_id = auth.uid());
create policy "Cancel own RSVP" on public.event_rsvps for delete to authenticated using (user_id = auth.uid());

-- Notifications: recipient only.
create policy "Read own notifications" on public.notifications for select to authenticated using (user_id = auth.uid());
create policy "Update own notifications" on public.notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Storage bucket for user-uploaded photos and videos.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('social-media','social-media',true,52428800,
  array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','video/quicktime'])
on conflict (id) do nothing;

create policy "Public can view social media files" on storage.objects
for select using (bucket_id = 'social-media');
create policy "Authenticated users upload to own folder" on storage.objects
for insert to authenticated with check (
  bucket_id = 'social-media' and (storage.foldername(name))[1] = auth.uid()::text
);
create policy "Users update own media" on storage.objects
for update to authenticated using (
  bucket_id = 'social-media' and (storage.foldername(name))[1] = auth.uid()::text
);
create policy "Users delete own media" on storage.objects
for delete to authenticated using (
  bucket_id = 'social-media' and (storage.foldername(name))[1] = auth.uid()::text
);

-- Useful indexes.
create index if not exists posts_created_at_idx on public.posts(created_at desc);
create index if not exists comments_post_id_idx on public.comments(post_id);
create index if not exists messages_pair_created_idx on public.messages(sender_id,receiver_id,created_at);
create index if not exists events_date_idx on public.events(event_date);
