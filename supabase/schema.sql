-- ================================================================
-- ChoreQuest — Supabase Schema
-- Run this in: Supabase Dashboard → SQL Editor → New Query
--
-- This is the canonical fresh-install script. It folds in the
-- family_members migration (20260928000000_family_members.sql) and the
-- sync-code hardening (20261221000000_harden_sync_codes.sql) and atomic
-- balances (20261222000000_atomic_balances.sql) so a new
-- project doesn't need to run schema.sql followed by every migration by
-- hand. An EXISTING project should instead run the migrations under
-- supabase/migrations/ in order — re-running this file against a database
-- that already has data is safe (every statement is idempotent) but the
-- backfill step in the migration (seeding family_members from existing
-- auth.users) has no equivalent here since a fresh install has no users yet.
-- ================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;  -- gen_random_bytes for sync codes

-- Signed-out visitors (the `anon` role) get no access to anything created here.
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES    FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon;

-- ── PLAYERS ──────────────────────────────────────────────────────
CREATE TABLE players (
  id                UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  family_id         UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name              TEXT        NOT NULL,
  avatar            TEXT,
  xp                INTEGER     NOT NULL DEFAULT 0,
  lifetime_xp       INTEGER     NOT NULL DEFAULT 0,
  coins             INTEGER     NOT NULL DEFAULT 0,
  lifetime_coins    INTEGER     NOT NULL DEFAULT 0,
  weekly_coins      INTEGER     NOT NULL DEFAULT 0,      -- deprecated: weekly coins are derived from claims
  level             INTEGER     NOT NULL DEFAULT 1,
  streak            INTEGER     NOT NULL DEFAULT 0,
  longest_streak    INTEGER     NOT NULL DEFAULT 0,
  last_activity_date TEXT,                          -- "YYYY-MM-DD"
  player_pin        TEXT,                           -- bcrypt hash, nullable
  badges            JSONB       NOT NULL DEFAULT '[]',
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── QUESTS ───────────────────────────────────────────────────────
CREATE TABLE quests (
  id          UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  family_id   UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title       TEXT        NOT NULL,
  icon        TEXT        NOT NULL DEFAULT '',
  art_key     TEXT        NOT NULL DEFAULT '',
  description TEXT        NOT NULL DEFAULT '',
  xp_reward   INTEGER     NOT NULL DEFAULT 0,
  coin_reward INTEGER     NOT NULL DEFAULT 0,
  difficulty  INTEGER     NOT NULL CHECK (difficulty IN (1, 2, 3)),
  category    TEXT        NOT NULL DEFAULT 'home',
  recurrence  TEXT        NOT NULL CHECK (recurrence IN ('daily', 'weekly', 'one-time', 'bonus')),
  is_active   BOOLEAN     NOT NULL DEFAULT TRUE,
  created_by  TEXT        NOT NULL DEFAULT 'parent',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── QUEST CLAIMS ─────────────────────────────────────────────────
CREATE TABLE quest_claims (
  id            UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  family_id     UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  quest_id      UUID        NOT NULL REFERENCES quests(id)   ON DELETE CASCADE,
  player_id     UUID        NOT NULL REFERENCES players(id)  ON DELETE CASCADE,
  status        TEXT        NOT NULL DEFAULT 'pending'
                            CHECK (status IN ('pending', 'approved', 'denied')),
  claimed_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at   TIMESTAMPTZ,
  resolved_by   TEXT,
  xp_awarded    INTEGER     NOT NULL DEFAULT 0,
  coins_awarded INTEGER     NOT NULL DEFAULT 0
);

-- ── REWARDS ──────────────────────────────────────────────────────
CREATE TABLE rewards (
  id          UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  family_id   UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title       TEXT        NOT NULL,
  icon        TEXT        NOT NULL DEFAULT '',
  description TEXT        NOT NULL DEFAULT '',
  coin_cost   INTEGER     NOT NULL DEFAULT 0,
  stock       INTEGER     NOT NULL DEFAULT -1,     -- -1 = unlimited
  is_active   BOOLEAN     NOT NULL DEFAULT TRUE,
  category    TEXT        NOT NULL DEFAULT 'activities',
  expires_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── REWARD REDEMPTIONS ───────────────────────────────────────────
CREATE TABLE reward_redemptions (
  id           UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  family_id    UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reward_id    UUID        NOT NULL REFERENCES rewards(id)   ON DELETE CASCADE,
  player_id    UUID        NOT NULL REFERENCES players(id)   ON DELETE CASCADE,
  status       TEXT        NOT NULL DEFAULT 'pending'
                           CHECK (status IN ('pending', 'fulfilled', 'cancelled')),
  redeemed_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  fulfilled_at TIMESTAMPTZ
);

-- ── PARENT CONFIG (one row per family) ───────────────────────────
CREATE TABLE parent_config (
  family_id       UUID    PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  hashed_pin      TEXT    NOT NULL,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until    TIMESTAMPTZ,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── SYNC CODES (multi-device family join) ────────────────────────
-- Each code maps to a family_id and expires after 15 minutes. Issued only by
-- issue_sync_code() and consumed only by consume_sync_code() (both below);
-- clients have no direct access to this table.
CREATE TABLE sync_codes (
  id          UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  family_id   UUID        NOT NULL,
  code        TEXT        NOT NULL CONSTRAINT sync_codes_code_format CHECK (code ~ '^[A-Z2-9]{8}$'),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at  TIMESTAMPTZ NOT NULL,
  used        BOOLEAN     NOT NULL DEFAULT FALSE
);

CREATE UNIQUE INDEX sync_codes_code_key   ON sync_codes(code);
CREATE INDEX idx_sync_codes_family_id ON sync_codes(family_id);
REVOKE ALL ON sync_codes FROM anon, authenticated;

-- ── FAMILY MEMBERS (multi-device access grants) ──────────────────
-- PK is (family_id, user_id): the natural key, makes duplicate memberships
-- impossible without a second unique index, and turns the hot policy lookup
-- into an index-only probe on the PK.
CREATE TABLE family_members (
  family_id  UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  user_id    UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role       TEXT        NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (family_id, user_id)
);

CREATE INDEX idx_family_members_user_id ON family_members(user_id);

-- ── UPDATED_AT TRIGGERS ──────────────────────────────────────────
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_players_updated_at
  BEFORE UPDATE ON players FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_quests_updated_at
  BEFORE UPDATE ON quests FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_rewards_updated_at
  BEFORE UPDATE ON rewards FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_parent_config_updated_at
  BEFORE UPDATE ON parent_config FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ── MEMBERSHIP HELPER (breaks the RLS recursion trap) ────────────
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
-- member of their own family even with no row present, so new sign-ups work
-- with zero bootstrap.
CREATE OR REPLACE FUNCTION is_family_member(p_family_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p_family_id IS NOT NULL
     AND auth.uid() IS NOT NULL
     AND (
       p_family_id = auth.uid()
       OR EXISTS (
         SELECT 1
           FROM public.family_members fm
          WHERE fm.family_id = p_family_id
            AND fm.user_id  = auth.uid()
       )
     );
$$;

REVOKE ALL ON FUNCTION is_family_member(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION is_family_member(UUID) TO authenticated;
-- service_role bypasses RLS entirely; anon is deliberately not granted.

-- ── SYNC-CODE ISSUE / REDEMPTION ─────────────────────────────────
-- Only consume_sync_code() (SECURITY DEFINER) touches this table: RLS on,
-- no policies, no grants.
-- Failed redemption attempts (rate limit).
CREATE TABLE IF NOT EXISTS public.sync_code_attempts (
  user_id      UUID        NOT NULL,
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_sync_code_attempts_user
  ON public.sync_code_attempts(user_id, attempted_at);
ALTER TABLE public.sync_code_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sync_code_attempts FROM anon, authenticated;

-- Issues a fresh code for a family the caller belongs to. Any earlier unused
-- code for that family is cancelled, so at most one is live at a time.
CREATE OR REPLACE FUNCTION public.issue_sync_code(p_family_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  -- 32 symbols, no I/O/0/1. 256 is a multiple of 32, so byte % 32 is unbiased.
  v_alphabet CONSTANT TEXT := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes    BYTEA;
  v_code     TEXT;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_family_member(p_family_id) THEN
    RAISE EXCEPTION 'not a member of this family' USING ERRCODE = '42501';
  END IF;

  -- Housekeeping: old rows, and this family's previous unused codes.
  DELETE FROM public.sync_codes
   WHERE expires_at < now() - interval '1 day'
      OR (family_id = p_family_id AND used = false);

  LOOP
    v_bytes := extensions.gen_random_bytes(8);
    v_code  := '';
    FOR i IN 0..7 LOOP
      v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % 32) + 1, 1);
    END LOOP;
    BEGIN
      INSERT INTO public.sync_codes (family_id, code, expires_at, used)
      VALUES (p_family_id, v_code, now() + interval '15 minutes', false);
      RETURN v_code;
    EXCEPTION WHEN unique_violation THEN
      -- astronomically unlikely; draw again
    END;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.issue_sync_code(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.issue_sync_code(UUID) TO authenticated;

-- Rejects: unauthenticated callers, malformed codes, unknown/expired/used
-- codes, and callers over the failed-attempt limit. The caller never chooses
-- the family_id -- it comes from the row. Returns the family_id or null.
CREATE OR REPLACE FUNCTION public.consume_sync_code(p_code TEXT)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid       UUID := auth.uid();
  v_code      TEXT := upper(btrim(coalesce(p_code, '')));
  v_family_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NULL;                       -- not signed in
  END IF;
  IF v_code !~ '^[A-Z2-9]{8}$' THEN
    RETURN NULL;                       -- malformed; can never match
  END IF;

  -- 5 failures per user per 10 minutes. Anonymous sign-ups are themselves
  -- rate-limited per IP by Supabase Auth, which bounds the total guess rate.
  IF (SELECT count(*) FROM public.sync_code_attempts a
       WHERE a.user_id = v_uid
         AND a.attempted_at > now() - interval '10 minutes') >= 5 THEN
    RETURN NULL;
  END IF;

  -- Single atomic claim. The `used = false` predicate in the OUTER where
  -- clause makes a concurrent redeemer re-check after the row lock
  -- (EvalPlanQual) and update zero rows, so two devices can't both win.
  UPDATE public.sync_codes sc
     SET used = true
   WHERE sc.code = v_code
     AND sc.used = false
     AND sc.expires_at > now()
  RETURNING sc.family_id INTO v_family_id;

  IF v_family_id IS NULL THEN
    -- Idempotency: a double-tap after a successful first call lands here.
    -- Resolve only if the caller is ALREADY in that family (leaks nothing).
    SELECT sc.family_id INTO v_family_id
      FROM public.sync_codes sc
     WHERE sc.code = v_code
       AND public.is_family_member(sc.family_id);

    IF v_family_id IS NULL THEN
      DELETE FROM public.sync_code_attempts
       WHERE attempted_at < now() - interval '1 day';
      INSERT INTO public.sync_code_attempts (user_id) VALUES (v_uid);
    END IF;
    RETURN v_family_id;                -- null => invalid / expired / taken
  END IF;

  INSERT INTO public.family_members (family_id, user_id, role)
  VALUES (v_family_id, v_uid, 'member')
  ON CONFLICT (family_id, user_id) DO NOTHING;

  RETURN v_family_id;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_sync_code(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consume_sync_code(TEXT) TO authenticated;

-- ── ATOMIC BALANCE CHANGES ───────────────────────────────────────
-- Every XP/coin change happens server-side in one step, so two devices
-- can't overwrite each other's totals. See 20261222000000_atomic_balances.sql.
-- Level from lifetime XP. Must match LEVEL_THRESHOLDS in src/services/questService.ts.
CREATE OR REPLACE FUNCTION public.level_for_xp(p_lifetime_xp INTEGER)
RETURNS INTEGER
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_lifetime_xp >= 5000 THEN 10
    WHEN p_lifetime_xp >= 3800 THEN 9
    WHEN p_lifetime_xp >= 2800 THEN 8
    WHEN p_lifetime_xp >= 2000 THEN 7
    WHEN p_lifetime_xp >= 1400 THEN 6
    WHEN p_lifetime_xp >=  900 THEN 5
    WHEN p_lifetime_xp >=  500 THEN 4
    WHEN p_lifetime_xp >=  250 THEN 3
    WHEN p_lifetime_xp >=  100 THEN 2
    ELSE 1
  END;
$$;

-- ── Approve a claim ───────────────────────────────────────────────
-- Returns false (and changes nothing) unless the claim is still pending, so
-- two parents tapping Approve at once can't pay the chore out twice.
-- Rewards come from the quest row; the streak day is the Eastern-time day the
-- child did the chore (claimed_at), matching streakService.updateStreak.
CREATE OR REPLACE FUNCTION public.approve_claim(p_claim_id UUID, p_resolved_at TIMESTAMPTZ)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_quest   public.quests%ROWTYPE;
  v_claim   public.quest_claims%ROWTYPE;
  v_player  public.players%ROWTYPE;
  v_day     TEXT;
  v_gap     INTEGER;
  v_streak  INTEGER;
BEGIN
  SELECT q.* INTO v_quest
    FROM public.quests q
    JOIN public.quest_claims c ON c.quest_id = q.id
   WHERE c.id = p_claim_id;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  UPDATE public.quest_claims c
     SET status        = 'approved',
         resolved_at   = p_resolved_at,
         xp_awarded    = v_quest.xp_reward,
         coins_awarded = v_quest.coin_reward
   WHERE c.id = p_claim_id
     AND c.status = 'pending'
  RETURNING c.* INTO v_claim;
  IF NOT FOUND THEN
    RETURN false;                      -- already approved/denied elsewhere
  END IF;

  SELECT p.* INTO v_player FROM public.players p WHERE p.id = v_claim.player_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'player % not found', v_claim.player_id;  -- rolls back the claim
  END IF;

  v_day := to_char(v_claim.claimed_at AT TIME ZONE 'America/New_York', 'YYYY-MM-DD');
  v_gap := CASE WHEN v_player.last_activity_date IS NULL THEN NULL
                ELSE v_day::date - v_player.last_activity_date::date END;
  v_streak := CASE
    WHEN v_gap IS NULL OR v_gap > 1 THEN 1   -- first ever, or missed a day
    WHEN v_gap = 1 THEN v_player.streak + 1  -- next day
    ELSE v_player.streak                     -- same day, or an older day approved late
  END;

  UPDATE public.players p
     SET xp                 = p.xp + v_quest.xp_reward,
         lifetime_xp        = p.lifetime_xp + v_quest.xp_reward,
         level              = public.level_for_xp(p.lifetime_xp + v_quest.xp_reward),
         coins              = p.coins + v_quest.coin_reward,
         lifetime_coins     = p.lifetime_coins + v_quest.coin_reward,
         streak             = v_streak,
         longest_streak     = greatest(p.longest_streak, v_streak),
         last_activity_date = CASE WHEN v_gap IS NULL OR v_gap > 0 THEN v_day
                                   ELSE p.last_activity_date END
   WHERE p.id = v_player.id;

  IF v_quest.recurrence IN ('one-time', 'bonus') THEN
    UPDATE public.quests SET is_active = false WHERE id = v_quest.id;
  END IF;

  RETURN true;
END;
$$;

-- ── Redeem a reward ───────────────────────────────────────────────
-- Returns false (and changes nothing) if the reward is inactive, sold out or
-- expired, or the child can't afford it, so two devices can't overspend.
-- Retrying with the same redemption id is a no-op that returns true.
CREATE OR REPLACE FUNCTION public.redeem_reward(
  p_redemption_id UUID,
  p_reward_id     UUID,
  p_player_id     UUID,
  p_redeemed_at   TIMESTAMPTZ
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_reward public.rewards%ROWTYPE;
BEGIN
  IF EXISTS (SELECT 1 FROM public.reward_redemptions r WHERE r.id = p_redemption_id) THEN
    RETURN true;
  END IF;

  SELECT r.* INTO v_reward FROM public.rewards r WHERE r.id = p_reward_id FOR UPDATE;
  IF NOT FOUND
     OR NOT v_reward.is_active
     OR v_reward.stock = 0
     OR (v_reward.expires_at IS NOT NULL AND v_reward.expires_at <= p_redeemed_at) THEN
    RETURN false;
  END IF;

  UPDATE public.players p
     SET coins = p.coins - v_reward.coin_cost
   WHERE p.id = p_player_id
     AND p.family_id = v_reward.family_id
     AND p.coins >= v_reward.coin_cost;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF v_reward.stock > 0 THEN
    UPDATE public.rewards SET stock = stock - 1 WHERE id = v_reward.id;
  END IF;

  INSERT INTO public.reward_redemptions (id, family_id, reward_id, player_id, status, redeemed_at)
  VALUES (p_redemption_id, v_reward.family_id, v_reward.id, p_player_id, 'pending', p_redeemed_at);

  RETURN true;
END;
$$;

-- ── Parent's manual coin adjustment ───────────────────────────────
-- Adds p_delta (may be negative); never takes a balance below zero.
CREATE OR REPLACE FUNCTION public.adjust_player_coins(p_player_id UUID, p_delta INTEGER)
RETURNS VOID
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
  UPDATE public.players SET coins = greatest(0, coins + p_delta) WHERE id = p_player_id;
$$;

REVOKE ALL ON FUNCTION public.level_for_xp(INTEGER)                          FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.approve_claim(UUID, TIMESTAMPTZ)               FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.redeem_reward(UUID, UUID, UUID, TIMESTAMPTZ)   FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.adjust_player_coins(UUID, INTEGER)             FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.level_for_xp(INTEGER)                        TO authenticated;
GRANT EXECUTE ON FUNCTION public.approve_claim(UUID, TIMESTAMPTZ)             TO authenticated;
GRANT EXECUTE ON FUNCTION public.redeem_reward(UUID, UUID, UUID, TIMESTAMPTZ) TO authenticated;
GRANT EXECUTE ON FUNCTION public.adjust_player_coins(UUID, INTEGER)           TO authenticated;

-- ── ROW-LEVEL SECURITY ───────────────────────────────────────────
ALTER TABLE players            ENABLE ROW LEVEL SECURITY;
ALTER TABLE quests             ENABLE ROW LEVEL SECURITY;
ALTER TABLE quest_claims       ENABLE ROW LEVEL SECURITY;
ALTER TABLE rewards            ENABLE ROW LEVEL SECURITY;
ALTER TABLE reward_redemptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE parent_config      ENABLE ROW LEVEL SECURITY;
ALTER TABLE sync_codes         ENABLE ROW LEVEL SECURITY;
ALTER TABLE family_members     ENABLE ROW LEVEL SECURITY;

-- Any family member (owner or joined-via-sync-code) sees/writes the family's rows.
CREATE POLICY "family_member_access" ON players
  FOR ALL TO authenticated USING (is_family_member(family_id)) WITH CHECK (is_family_member(family_id));
CREATE POLICY "family_member_access" ON quests
  FOR ALL TO authenticated USING (is_family_member(family_id)) WITH CHECK (is_family_member(family_id));
CREATE POLICY "family_member_access" ON quest_claims
  FOR ALL TO authenticated USING (is_family_member(family_id)) WITH CHECK (is_family_member(family_id));
CREATE POLICY "family_member_access" ON rewards
  FOR ALL TO authenticated USING (is_family_member(family_id)) WITH CHECK (is_family_member(family_id));
CREATE POLICY "family_member_access" ON reward_redemptions
  FOR ALL TO authenticated USING (is_family_member(family_id)) WITH CHECK (is_family_member(family_id));
CREATE POLICY "family_member_access" ON parent_config
  FOR ALL TO authenticated USING (is_family_member(family_id)) WITH CHECK (is_family_member(family_id));

-- sync_codes / sync_code_attempts: no policies on purpose. Clients reach them
-- only through issue_sync_code() and consume_sync_code() (SECURITY DEFINER),
-- so a client can never enumerate, forge or extend another family's code.

-- family_members: never subqueries itself (would recurse) -- these policies
-- are plain auth.uid() comparisons, not routed through is_family_member().
CREATE POLICY "family_members_select" ON family_members
  FOR SELECT TO authenticated USING (user_id = auth.uid() OR family_id = auth.uid());
-- Self-bootstrap only; joining another family goes through consume_sync_code().
CREATE POLICY "family_members_insert_self" ON family_members
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid() AND family_id = auth.uid());
-- A member may leave; the family owner may evict a member. No UPDATE policy:
-- role changes are not a client operation.
CREATE POLICY "family_members_delete" ON family_members
  FOR DELETE TO authenticated USING (user_id = auth.uid() OR family_id = auth.uid());

-- ── REALTIME ─────────────────────────────────────────────────────
-- REPLICA IDENTITY FULL is required for DELETE events: with the default
-- (PRIMARY KEY) identity the old tuple carries only the PK, so both a
-- client's `family_id=eq.<id>` filter and Realtime's per-subscriber RLS check
-- fail and the delete is never delivered.
ALTER TABLE players            REPLICA IDENTITY FULL;
ALTER TABLE quests             REPLICA IDENTITY FULL;
ALTER TABLE quest_claims       REPLICA IDENTITY FULL;
ALTER TABLE rewards            REPLICA IDENTITY FULL;
ALTER TABLE reward_redemptions REPLICA IDENTITY FULL;
ALTER TABLE parent_config      REPLICA IDENTITY FULL;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'players','quests','quest_claims','rewards','reward_redemptions','parent_config'
  ] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;

-- ── INDEXES ──────────────────────────────────────────────────────
CREATE INDEX idx_players_family      ON players(family_id);
CREATE INDEX idx_quests_family       ON quests(family_id);
CREATE INDEX idx_claims_family       ON quest_claims(family_id);
CREATE INDEX idx_claims_status       ON quest_claims(family_id, status);
CREATE INDEX idx_rewards_family      ON rewards(family_id);
CREATE INDEX idx_redemptions_family  ON reward_redemptions(family_id);
CREATE INDEX idx_redemptions_status  ON reward_redemptions(family_id, status);
