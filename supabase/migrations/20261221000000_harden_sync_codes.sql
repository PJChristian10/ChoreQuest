-- ════════════════════════════════════════════════════════════════════
-- Harden sync codes + clean up leftovers found on the live project
-- ════════════════════════════════════════════════════════════════════
-- 1. Drop create_sync_code(text,text) / redeem_sync_code(text): an old design
--    that stored and handed out session tokens. Not used by the app; callable
--    by anyone (granted to PUBLIC).
-- 2. Drop the old per-table "auth_all" policies (superseded by
--    family_member_access).
-- 3. Codes are now issued server-side by issue_sync_code(): 8 characters from
--    a cryptographic RNG, valid for 15 minutes, one live code per family.
--    Clients can no longer insert rows (or pick their own expiry).
-- 4. consume_sync_code() allows at most 5 failed attempts per user per
--    10 minutes.
-- 5. Pin set_updated_at's search_path; take table/function access away from
--    the signed-out `anon` role (RLS already returned nothing to it).
--
-- Safe to re-run. Outstanding codes are discarded (they'd be the wrong length).

BEGIN;

-- ── 1. Leftover functions ─────────────────────────────────────────
DROP FUNCTION IF EXISTS public.create_sync_code(text, text);
DROP FUNCTION IF EXISTS public.redeem_sync_code(text);

-- ── 2. Superseded policies ────────────────────────────────────────
DROP POLICY IF EXISTS "auth_all" ON public.players;
DROP POLICY IF EXISTS "auth_all" ON public.quests;
DROP POLICY IF EXISTS "auth_all" ON public.quest_claims;
DROP POLICY IF EXISTS "auth_all" ON public.rewards;
DROP POLICY IF EXISTS "auth_all" ON public.reward_redemptions;
DROP POLICY IF EXISTS "auth_all" ON public.parent_config;

-- ── 3. sync_codes: 8-char unique codes, server-issued only ────────
DELETE FROM public.sync_codes;
ALTER TABLE public.sync_codes ALTER COLUMN code TYPE TEXT;
ALTER TABLE public.sync_codes DROP CONSTRAINT IF EXISTS sync_codes_code_format;
ALTER TABLE public.sync_codes
  ADD CONSTRAINT sync_codes_code_format CHECK (code ~ '^[A-Z2-9]{8}$');
DROP INDEX IF EXISTS public.idx_sync_codes_code;
CREATE UNIQUE INDEX IF NOT EXISTS sync_codes_code_key ON public.sync_codes(code);

DROP POLICY IF EXISTS "sync_codes_insert" ON public.sync_codes;
REVOKE ALL ON public.sync_codes FROM anon, authenticated;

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

-- ── 4. Failed-attempt limit ───────────────────────────────────────
-- Only consume_sync_code() (SECURITY DEFINER) touches this table: RLS on,
-- no policies, no grants.
CREATE TABLE IF NOT EXISTS public.sync_code_attempts (
  user_id      UUID        NOT NULL,
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_sync_code_attempts_user
  ON public.sync_code_attempts(user_id, attempted_at);
ALTER TABLE public.sync_code_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sync_code_attempts FROM anon, authenticated;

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

-- ── 5. Advisor fixes ──────────────────────────────────────────────
ALTER FUNCTION public.set_updated_at() SET search_path = '';

REVOKE ALL ON FUNCTION public.is_family_member(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_family_member(UUID) TO authenticated;

-- Signed-out visitors get nothing (RLS already returned no rows; this also
-- hides the tables from the public GraphQL schema).
REVOKE ALL ON public.players, public.quests, public.quest_claims,
              public.rewards, public.reward_redemptions, public.parent_config,
              public.family_members
  FROM anon;

-- Tables/functions created later in public shouldn't be granted to anon either.
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES    FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon;

COMMIT;
