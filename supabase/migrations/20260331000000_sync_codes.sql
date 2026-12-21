-- Migration: sync_codes table
-- Supports multi-device family join via short-lived 6-character codes.
-- Each code maps to a family_id (auth.uid of the originating device) and
-- expires after 24 hours.

create table if not exists public.sync_codes (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null,
  code        char(6) not null,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  used        boolean not null default false
);

create index if not exists sync_codes_code_idx on public.sync_codes (code);
create index if not exists sync_codes_family_id_idx on public.sync_codes (family_id);

-- Enable RLS
alter table public.sync_codes enable row level security;

-- INSERT: only the family owner may generate codes for their own family.
create policy "sync_codes_insert" on public.sync_codes
  for insert
  to authenticated
  with check (family_id = auth.uid());

-- SELECT: any authenticated user may look up a code by value
-- (used during the join flow; client filters by code column).
create policy "sync_codes_select" on public.sync_codes
  for select
  to authenticated
  using (true);

-- UPDATE: any authenticated user may mark a code as used
-- (the consuming device sets used = true after a successful lookup).
create policy "sync_codes_update" on public.sync_codes
  for update
  to authenticated
  using (true)
  with check (true);
