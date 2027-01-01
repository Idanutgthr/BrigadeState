-- SecondChat Schema for Supabase (100% Free Tier Friendly)
-- Jalankan SQL ini satu kali di Supabase Dashboard -> SQL Editor -> New Query -> Run

create table if not exists public.sc_users (
  username text primary key,
  display_name text not null,
  bio text not null default 'Brigade State',
  avatar_color text not null default '#00a884',
  initials text not null default '?',
  avatar_media_id text,
  pin_hash text not null,
  created_at bigint not null
);

create table if not exists public.sc_media (
  id text primary key,
  mime_type text not null,
  encrypted_file_name text not null,
  media_type text not null,
  size integer not null,
  encrypted_size integer not null,
  created_at bigint not null,
  owner text not null,
  recipient text not null,
  is_shared boolean not null default false,
  storage_path text not null
);

create table if not exists public.sc_messages (
  id text primary key,
  sender text not null,
  recipient text not null,
  cipher_text text not null,
  timestamp bigint not null,
  read boolean not null default false,
  edited boolean not null default false,
  deleted_for jsonb not null default '[]'::jsonb,
  deleted_for_everyone boolean not null default false,
  reply_to_id text,
  reply_to_from text,
  encrypted_reply_text text,
  reply_to_media_type text,
  media_id text,
  media_type text,
  media_mime text,
  encrypted_media_name text,
  media_size integer
);

create index if not exists idx_sc_messages_timestamp
  on public.sc_messages (timestamp desc);

create index if not exists idx_sc_messages_pair
  on public.sc_messages (sender, recipient);

create table if not exists public.sc_statuses (
  id text primary key,
  username text not null,
  cipher_text text not null,
  bg_color text not null default '#005c4b',
  media_id text,
  media_type text,
  media_mime text,
  created_at bigint not null,
  expires_at bigint not null,
  viewed_by jsonb not null default '[]'::jsonb
);

create index if not exists idx_sc_statuses_expires
  on public.sc_statuses (expires_at);

create table if not exists public.sc_push_subscriptions (
  id text primary key,
  username text not null,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at bigint not null
);

create index if not exists idx_sc_push_username
  on public.sc_push_subscriptions (username);

create table if not exists public.sc_calls (
  id text primary key,
  caller text not null,
  callee text not null,
  mode text not null default 'audio',
  status text not null default 'ringing',
  offer jsonb,
  answer jsonb,
  caller_candidates jsonb not null default '[]'::jsonb,
  callee_candidates jsonb not null default '[]'::jsonb,
  created_at bigint not null,
  updated_at bigint not null
);

create index if not exists idx_sc_calls_callee_status
  on public.sc_calls (callee, status);

create table if not exists public.sc_face_auth (
  id text primary key,
  encrypted_descriptor text not null,
  created_at bigint not null,
  updated_at bigint not null
);

-- Private Storage bucket for AES-256-GCM encrypted media (.enc)
insert into storage.buckets (id, name, public)
values ('secondchat-media', 'secondchat-media', false)
on conflict (id) do nothing;

-- Enable Row Level Security (RLS) so public anon keys CANNOT read/write directly.
-- Brigade State server accesses these tables strictly via SUPABASE_SERVICE_ROLE_KEY.
alter table public.sc_users enable row level security;
alter table public.sc_media enable row level security;
alter table public.sc_messages enable row level security;
alter table public.sc_statuses enable row level security;
alter table public.sc_push_subscriptions enable row level security;
alter table public.sc_calls enable row level security;
alter table public.sc_face_auth enable row level security;

-- Ensure service_role has full access to all tables
grant all on table public.sc_users to service_role;
grant all on table public.sc_media to service_role;
grant all on table public.sc_messages to service_role;
grant all on table public.sc_statuses to service_role;
grant all on table public.sc_push_subscriptions to service_role;
grant all on table public.sc_calls to service_role;
grant all on table public.sc_face_auth to service_role;
