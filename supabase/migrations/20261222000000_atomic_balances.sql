-- ════════════════════════════════════════════════════════════════════
-- Atomic balance changes (no more lost coins between devices)
-- ════════════════════════════════════════════════════════════════════
-- Before: each device computed a child's new XP/coin totals locally and
-- upserted the whole players row, so two devices acting at once (a parent
-- approving on a phone while a child buys a reward on the kiosk) silently
-- overwrote each other.
--
-- Now every balance change is one atomic server-side step:
--   approve_claim()        pending → approved, award XP/coins/streak, once only
--   redeem_reward()        check + deduct coins, decrement stock, record redemption
--   adjust_player_coins()  parent's manual +/- adjustment
--
-- All three are SECURITY INVOKER: they run as the caller, so the existing
-- family_member_access RLS policies decide what they can touch.
--
-- players.weekly_coins is no longer used: "coins this week" is derived from
-- the week's approved claims in the app, so there is nothing to reset.
-- The column is kept so an old cached app build can't break; drop it later.
--
-- Safe to re-run.

BEGIN;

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

COMMENT ON COLUMN public.players.weekly_coins IS
  'Deprecated (2026-12-22): weekly coins are derived from approved claims. Unused; safe to drop.';

COMMIT;
