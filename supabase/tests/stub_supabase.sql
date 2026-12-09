-- Simule le minimum de Supabase pour tester les migrations sur un Postgres nu (sans Docker) :
-- rôles anon / authenticated, schéma auth, auth.users et auth.uid() lu dans request.jwt.claim.sub,
-- auth.jwt() lu dans request.jwt.claims (claim is_anonymous des comptes anonymes), e-mail confirmé (email_confirmed_at), sessions (auth.sessions).
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
create schema auth;
create table auth.users (
  id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb,
  is_anonymous boolean not null default false, created_at timestamptz default now(), last_sign_in_at timestamptz,
  email_confirmed_at timestamptz
);
-- Sessions (dernière activité d'un compte : rafraîchissement du jeton ; refreshed_at sans fuseau, comme Supabase).
create table auth.sessions (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz default now(), updated_at timestamptz default now(), refreshed_at timestamp
);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
grant usage on schema public, auth to anon, authenticated;
-- Comme Supabase : droits par défaut sur les objets créés dans public (RLS filtre ensuite).
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on functions to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;
-- Rôle « service » (clé secrète du serveur) et Storage minimal : buckets, objets (RLS) et storage.foldername.
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
create schema storage;
grant usage on schema storage to anon, authenticated, service_role;
create table storage.buckets (
  id text primary key, name text not null, public boolean default false,
  file_size_limit bigint, allowed_mime_types text[]
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id),
  name text not null, owner uuid default auth.uid(), created_at timestamptz default now(),
  unique (bucket_id, name)
);
alter table storage.objects enable row level security;
grant select, insert, update, delete on storage.objects to anon, authenticated;
create function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1]
$$;
-- Publication du temps réel (Supabase Realtime), vide au départ comme sur un projet neuf.
do $$ begin create publication supabase_realtime; exception when duplicate_object then null; end $$;
