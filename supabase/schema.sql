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
security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, name, email)
  values (
    new.id,
    left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'name'), ''), nullif(split_part(new.email, '@', 1), ''), 'Angler'), 80),
    coalesce(new.email, '')
  )
  on conflict (id) do update
    set name = excluded.name,
        email = excluded.email;
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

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
  fishing_timezone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.posts
  add column if not exists fishing_timezone text;
alter table public.posts alter column fishing_timezone drop default;
alter table public.posts alter column fishing_timezone drop not null;
alter table public.posts drop constraint if exists posts_fishing_timezone_check;
alter table public.posts add constraint posts_fishing_timezone_check
  check (char_length(fishing_timezone) between 1 and 80);

create index if not exists idx_posts_user_id on public.posts (user_id);
create index if not exists idx_posts_created_at on public.posts (created_at desc);
create index if not exists idx_posts_user_created on public.posts (user_id, created_at desc);

create extension if not exists pg_trgm;
create index if not exists idx_posts_title_trgm on public.posts using gin (title gin_trgm_ops);
create index if not exists idx_posts_location_trgm on public.posts using gin (location gin_trgm_ops);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
revoke all on function public.set_updated_at() from public, anon, authenticated;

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
grant insert (user_id, title, location, description, fishing_date, fishing_time, fishing_timezone)
  on public.posts to authenticated;
grant update (title, location, description, fishing_date, fishing_time, fishing_timezone)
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
set search_path = ''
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

revoke all on function public.notify_post_interested() from public, anon, authenticated;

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

-- Bound user-generated content at the database boundary. The trigger checks
-- only fields being written, so legacy oversized rows do not block receipt
-- updates and are not modified by this migration.
create or replace function public.enforce_content_limits()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_table_name = 'profiles' then
    if tg_op = 'INSERT' then
      if new.name is null or new.name ~ '^[[:space:]]*$'
        or char_length(btrim(new.name)) not between 1 and 80
        or char_length(coalesce(new.bio, '')) > 500
        or char_length(coalesce(new.location, '')) > 200
        or (new.avatar_url is not null and new.avatar_url <> ''
          and (char_length(new.avatar_url) > 500 or new.avatar_url !~ '^https?://[^/]+/storage/v1/object/public/avatars/')) then
        raise exception 'Profile fields exceed allowed limits.' using errcode = '22023';
      end if;
    else
      if new.name is distinct from old.name
        and (new.name is null or new.name ~ '^[[:space:]]*$'
          or char_length(btrim(new.name)) not between 1 and 80) then
        raise exception 'Name must be between 1 and 80 characters.' using errcode = '22023';
      end if;
      if new.bio is distinct from old.bio and char_length(coalesce(new.bio, '')) > 500 then
        raise exception 'Bio must be at most 500 characters.' using errcode = '22023';
      end if;
      if new.location is distinct from old.location and char_length(coalesce(new.location, '')) > 200 then
        raise exception 'Location must be at most 200 characters.' using errcode = '22023';
      end if;
      if new.avatar_url is distinct from old.avatar_url
        and new.avatar_url is not null and new.avatar_url <> ''
        and (char_length(new.avatar_url) > 500 or new.avatar_url !~ '^https?://[^/]+/storage/v1/object/public/avatars/') then
        raise exception 'Avatar URL must reference the avatars storage bucket.' using errcode = '22023';
      end if;
    end if;
  elsif tg_table_name = 'posts' then
    if tg_op = 'INSERT' then
      if new.title ~ '^[[:space:]]*$' or char_length(btrim(new.title)) not between 1 and 120
        or new.location ~ '^[[:space:]]*$'
        or char_length(btrim(new.location)) not between 1 and 200
        or new.description ~ '^[[:space:]]*$'
        or char_length(btrim(new.description)) not between 1 and 2000 then
        raise exception 'Post fields exceed allowed limits.' using errcode = '22023';
      end if;
    else
      if new.title is distinct from old.title
        and (new.title ~ '^[[:space:]]*$' or char_length(btrim(new.title)) not between 1 and 120) then
        raise exception 'Title must be between 1 and 120 characters.' using errcode = '22023';
      end if;
      if new.location is distinct from old.location
        and (new.location ~ '^[[:space:]]*$' or char_length(btrim(new.location)) not between 1 and 200) then
        raise exception 'Location must be between 1 and 200 characters.' using errcode = '22023';
      end if;
      if new.description is distinct from old.description
        and (new.description ~ '^[[:space:]]*$'
          or char_length(btrim(new.description)) not between 1 and 2000) then
        raise exception 'Description must be between 1 and 2000 characters.' using errcode = '22023';
      end if;
    end if;
  elsif tg_table_name = 'messages' then
    if tg_op = 'INSERT' then
      if new.message ~ '^[[:space:]]*$' or char_length(btrim(new.message)) not between 1 and 2000
        or char_length(coalesce(new.location_text, '')) > 200
        or char_length(coalesce(new.contact_info, '')) > 500 then
        raise exception 'Message fields exceed allowed limits.' using errcode = '22023';
      end if;
      if new.kind = 'text' and (new.location_text is not null or new.contact_info is not null) then
        raise exception 'Text messages cannot include location or contact payloads.' using errcode = '22023';
      end if;
      if new.kind = 'location_share' and (new.location_text is null or btrim(new.location_text) = '' or new.contact_info is not null) then
        raise exception 'Location share messages require a location.' using errcode = '22023';
      end if;
      if new.kind = 'contact_share' and (new.contact_info is null or btrim(new.contact_info) = '' or new.location_text is not null) then
        raise exception 'Contact share messages require contact information.' using errcode = '22023';
      end if;
    else
      if new.message is distinct from old.message
        and (new.message ~ '^[[:space:]]*$' or char_length(btrim(new.message)) not between 1 and 2000) then
        raise exception 'Message must be between 1 and 2000 characters.' using errcode = '22023';
      end if;
      if new.location_text is distinct from old.location_text and char_length(coalesce(new.location_text, '')) > 200 then
        raise exception 'Shared location must be at most 200 characters.' using errcode = '22023';
      end if;
      if new.contact_info is distinct from old.contact_info and char_length(coalesce(new.contact_info, '')) > 500 then
        raise exception 'Shared contact information must be at most 500 characters.' using errcode = '22023';
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists enforce_profile_content_limits on public.profiles;
create trigger enforce_profile_content_limits
  before insert or update on public.profiles
  for each row execute function public.enforce_content_limits();

drop trigger if exists enforce_post_content_limits on public.posts;
create trigger enforce_post_content_limits
  before insert or update on public.posts
  for each row execute function public.enforce_content_limits();

drop trigger if exists enforce_message_content_limits on public.messages;
create trigger enforce_message_content_limits
  before insert or update on public.messages
  for each row execute function public.enforce_content_limits();

revoke all on function public.enforce_content_limits() from public, anon, authenticated;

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

-- Serialize per-sender checks so concurrent requests cannot bypass throttles.
create or replace function public.enforce_message_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  messages_last_minute bigint;
  messages_last_day bigint;
begin
  if auth.uid() is null or auth.uid() is distinct from new.sender_id then
    raise exception 'Messages must be sent by the authenticated account.' using errcode = '42501';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(new.sender_id::text, 0)
  );

  select count(*) into messages_last_minute
  from public.messages
  where sender_id = new.sender_id
    and created_at > current_timestamp - interval '1 minute';

  if messages_last_minute >= 20 then
    raise exception 'Message rate limit reached. Try again shortly.' using errcode = 'P0001';
  end if;

  select count(*) into messages_last_day
  from public.messages
  where sender_id = new.sender_id
    and created_at > current_timestamp - interval '1 day';

  if messages_last_day >= 200 then
    raise exception 'Daily message limit reached.' using errcode = 'P0001';
  end if;

  return new;
end;
$$;

drop trigger if exists enforce_message_rate_limit on public.messages;
create trigger enforce_message_rate_limit
  before insert on public.messages
  for each row execute function public.enforce_message_rate_limit();

revoke all on function public.enforce_message_rate_limit() from public, anon, authenticated;

alter table public.messages enable row level security;

-- Receipt clients use the old status to count a transition only once. RLS
-- still limits each Realtime subscriber to their own sent/received rows.
alter table public.messages replica identity full;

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
set search_path = ''
as $$
begin
  if old.status = 'seen' and new.status <> 'seen' then
    raise exception 'Message receipts cannot be downgraded.' using errcode = '22023';
  end if;
  if old.status = 'delivered' and new.status = 'sent' then
    raise exception 'Message receipts cannot be downgraded.' using errcode = '22023';
  end if;

  if new.status = 'seen' then
    new.read_at = coalesce(old.read_at, clock_timestamp());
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
revoke all on function public.set_message_read_at() from public, anon, authenticated;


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
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Authenticated users can delete their own avatars" on storage.objects;
create policy "Authenticated users can delete their own avatars"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- Allow a signed-in user to delete only their own Auth record. FK cascades
-- remove their profile, posts, interests, notifications, and chat messages.
create or replace function public.delete_own_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  account_id uuid := auth.uid();
begin
  if account_id is null then
    raise exception 'Authentication required.' using errcode = '28000';
  end if;

  if exists (
    select 1
    from storage.objects
    where bucket_id = 'avatars'
      and (name = account_id::text or name like account_id::text || '/%')
  ) then
    raise exception 'Remove avatar objects before deleting this account.' using errcode = '23503';
  end if;

  delete from auth.users where id = account_id;
  if not found then
    raise exception 'Account not found.' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.delete_own_account() from public, anon;
grant execute on function public.delete_own_account() to authenticated;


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


-- 8. WEB PUSH SUBSCRIPTIONS, USER PREFERENCES, AND SERVER OUTBOX
create table if not exists public.push_preferences (
  user_id uuid primary key references auth.users (id) on delete cascade,
  enabled boolean not null default false,
  interests boolean not null default true,
  messages boolean not null default true,
  trip_reminders boolean not null default true,
  timezone text not null default 'UTC',
  updated_at timestamptz not null default now(),
  constraint push_preferences_timezone_length check (char_length(timezone) between 1 and 80)
);

alter table public.push_preferences enable row level security;
drop policy if exists "Users manage their own push preferences" on public.push_preferences;
create policy "Users manage their own push preferences"
  on public.push_preferences for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
grant select, insert, update, delete on public.push_preferences to authenticated;
revoke all on public.push_preferences from anon;

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  expiration_time timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint push_subscription_endpoint_https check (endpoint like 'https://%'),
  constraint push_subscription_key_lengths check (
    char_length(p256dh) between 40 and 100 and char_length(auth) between 16 and 100
  )
);

create index if not exists idx_push_subscriptions_user_id on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
drop policy if exists "Users manage their own push subscriptions" on public.push_subscriptions;
create policy "Users manage their own push subscriptions"
  on public.push_subscriptions for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
grant select, insert, update, delete on public.push_subscriptions to authenticated;
revoke all on public.push_subscriptions from anon;

create or replace function public.enforce_push_subscription_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  owned_subscriptions bigint;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(new.user_id::text, 0)
  );

  select count(*) into owned_subscriptions
  from public.push_subscriptions s
  where s.user_id = new.user_id
    and (tg_op <> 'UPDATE' or s.id <> old.id);

  if owned_subscriptions >= 10 then
    raise exception 'A maximum of 10 push devices can be enabled per account.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_push_subscription_limit() from public, anon, authenticated;
drop trigger if exists enforce_push_subscription_limit on public.push_subscriptions;
create trigger enforce_push_subscription_limit
  before insert or update on public.push_subscriptions
  for each row execute function public.enforce_push_subscription_limit();

-- The outbox is written only by trusted database triggers and read/updated only
-- by the Edge Function using its server-side service-role key.
create table if not exists public.push_delivery_events (
  id uuid primary key default gen_random_uuid(),
  event_key text not null unique,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('interest', 'message', 'trip_reminder', 'announcement')),
  title text not null,
  body text not null,
  target_url text not null default '/',
  created_at timestamptz not null default now(),
  processed_at timestamptz,
  locked_at timestamptz,
  attempts integer not null default 0,
  last_error text
);

create index if not exists idx_push_events_pending on public.push_delivery_events (created_at)
  where processed_at is null;
alter table public.push_delivery_events enable row level security;
revoke all on public.push_delivery_events from public, anon, authenticated;
grant select, insert, update, delete on public.push_delivery_events to service_role;

create table if not exists public.push_delivery_attempts (
  event_id uuid not null references public.push_delivery_events (id) on delete cascade,
  subscription_id uuid not null references public.push_subscriptions (id) on delete cascade,
  attempts integer not null default 0,
  delivered_at timestamptz,
  last_error text,
  updated_at timestamptz not null default now(),
  primary key (event_id, subscription_id)
);
alter table public.push_delivery_attempts enable row level security;
revoke all on public.push_delivery_attempts from public, anon, authenticated;
grant select, insert, update, delete on public.push_delivery_attempts to service_role;

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

-- Reads secrets only from Supabase Vault; never expose these values to client roles.
create or replace function public.invoke_push_dispatch(p_body jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  dispatch_url text;
  hook_secret text;
begin
  select decrypted_secret into dispatch_url
  from vault.decrypted_secrets
  where name = 'tideline_push_function_url';

  select decrypted_secret into hook_secret
  from vault.decrypted_secrets
  where name = 'tideline_push_hook_secret';

  if dispatch_url is null or hook_secret is null then
    raise warning 'Push dispatch Vault secrets are not configured; event remains in outbox.';
    return;
  end if;

  perform net.http_post(
    url := dispatch_url,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-tideline-push-secret', hook_secret
    ),
    body := p_body,
    timeout_milliseconds := 5000
  );
exception when others then
  raise warning 'Push dispatch request could not be queued; event remains in outbox.';
end;
$$;
revoke all on function public.invoke_push_dispatch(jsonb) from public, anon, authenticated;

create or replace function public.enqueue_notification_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  event_id uuid;
begin
  if new.type <> 'interest' or new.post_id is null then
    return new;
  end if;

  if not exists (
    select 1 from public.push_preferences pref
    where pref.user_id = new.user_id and pref.enabled and pref.interests
  ) then
    return new;
  end if;

  insert into public.push_delivery_events (event_key, user_id, kind, title, body, target_url)
  values (
    'notification:' || new.id::text,
    new.user_id,
    'interest',
    'New interest on your fishing post',
    'An angler showed interest in one of your fishing trips.',
    '/?push=post&id=' || new.post_id::text
  )
  on conflict (event_key) do nothing
  returning id into event_id;

  if event_id is not null then
    perform public.invoke_push_dispatch(jsonb_build_object('event_id', event_id));
  end if;
  return new;
end;
$$;
revoke all on function public.enqueue_notification_push() from public, anon, authenticated;

drop trigger if exists on_interest_push_enqueued on public.post_interests;
drop function if exists public.enqueue_interest_push();
drop trigger if exists on_notification_push_enqueued on public.notifications;
create trigger on_notification_push_enqueued
  after insert on public.notifications
  for each row execute procedure public.enqueue_notification_push();

create or replace function public.enqueue_message_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  peer_name text;
  event_id uuid;
  destination text;
begin
  if not exists (
    select 1 from public.push_preferences pref
    where pref.user_id = new.receiver_id and pref.enabled and pref.messages
  ) then
    return new;
  end if;

  select name into peer_name from public.profiles where id = new.sender_id;
  destination := '/?push=chat&user=' || new.sender_id::text;

  insert into public.push_delivery_events (event_key, user_id, kind, title, body, target_url)
  values (
    'message:' || new.id::text,
    new.receiver_id,
    'message',
    coalesce(nullif(trim(peer_name), ''), 'An angler') || case
      when new.post_id is null then ' sent you a message'
      else ' responded about your fishing trip'
    end,
    case when new.post_id is null then 'Open Tideline to read your private message.'
      else 'You have a new private message about a fishing trip.' end,
    destination
  )
  on conflict (event_key) do nothing
  returning id into event_id;

  if event_id is not null then
    perform public.invoke_push_dispatch(jsonb_build_object('event_id', event_id));
  end if;
  return new;
end;
$$;
revoke all on function public.enqueue_message_push() from public, anon, authenticated;

drop trigger if exists on_message_push_enqueued on public.messages;
create trigger on_message_push_enqueued
  after insert on public.messages
  for each row execute procedure public.enqueue_message_push();

create or replace function public.claim_push_delivery_event(p_event_id uuid)
returns setof public.push_delivery_events
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service role required.' using errcode = '42501';
  end if;

  return query
  update public.push_delivery_events e
  set locked_at = clock_timestamp(), attempts = e.attempts + 1
  where e.id = p_event_id
    and e.processed_at is null
    and (e.locked_at is null or e.locked_at < clock_timestamp() - interval '2 minutes')
  returning e.*;
end;
$$;
revoke all on function public.claim_push_delivery_event(uuid) from public, anon, authenticated;
grant execute on function public.claim_push_delivery_event(uuid) to service_role;

-- A five-minute job lets the Edge Function retry queued events and create
-- opt-in trip reminders. Schedule installation is idempotent on schema reruns.
do $$
declare
  existing_job bigint;
begin
  select jobid into existing_job from cron.job where jobname = 'tideline-push-dispatch';
  if existing_job is not null then
    perform cron.unschedule(existing_job);
  end if;

  perform cron.schedule(
    'tideline-push-dispatch',
    '*/5 * * * *',
    $job$
      select public.invoke_push_dispatch('{"mode":"scheduled"}'::jsonb);
    $job$
  );
end $$;

-- 9. ANNOUNCEMENTS & IDEMPOTENT PUSH BROADCASTS
-- Upgrade older databases that predate the 'announcement' push kind.
do $$
declare
  constraint_name text;
begin
  select c.conname into constraint_name
  from pg_constraint c
  where c.conrelid = 'public.push_delivery_events'::regclass
    and c.contype = 'c'
    and pg_get_constraintdef(c.oid) like '%trip_reminder%'
    and pg_get_constraintdef(c.oid) not like '%announcement%';

  if constraint_name is not null then
    execute format('alter table public.push_delivery_events drop constraint %I', constraint_name);
    alter table public.push_delivery_events
      add constraint push_delivery_events_kind_check
      check (kind in ('interest', 'message', 'trip_reminder', 'announcement'));
  end if;
end $$;

create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  announcement_key text not null unique,
  title text not null,
  body text not null,
  target_url text not null default '/',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.announcements enable row level security;
revoke all on public.announcements from public, anon, authenticated;
grant select, insert, update, delete on public.announcements to service_role;

create table if not exists public.announcement_deliveries (
  announcement_id uuid not null references public.announcements (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  delivered_at timestamptz not null default now(),
  primary key (announcement_id, user_id)
);

alter table public.announcement_deliveries enable row level security;
revoke all on public.announcement_deliveries from public, anon, authenticated;
grant select, insert, update, delete on public.announcement_deliveries to service_role;

create or replace function public.enqueue_announcements_for_user(p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  ann record;
  event_id uuid;
  queued_count integer := 0;
begin
  if not exists (
    select 1 from public.push_preferences pref
    where pref.user_id = p_user_id and pref.enabled
  ) then
    return 0;
  end if;

  if not exists (
    select 1 from public.push_subscriptions sub
    where sub.user_id = p_user_id
  ) then
    return 0;
  end if;

  for ann in
    select a.id, a.title, a.body, a.target_url
    from public.announcements a
    where a.active
      and not exists (
        select 1 from public.announcement_deliveries d
        where d.announcement_id = a.id and d.user_id = p_user_id
      )
  loop
    insert into public.announcement_deliveries (announcement_id, user_id)
    values (ann.id, p_user_id)
    on conflict (announcement_id, user_id) do nothing;

    if found then
      insert into public.push_delivery_events (event_key, user_id, kind, title, body, target_url)
      values (
        'announcement:' || ann.id::text || ':' || p_user_id::text,
        p_user_id,
        'announcement',
        ann.title,
        ann.body,
        ann.target_url
      )
      on conflict (event_key) do nothing
      returning id into event_id;

      if event_id is not null then
        perform public.invoke_push_dispatch(jsonb_build_object('event_id', event_id));
        queued_count := queued_count + 1;
      end if;
    end if;
  end loop;

  return queued_count;
end;
$$;
revoke all on function public.enqueue_announcements_for_user(uuid) from public, anon, authenticated;

create or replace function public.broadcast_announcement(
  p_announcement_key text,
  p_title text,
  p_body text,
  p_target_url text default '/'
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  usr record;
  total_queued integer := 0;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service role required.' using errcode = '42501';
  end if;

  insert into public.announcements (announcement_key, title, body, target_url, active)
  values (p_announcement_key, p_title, p_body, coalesce(nullif(trim(p_target_url), ''), '/'), true)
  on conflict (announcement_key) do nothing;

  for usr in
    select u.id
    from auth.users u
    where exists (
      select 1 from public.push_preferences pref
      where pref.user_id = u.id and pref.enabled
    )
    and exists (
      select 1 from public.push_subscriptions sub
      where sub.user_id = u.id
    )
  loop
    total_queued := total_queued + public.enqueue_announcements_for_user(usr.id);
  end loop;

  return total_queued;
end;
$$;
revoke all on function public.broadcast_announcement(text, text, text, text) from public, anon, authenticated;
grant execute on function public.broadcast_announcement(text, text, text, text) to service_role;

create or replace function public.trigger_enqueue_announcements_on_push_ready()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.enqueue_announcements_for_user(new.user_id);
  return new;
end;
$$;
revoke all on function public.trigger_enqueue_announcements_on_push_ready() from public, anon, authenticated;

drop trigger if exists on_push_preferences_enabled_announcements on public.push_preferences;
create trigger on_push_preferences_enabled_announcements
  after insert or update of enabled on public.push_preferences
  for each row
  when (new.enabled)
  execute function public.trigger_enqueue_announcements_on_push_ready();

drop trigger if exists on_push_subscription_added_announcements on public.push_subscriptions;
create trigger on_push_subscription_added_announcements
  after insert on public.push_subscriptions
  for each row
  execute function public.trigger_enqueue_announcements_on_push_ready();

-- Ask PostgREST to refresh its schema cache after the privilege changes above.
notify pgrst, 'reload schema';
