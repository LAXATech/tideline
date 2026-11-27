-- Tideline Supabase Database Schema & Row Level Security (RLS)
-- Run this script in your Supabase Dashboard -> SQL Editor.

-- 1. PROFILES TABLE
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null,
  email text not null,
  avatar_url text,
  bio text,
  location text,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "Authenticated users can view profiles" on public.profiles;
create policy "Authenticated users can view profiles"
  on public.profiles for select
  to authenticated
  using (true);

-- Profiles are created by the auth trigger, so clients never need INSERT.
drop policy if exists "Users can insert their own profile" on public.profiles;

drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile"
  on public.profiles for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- Automatically create a profile row whenever a new user signs up via Supabase Auth
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, name, email)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'name'), ''), split_part(new.email, '@', 1)),
    coalesce(new.email, '')
  )
  on conflict (id) do update
    set name = excluded.name,
        email = excluded.email;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- Backfill profiles for users created before this schema was applied.
insert into public.profiles (id, name, email)
select
  u.id,
  coalesce(
    nullif(trim(u.raw_user_meta_data ->> 'name'), ''),
    split_part(coalesce(u.email, ''), '@', 1),
    'Angler'
  ),
  coalesce(u.email, '')
from auth.users u
on conflict (id) do nothing;

-- Column-level privileges: never expose other users' email addresses, and only
-- allow clients to edit safe profile fields. Email is owned by Supabase Auth;
-- id/created_at are immutable.
revoke select, insert, update on public.profiles from anon;
revoke select on public.profiles from authenticated;
revoke insert, update on public.profiles from authenticated;

grant select (id, name, avatar_url, bio, location, created_at)
  on public.profiles to authenticated;
grant update (name, avatar_url, bio, location)
  on public.profiles to authenticated;


-- 2. POSTS TABLE
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text not null check (char_length(trim(title)) > 0),
  location text not null check (char_length(trim(location)) > 0),
  description text not null check (char_length(trim(description)) > 0),
  fishing_date date not null,
  fishing_time time not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_posts_user_id on public.posts (user_id);
create index if not exists idx_posts_created_at on public.posts (created_at desc);
create index if not exists idx_posts_user_created on public.posts (user_id, created_at desc);

create extension if not exists pg_trgm;
create index if not exists idx_posts_title_trgm on public.posts using gin (title gin_trgm_ops);
create index if not exists idx_posts_location_trgm on public.posts using gin (location gin_trgm_ops);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists set_posts_updated_at on public.posts;
create trigger set_posts_updated_at
  before update on public.posts
  for each row execute procedure public.set_updated_at();

alter table public.posts enable row level security;

drop policy if exists "Authenticated users can view posts" on public.posts;
create policy "Authenticated users can view posts"
  on public.posts for select
  to authenticated
  using (true);

drop policy if exists "Users can create their own posts" on public.posts;
create policy "Users can create their own posts"
  on public.posts for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update only their own posts" on public.posts;
create policy "Users can update only their own posts"
  on public.posts for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete only their own posts" on public.posts;
create policy "Users can delete only their own posts"
  on public.posts for delete
  to authenticated
  using (auth.uid() = user_id);

-- Keep ownership and timestamps server-controlled. Clients may only write the
-- user-editable columns.
revoke insert, update on public.posts from anon, authenticated;
grant insert (user_id, title, location, description, fishing_date, fishing_time)
  on public.posts to authenticated;
grant update (title, location, description, fishing_date, fishing_time)
  on public.posts to authenticated;


-- 3. POST INTERESTS TABLE
create table if not exists public.post_interests (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (post_id, user_id)
);

create index if not exists idx_post_interests_post_id on public.post_interests (post_id);
create index if not exists idx_post_interests_user_id on public.post_interests (user_id);

alter table public.post_interests enable row level security;

drop policy if exists "Authenticated users can view post interests" on public.post_interests;
create policy "Authenticated users can view post interests"
  on public.post_interests for select
  to authenticated
  using (true);

drop policy if exists "Users can mark their own interest" on public.post_interests;
create policy "Users can mark their own interest"
  on public.post_interests for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can remove their own interest" on public.post_interests;
create policy "Users can remove their own interest"
  on public.post_interests for delete
  to authenticated
  using (auth.uid() = user_id);

revoke insert on public.post_interests from anon, authenticated;
grant insert (post_id, user_id) on public.post_interests to authenticated;


-- 4. NOTIFICATIONS TABLE
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  actor_id uuid not null references public.profiles (id) on delete cascade,
  post_id uuid references public.posts (id) on delete cascade,
  title text not null,
  body text not null,
  type text not null default 'interest',
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

-- Upgrade older databases that predate the notification type column.
alter table public.notifications add column if not exists type text not null default 'interest';

create index if not exists idx_notifications_user_id on public.notifications (user_id, created_at desc);
create index if not exists idx_notifications_user_unread on public.notifications (user_id, is_read, created_at desc);

alter table public.notifications enable row level security;

drop policy if exists "Users can view their own notifications" on public.notifications;
create policy "Users can view their own notifications"
  on public.notifications for select
  to authenticated
  using (auth.uid() = user_id);

-- Notifications are written only by trusted database triggers, never by clients,
-- so users cannot forge or spam notifications for other accounts.
drop policy if exists "Users can create notifications for actions they perform" on public.notifications;
revoke insert on public.notifications from anon, authenticated;

drop policy if exists "Users can mark their own notifications read" on public.notifications;
create policy "Users can mark their own notifications read"
  on public.notifications for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

revoke update on public.notifications from anon, authenticated;
grant update (is_read) on public.notifications to authenticated;

create or replace function public.notify_post_interested()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  owner_id uuid;
  post_title text;
  post_location text;
  actor_name text;
begin
  select p.user_id, p.title, p.location
    into owner_id, post_title, post_location
  from public.posts p
  where p.id = new.post_id;

  if owner_id is null or owner_id = new.user_id then
    return new;
  end if;

  -- Collapse rapid interest toggling into at most one notification per day.
  if exists (
    select 1
    from public.notifications n
    where n.user_id = owner_id
      and n.actor_id = new.user_id
      and n.post_id = new.post_id
      and n.created_at > now() - interval '1 day'
  ) then
    return new;
  end if;

  select name into actor_name from public.profiles where id = new.user_id;

  insert into public.notifications (user_id, actor_id, post_id, title, body)
  values (
    owner_id,
    new.user_id,
    new.post_id,
    coalesce(nullif(trim(actor_name), ''), 'An angler') || ' showed interest',
    coalesce(nullif(trim(actor_name), ''), 'An angler') || ' is interested in "' ||
      coalesce(post_title, 'your trip') || '"' ||
      case
        when post_location is null or trim(post_location) = '' then '.'
        else ' at ' || post_location || '.'
      end
  );
  return new;
end;
$$;

drop trigger if exists on_post_interest_created on public.post_interests;
create trigger on_post_interest_created
  after insert on public.post_interests
  for each row execute procedure public.notify_post_interested();


-- 5. MESSAGES TABLE (Private 1-to-1 Chat)
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles (id) on delete cascade,
  receiver_id uuid not null references public.profiles (id) on delete cascade,
  post_id uuid references public.posts (id) on delete set null,
  kind text not null default 'text' check (kind in ('text', 'location_share', 'contact_share')),
  message text not null check (char_length(trim(message)) > 0),
  location_text text,
  contact_info text,
  -- Delivery receipts: 'sent' -> 'delivered' (receiver's client picked it up) -> 'seen' (receiver opened the chat)
  status text not null default 'sent',
  read_at timestamptz,
  created_at timestamptz not null default now()
);

-- Upgrade older databases that predate the receipt columns.
alter table public.messages add column if not exists status text not null default 'sent';
alter table public.messages add column if not exists read_at timestamptz;

do $$
begin
  alter table public.messages
    add constraint messages_status_check check (status in ('sent', 'delivered', 'seen'));
exception when duplicate_object then null;
end $$;

create index if not exists idx_messages_sender_receiver on public.messages (sender_id, receiver_id, created_at);
create index if not exists idx_messages_receiver_sender on public.messages (receiver_id, sender_id, created_at);
create index if not exists idx_messages_receiver_created on public.messages (receiver_id, created_at desc);
create index if not exists idx_messages_sender_created on public.messages (sender_id, created_at desc);
create index if not exists idx_messages_receiver_unread on public.messages (receiver_id, created_at desc) where status <> 'seen';

alter table public.messages enable row level security;

drop policy if exists "Users can read only messages they sent or received" on public.messages;
create policy "Users can read only messages they sent or received"
  on public.messages for select
  to authenticated
  using (auth.uid() = sender_id or auth.uid() = receiver_id);

drop policy if exists "Users can send messages only as themselves" on public.messages;
create policy "Users can send messages only as themselves"
  on public.messages for insert
  to authenticated
  with check (auth.uid() = sender_id and sender_id <> receiver_id);

revoke insert on public.messages from anon, authenticated;
grant insert (
  sender_id,
  receiver_id,
  post_id,
  kind,
  message,
  location_text,
  contact_info
) on public.messages to authenticated;

-- Only the receiver may advance receipts, and only on the receipt columns.
drop policy if exists "Users can update receipts of messages they receive" on public.messages;
create policy "Users can update receipts of messages they receive"
  on public.messages for update
  to authenticated
  using (auth.uid() = receiver_id)
  with check (auth.uid() = receiver_id);

revoke update on public.messages from anon, authenticated;
grant update (status, read_at) on public.messages to authenticated;

-- Keep receipt timestamps consistent with the status the client writes.
create or replace function public.set_message_read_at()
returns trigger
language plpgsql
as $$
begin
  if new.status = 'seen' and new.read_at is null then
    new.read_at = now();
  end if;
  if new.status <> 'seen' then
    new.read_at = null;
  end if;
  return new;
end;
$$;

drop trigger if exists set_messages_read_at on public.messages;
create trigger set_messages_read_at
  before update on public.messages
  for each row execute procedure public.set_message_read_at();


-- 6. AVATARS STORAGE BUCKET
-- Enforce image-only uploads and a 2 MB cap at the storage layer (not just in the UI).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'avatars',
  'avatars',
  true,
  2097152,
  array['image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Public can view avatars" on storage.objects;
create policy "Public can view avatars"
  on storage.objects for select
  to public
  using (bucket_id = 'avatars');

drop policy if exists "Authenticated users can upload their own avatar" on storage.objects;
create policy "Authenticated users can upload their own avatar"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Authenticated users can update their own avatar" on storage.objects;
create policy "Authenticated users can update their own avatar"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);


-- 7. REALTIME PUBLICATION
do $$
begin
  alter publication supabase_realtime add table public.posts;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.post_interests;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.notifications;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.messages;
exception when duplicate_object then null;
end $$;

-- Ask PostgREST to refresh its schema cache after the privilege changes above.
notify pgrst, 'reload schema';
