-- Minimaler Supabase-Ersatz fuer PGlite (wenn kein Docker da ist): nur die Spalten, die die pk_-Funktionen brauchen.
-- Nicht fuer die echte DB. Benutzt von pk-pglite.mjs.
create schema if not exists auth;
create schema if not exists extensions;
create schema if not exists private;
create extension if not exists pgcrypto with schema extensions;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end $$;
grant usage on schema public, extensions to anon, authenticated;
grant usage on schema auth to anon, authenticated;
grant execute on all functions in schema extensions to anon, authenticated;

create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, created_at timestamptz not null default now());
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
grant execute on function auth.uid() to anon, authenticated;

create table public.wl_profiles (id uuid primary key references auth.users on delete cascade, name text not null, avatar text not null default '🎁');
create table public.wl_profile_private (id uuid primary key references public.wl_profiles on delete cascade, birthday date);
create table public.wl_friendships (requester uuid references public.wl_profiles on delete cascade, addressee uuid references public.wl_profiles on delete cascade,
  status text not null default 'pending', created_at timestamptz not null default now(), primary key (requester, addressee));
create table public.wl_admins (user_id uuid primary key references public.wl_profiles on delete cascade);
create function private.wl_is_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.wl_admins where user_id = auth.uid());
$$;
create table public.wl_lists (id uuid primary key default gen_random_uuid(), owner uuid not null references public.wl_profiles on delete cascade,
  title text not null default 'Liste', event_date date, archived boolean not null default false, created_at timestamptz not null default now());
create table public.wl_items (id uuid primary key default gen_random_uuid(), list_id uuid not null references public.wl_lists on delete cascade,
  title text not null default 'Wunsch', created_at timestamptz not null default now());
create table public.wl_reservations (item_id uuid not null references public.wl_items on delete cascade, user_id uuid not null references public.wl_profiles on delete cascade,
  quantity smallint not null default 1, purchased boolean not null default false, created_at timestamptz not null default now(), primary key (item_id, user_id));
create table public.wl_suggestions (id uuid primary key default gen_random_uuid(), list_id uuid not null references public.wl_lists on delete cascade,
  author uuid not null references public.wl_profiles on delete cascade, created_at timestamptz not null default now());
create table public.wl_feedback (id uuid primary key default gen_random_uuid(), user_id uuid references public.wl_profiles on delete set null, created_at timestamptz not null default now());
create table public.grp_members (group_id uuid not null, user_id uuid not null references public.wl_profiles on delete cascade, status text not null default 'member',
  created_at timestamptz not null default now(), joined_at timestamptz, primary key (group_id, user_id));
create table public.grp_events (id uuid primary key default gen_random_uuid(), created_by uuid references public.wl_profiles on delete set null, created_at timestamptz not null default now());
create table public.grp_event_rsvp (event_id uuid not null references public.grp_events on delete cascade, user_id uuid not null references public.wl_profiles on delete cascade,
  answer text not null, updated_at timestamptz not null default now(), primary key (event_id, user_id));
create table public.hh_members (household_id uuid not null, user_id uuid not null references public.wl_profiles on delete cascade, primary key (household_id, user_id));
create table public.hh_log (id bigint generated always as identity primary key, user_id uuid references public.wl_profiles on delete set null,
  kind text not null default 'done', at timestamptz not null default now());
create table public.sp_meetings (id uuid primary key default gen_random_uuid(), created_by uuid references public.wl_profiles on delete cascade, started_at timestamptz not null default now());
create table public.sp_meeting_players (id uuid primary key default gen_random_uuid(), meeting_id uuid not null references public.sp_meetings on delete cascade,
  user_id uuid references public.wl_profiles on delete cascade);
create table public.sp_rounds (id uuid primary key default gen_random_uuid(), meeting_id uuid not null references public.sp_meetings on delete cascade,
  created_by uuid references public.wl_profiles on delete set null, created_at timestamptz not null default now());
create table public.sc_cards (id uuid primary key default gen_random_uuid(), owner uuid not null references public.wl_profiles on delete cascade, created_at timestamptz not null default now());
create table public.gp_accounts (id uuid primary key default gen_random_uuid(), owner uuid not null references public.wl_profiles on delete cascade,
  kind text not null default 'steam', created_at timestamptz not null default now());

-- Testkonten wie in testdaten.sql
insert into auth.users (email, created_at)
  select lower(n) || '@skeison.test', now() - interval '10 days' from unnest(array['Anna', 'Ben', 'Cara', 'Dora', 'Eric', 'Gina', 'Hugo']) n;
insert into public.wl_profiles (id, name) select id, initcap(split_part(email, '@', 1)) from auth.users;
insert into public.wl_profile_private (id) select id from public.wl_profiles;
