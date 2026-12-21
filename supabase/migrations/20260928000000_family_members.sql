-- Migration: family membership model
-- Replaces owner-only RLS (family_id = auth.uid()) with membership-based RLS
-- so a second device signed in as its own auth user can read/write a family's
-- rows. Also replaces the TOCTOU-racy client-side sync-code redemption with an
-- atomic SECURITY DEFINER RPC, and adds parent-PIN lockout persistence.
--
-- Run in: Supabase Dashboard -> SQL Editor -> New Query. Safe to re-run.
--
-- WARNING: between the policy DROPs and CREATEs below, RLS is briefly
-- enabled with no policies (deny-all). This is wrapped in a transaction so a
-- partial run cannot leave the app in that state.

begin;

-- ── 0. NORMALIZE sync_codes ───────────────────────────────────────
-- Some projects ended up with a sync_codes table from an earlier, broken
-- iteration of this feature that doesn't match the shape the app and the
-- rest of this migration expect (in particular, missing family_id). Codes
-- are short-lived (24h) and single-use, so there is nothing worth preserving
-- -- drop and recreate with the correct shape rather than trying to detect
-- and patch whatever variant exists.
drop table if exists public.sync_codes cascade;

create table public.sync_codes (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null,
  code        char(6) not null,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  used        boolean not null default false
);

create index sync_codes_code_idx on public.sync_codes (code);
create index sync_codes_family_id_idx on public.sync_codes (family_id);

alter table public.sync_codes enable row level security;

-- ── 1. MEMBERSHIP TABLE ──────────────────────────────────────────
-- PK is (family_id, user_id): it is the natural key, makes duplicate
-- memberships impossible without a second unique index, and turns the hot
-- policy lookup into an index-only probe on the PK. A surrogate uuid id would
-- need a separate unique constraint anyway and buys nothing -- nothing ever
-- references a membership row.
create table if not exists public.family_members (
  family_id  uuid not null references auth.users(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  role       text not null default 'member' check (role in ('owner', 'member')),
  created_at timestamptz not null default now(),
  primary key (family_id, user_id)
);

-- Reverse lookup: "which families does this user belong to".
create index if not exists family_members_user_id_idx
  on public.family_members (user_id);

alter table public.family_members enable row level security;

-- ── 2. MEMBERSHIP HELPER (breaks the RLS recursion trap) ─────────
-- SECURITY DEFINER: runs as the function owner (postgres), who owns
-- family_members and therefore bypasses its RLS. Without this, a policy on
-- players that subqueries family_members, plus any policy on family_members
-- that subqueries family_members, produces "infinite recursion detected in
-- policy for relation family_members" (42P17).
--
-- STABLE (not VOLATILE): lets the planner hoist it to a once-per-statement
-- InitPlan instead of re-running it per row. Not IMMUTABLE -- it reads
-- auth.uid(), i.e. the request's JWT claims GUC.
--
-- search_path = '' with every object fully schema-qualified: an empty
-- search_path is the only setting a caller cannot poison, which matters
-- because this function runs with the owner's privileges.
--
-- The `p_family_id = auth.uid()` shortcut means the family owner is always a
-- member of their own family even with no row present. This preserves the old
-- semantics exactly, makes the backfill belt-and-braces rather than
-- load-bearing, and means brand-new sign-ups work with zero bootstrap.
create or replace function public.is_family_member(p_family_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_family_id is not null
     and auth.uid() is not null
     and (
       p_family_id = auth.uid()
       or exists (
         select 1
           from public.family_members fm
          where fm.family_id = p_family_id
            and fm.user_id  = auth.uid()
       )
     );
$$;

revoke all on function public.is_family_member(uuid) from public;
grant execute on function public.is_family_member(uuid) to authenticated;
-- service_role bypasses RLS entirely; anon is deliberately not granted.

-- ── 3. POLICIES ON family_members ITSELF ─────────────────────────
-- These deliberately never subquery family_members -> no recursion, and no
-- need to route them through the helper.
drop policy if exists "family_members_select" on public.family_members;
create policy "family_members_select" on public.family_members
  for select to authenticated
  using (user_id = auth.uid() or family_id = auth.uid());

-- Self-bootstrap only: a user may assert membership in their OWN family.
-- Joining someone else's family is only possible through consume_sync_code.
drop policy if exists "family_members_insert_self" on public.family_members;
create policy "family_members_insert_self" on public.family_members
  for insert to authenticated
  with check (user_id = auth.uid() and family_id = auth.uid());

-- A member may leave; the family owner may evict a member.
drop policy if exists "family_members_delete" on public.family_members;
create policy "family_members_delete" on public.family_members
  for delete to authenticated
  using (user_id = auth.uid() or family_id = auth.uid());

-- No UPDATE policy: role changes are not a client operation.

-- ── 4. BACKFILL ──────────────────────────────────────────────────
-- Seed from auth.users, not from the six data tables. Every family_id is an
-- FK to auth.users(id), so auth.users is a strict superset of every distinct
-- family_id in every table -- this automatically covers users who have rows in
-- some tables but not others, and users with no data rows at all (signed up,
-- never saved). Runs as the SQL-editor superuser, which can read auth.users.
insert into public.family_members (family_id, user_id, role)
select u.id, u.id, 'owner'
  from auth.users u
on conflict (family_id, user_id) do nothing;

-- ── 5. MEMBERSHIP-BASED RLS ON THE SIX DATA TABLES ───────────────
-- USING governs which rows are visible to SELECT/UPDATE/DELETE;
-- WITH CHECK governs the post-image of INSERT/UPDATE. Both must be the
-- membership test so a member cannot move a row into (or out of) a family
-- they do not belong to. `to authenticated` is a tightening: the old policies
-- had no role clause and so also applied to anon.
drop policy if exists "family_isolation" on public.players;
create policy "family_member_access" on public.players
  for all to authenticated
  using (public.is_family_member(family_id))
  with check (public.is_family_member(family_id));

drop policy if exists "family_isolation" on public.quests;
create policy "family_member_access" on public.quests
  for all to authenticated
  using (public.is_family_member(family_id))
  with check (public.is_family_member(family_id));

drop policy if exists "family_isolation" on public.quest_claims;
create policy "family_member_access" on public.quest_claims
  for all to authenticated
  using (public.is_family_member(family_id))
  with check (public.is_family_member(family_id));

drop policy if exists "family_isolation" on public.rewards;
create policy "family_member_access" on public.rewards
  for all to authenticated
  using (public.is_family_member(family_id))
  with check (public.is_family_member(family_id));

drop policy if exists "family_isolation" on public.reward_redemptions;
create policy "family_member_access" on public.reward_redemptions
  for all to authenticated
  using (public.is_family_member(family_id))
  with check (public.is_family_member(family_id));

drop policy if exists "family_isolation" on public.parent_config;
create policy "family_member_access" on public.parent_config
  for all to authenticated
  using (public.is_family_member(family_id))
  with check (public.is_family_member(family_id));

-- ── 6. ATOMIC SYNC-CODE REDEMPTION ───────────────────────────────
-- Rejects: unauthenticated callers, malformed codes, nonexistent codes,
-- expired codes, and codes already consumed by someone else. The caller can
-- never choose the family_id -- it comes from the row. Returns the family_id,
-- or null for every failure mode (matches the client's string | null).
create or replace function public.consume_sync_code(p_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid       uuid := auth.uid();
  v_code      text := upper(btrim(coalesce(p_code, '')));
  v_family_id uuid;
begin
  if v_uid is null then
    return null;                       -- not signed in
  end if;
  if v_code !~ '^[A-Z0-9]{6}$' then
    return null;                       -- malformed; never touches the table
  end if;

  -- Single atomic claim. The `used = false` predicate is in the OUTER where
  -- clause on purpose: under READ COMMITTED a concurrent redeemer blocks on
  -- the row lock, then re-evaluates this predicate against the updated tuple
  -- (EvalPlanQual), sees used = true, and updates zero rows. That is what
  -- kills the TOCTOU race -- no explicit SELECT ... FOR UPDATE is required.
  -- The id subquery pins it to one row, since `code` is not unique.
  update public.sync_codes sc
     set used = true
   where sc.id = (
           select s.id
             from public.sync_codes s
            where s.code = v_code
              and s.used = false
              and s.expires_at > now()
            order by s.created_at desc
            limit 1
         )
     and sc.used = false
     and sc.expires_at > now()
  returning sc.family_id into v_family_id;

  if v_family_id is null then
    -- Idempotency: a retry / double-tap after a successful first call lands
    -- here. Only resolve the code if the caller is ALREADY a member of the
    -- family it points at, so this leaks nothing about other families' codes.
    select sc.family_id
      into v_family_id
      from public.sync_codes sc
     where sc.code = v_code
       and (
         sc.family_id = v_uid
         or exists (
           select 1 from public.family_members fm
            where fm.family_id = sc.family_id and fm.user_id = v_uid
         )
       )
     order by sc.created_at desc
     limit 1;
    return v_family_id;                -- null => invalid / expired / taken
  end if;

  insert into public.family_members (family_id, user_id, role)
  values (v_family_id, v_uid, 'member')
  on conflict (family_id, user_id) do nothing;

  return v_family_id;
end;
$$;

revoke all on function public.consume_sync_code(text) from public;
grant execute on function public.consume_sync_code(text) to authenticated;

-- ── 7. TIGHTEN sync_codes ────────────────────────────────────────
-- Direct client SELECT is revoked entirely: the RPC does the lookup as
-- definer, and nothing in the UI reads a code back (generateSyncCode returns
-- the string it generated locally). This also closes the enumeration hole --
-- `using (true)` let any authenticated user dump every outstanding code.
drop policy if exists "sync_codes_select" on public.sync_codes;
-- Same for UPDATE: only the RPC flips `used`.
drop policy if exists "sync_codes_update" on public.sync_codes;

-- INSERT must widen from `family_id = auth.uid()` to membership: SystemTab
-- lets a device that JOINED a family generate further codes for it
-- (src/components/.../SystemTab.tsx uses the stored override id).
-- The insert is fire-and-forget (no .select()), so no SELECT policy is needed
-- for it to succeed.
drop policy if exists "sync_codes_insert" on public.sync_codes;
create policy "sync_codes_insert" on public.sync_codes
  for insert to authenticated
  with check (public.is_family_member(family_id));

-- ── 8. REALTIME ──────────────────────────────────────────────────
-- REPLICA IDENTITY FULL is required for DELETE events: with the default
-- (PRIMARY KEY) identity the old tuple carries only the PK, so both the
-- client's `family_id=eq.<id>` filter and Realtime's per-subscriber RLS check
-- fail and the delete is never delivered. Pre-existing gap, fixed here.
alter table public.players            replica identity full;
alter table public.quests             replica identity full;
alter table public.quest_claims       replica identity full;
alter table public.rewards            replica identity full;
alter table public.reward_redemptions replica identity full;
alter table public.parent_config      replica identity full;

-- Idempotent publication membership (no-op if already added via dashboard).
do $$
declare t text;
begin
  foreach t in array array[
    'players','quests','quest_claims','rewards','reward_redemptions','parent_config'
  ] loop
    if not exists (
      select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ── 9. PARENT PIN LOCKOUT ─────────────────────────────────────────
-- Persists PlayerPinOverlay-style lockout for the parent PIN across reloads
-- and devices (see src/services/authService.ts recordPinAttempt).
alter table public.parent_config
  add column if not exists locked_until timestamptz;

commit;
