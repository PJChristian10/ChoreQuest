/**
 * syncService.ts
 *
 * All Supabase I/O lives here. The rest of the app never imports from
 * @supabase/supabase-js directly.
 *
 * Three public concerns:
 *  1. loadFromSupabase — initial load on mount
 *  2. syncAction       — targeted write after each dispatched action
 *  3. pushMigration    — one-time bulk upsert when migrating from localStorage
 *  4. subscribeToFamily — realtime channel for cross-device sync
 */

import type { RealtimeChannel } from "@supabase/supabase-js";
import { getSupabaseClient } from "../lib/supabaseClient.js";
import type { GameState, GameAction } from "./types.js";
import {
  rowToPlayer, playerToRow,
  rowToQuest, questToRow,
  rowToClaim, claimToRow,
  rowToReward, rewardToRow,
  rowToRedemption, redemptionToRow,
  rowToParentConfig, parentConfigToRow,
  type PlayerRow,
  type QuestRow,
  type QuestClaimRow,
  type RewardRow,
  type RewardRedemptionRow,
  type ParentConfigRow,
} from "./mappers.js";

// ---------------------------------------------------------------------------
// loadFromSupabase
// ---------------------------------------------------------------------------

/**
 * Result of a load attempt. `state` is null both when the family genuinely
 * has no data yet (first run) and when the fetch failed — `hadError`
 * distinguishes the two so callers can react differently (e.g. a caller
 * using a locally-overridden family_id can clear that override when a real
 * fetch error suggests access was revoked, but must NOT clear it just
 * because a brand-new family is legitimately empty).
 */
export interface LoadFromSupabaseResult {
  readonly state: GameState | null;
  readonly hadError: boolean;
}

/**
 * Fetches all family data from Supabase in parallel and assembles a GameState.
 * `state` is null if the family has no data yet (first run) or if Supabase is
 * unreachable — callers treat a null `state` as "stay on localStorage".
 */
export async function loadFromSupabase(familyId: string): Promise<LoadFromSupabaseResult> {
  const client = getSupabaseClient();
  if (!client) return { state: null, hadError: false };

  try {
    const [
      { data: playerRows, error: e1 },
      { data: questRows,  error: e2 },
      { data: claimRows,  error: e3 },
      { data: rewardRows, error: e4 },
      { data: redemptionRows, error: e5 },
      { data: configRow,  error: e6 },
    ] = await Promise.all([
      client.from("players").select("*").eq("family_id", familyId),
      client.from("quests").select("*").eq("family_id", familyId),
      client.from("quest_claims").select("*").eq("family_id", familyId),
      client.from("rewards").select("*").eq("family_id", familyId),
      client.from("reward_redemptions").select("*").eq("family_id", familyId),
      client.from("parent_config").select("*").eq("family_id", familyId).maybeSingle(),
    ]);

    if (e1 || e2 || e3 || e4 || e5 || e6) {
      console.error("[ChoreQuest:loadFromSupabase] Query error(s):", {
        players: e1, quests: e2, claims: e3,
        rewards: e4, redemptions: e5, parentConfig: e6,
      });
      return { state: null, hadError: true };
    }

    // If there are no rows at all, treat as first-run (no migration needed)
    const isEmpty =
      (playerRows ?? []).length === 0 &&
      (questRows ?? []).length === 0 &&
      configRow === null;
    if (isEmpty) return { state: null, hadError: false };

    return {
      state: {
        players:      (playerRows as PlayerRow[] ?? []).map(rowToPlayer),
        quests:       (questRows as QuestRow[] ?? []).map(rowToQuest),
        claims:       (claimRows as QuestClaimRow[] ?? []).map(rowToClaim),
        rewards:      (rewardRows as RewardRow[] ?? []).map(rowToReward),
        redemptions:  (redemptionRows as RewardRedemptionRow[] ?? []).map(rowToRedemption),
        parentConfig: configRow ? rowToParentConfig(configRow as ParentConfigRow) : null,
        parentSession: null,
      },
      hadError: false,
    };
  } catch (err) {
    console.error("[ChoreQuest:loadFromSupabase] Unexpected exception:", err);
    return { state: null, hadError: true };
  }
}

// ---------------------------------------------------------------------------
// syncAction
// ---------------------------------------------------------------------------

/**
 * Supabase write results (insert/upsert/delete) never throw for RLS or
 * permission failures — they resolve with `{ error }`. Logging is the only
 * way those failures become visible; without this, a denied write looks
 * identical to a successful one.
 */
function logIfError(actionType: GameAction["type"], op: string, result: { error: { message: string } | null }): void {
  if (result.error) {
    console.error(`[ChoreQuest:syncAction] "${actionType}" ${op} failed:`, result.error.message);
  }
}

/**
 * Writes only the rows touched by `action` to Supabase.
 * `nextState` is the state AFTER the action has been applied by the reducer —
 * it is the source of truth for what to persist.
 *
 * A thrown/rejected write (network failure, client misconfiguration) is
 * caught below and logged; a *resolved* write with `{ error }` (RLS denial,
 * constraint violation) is logged by `logIfError` at each call site.
 * Either way, sync failure is non-fatal — localStorage is the offline
 * fallback and the next successful sync reconciles state.
 */
export async function syncAction(
  action: GameAction,
  nextState: GameState,
  familyId: string
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;

  try {
    switch (action.type) {
      // ── Player mutations ──────────────────────────────────────────────────
      case "ADD_PLAYER": {
        logIfError(action.type, "players insert", await client.from("players").insert(playerToRow(action.player, familyId)));
        break;
      }
      case "UPDATE_PLAYER": {
        // Profile fields only. Balances (XP, coins, streak) are never written
        // from a device's local copy -- that would overwrite changes another
        // device made in the meantime. They change only through the atomic
        // RPCs below.
        const p = nextState.players.find((x) => x.id === action.player.id);
        if (p) {
          logIfError(action.type, "players update", await client
            .from("players")
            .update({ name: p.name, avatar: p.avatar ?? null, player_pin: p.playerPin ?? null })
            .eq("id", p.id));
        }
        break;
      }
      case "SET_PLAYER_AVATAR": {
        const p = nextState.players.find((x) => x.id === action.playerId);
        if (p && p.avatar === action.avatar) {
          logIfError(action.type, "players update", await client
            .from("players")
            .update({ avatar: action.avatar })
            .eq("id", p.id));
        }
        break;
      }
      case "ADJUST_COINS": {
        logIfError(action.type, "adjust_player_coins rpc", await client.rpc("adjust_player_coins", {
          p_player_id: action.playerId,
          p_delta: action.delta,
        }));
        break;
      }
      case "DELETE_PLAYER": {
        logIfError(action.type, "players delete", await client.from("players").delete().eq("id", action.playerId));
        break;
      }

      // ── Quest mutations ───────────────────────────────────────────────────
      case "ADD_QUEST": {
        logIfError(action.type, "quests insert", await client.from("quests").insert(questToRow(action.quest, familyId)));
        break;
      }
      case "UPDATE_QUEST": {
        logIfError(action.type, "quests upsert", await client.from("quests").upsert(questToRow(action.quest, familyId)));
        break;
      }
      case "DELETE_QUEST": {
        logIfError(action.type, "quests delete", await client.from("quests").delete().eq("id", action.questId));
        break;
      }

      // ── Quest claim flow ──────────────────────────────────────────────────
      case "CLAIM_QUEST": {
        // New claim is appended to the end of claims array
        const newClaim = nextState.claims[nextState.claims.length - 1];
        if (newClaim) {
          logIfError(action.type, "quest_claims insert", await client.from("quest_claims").insert(claimToRow(newClaim, familyId)));
        }
        // Quest isActive may have changed (one-time quests deactivate on claim)
        const quest = nextState.quests.find((q) => q.id === action.questId);
        if (quest) logIfError(action.type, "quests upsert", await client.from("quests").upsert(questToRow(quest, familyId)));
        break;
      }
      case "APPROVE_QUEST": {
        // One atomic server-side step: marks the claim approved (only if still
        // pending, so it can't pay out twice), adds XP/coins/streak to the
        // player as increments, and deactivates one-time quests.
        const claim = nextState.claims.find((c) => c.id === action.claimId);
        if (!claim || claim.status !== "approved") break;
        logIfError(action.type, "approve_claim rpc", await client.rpc("approve_claim", {
          p_claim_id: claim.id,
          p_resolved_at: (claim.resolvedAt ?? action.now).toISOString(),
        }));
        break;
      }
      case "DENY_QUEST": {
        const claim = nextState.claims.find((c) => c.id === action.claimId);
        if (claim) logIfError(action.type, "quest_claims upsert", await client.from("quest_claims").upsert(claimToRow(claim, familyId)));
        break;
      }

      // ── Reward mutations ──────────────────────────────────────────────────
      case "ADD_QUESTS_BATCH": {
        if (action.payload.quests.length > 0) {
          logIfError(action.type, "quests insert", await client.from("quests").insert(
            action.payload.quests.map((q) => questToRow(q, familyId))
          ));
        }
        break;
      }
      case "ADD_REWARDS_BATCH": {
        if (action.payload.rewards.length > 0) {
          logIfError(action.type, "rewards insert", await client.from("rewards").insert(
            action.payload.rewards.map((r) => rewardToRow(r, familyId))
          ));
        }
        break;
      }

      case "ADD_REWARD": {
        logIfError(action.type, "rewards insert", await client.from("rewards").insert(rewardToRow(action.reward, familyId)));
        break;
      }
      case "DELETE_REWARD": {
        logIfError(action.type, "rewards delete", await client.from("rewards").delete().eq("id", action.rewardId));
        break;
      }

      // ── Reward redemption flow ────────────────────────────────────────────
      case "REDEEM_REWARD": {
        // One atomic server-side step: checks the child can still afford it
        // and it's in stock, deducts coins, decrements stock and records the
        // redemption. If another device spent the coins first it changes
        // nothing, and the realtime reload corrects this device.
        const newRedemption = nextState.redemptions[nextState.redemptions.length - 1];
        if (!newRedemption || newRedemption.rewardId !== action.rewardId) break;
        logIfError(action.type, "redeem_reward rpc", await client.rpc("redeem_reward", {
          p_redemption_id: newRedemption.id,
          p_reward_id: newRedemption.rewardId,
          p_player_id: newRedemption.playerId,
          p_redeemed_at: newRedemption.redeemedAt.toISOString(),
        }));
        break;
      }
      case "FULFILL_REDEMPTION": {
        const redemption = nextState.redemptions.find((r) => r.id === action.redemptionId);
        if (redemption) {
          logIfError(action.type, "reward_redemptions upsert", await client.from("reward_redemptions").upsert(
            redemptionToRow(redemption, familyId)
          ));
        }
        break;
      }

      // ── Parent config ─────────────────────────────────────────────────────
      case "SET_PARENT_CONFIG": {
        logIfError(action.type, "parent_config upsert", await client.from("parent_config").upsert(
          parentConfigToRow(action.config, familyId)
        ));
        break;
      }
      case "RECORD_PIN_ATTEMPT": {
        const config = nextState.parentConfig;
        if (config) logIfError(action.type, "parent_config upsert", await client.from("parent_config").upsert(
          parentConfigToRow(config, familyId)
        ));
        break;
      }

      // ── Ephemeral — no Supabase write needed ──────────────────────────────
      case "SET_PARENT_SESSION":
      case "TOUCH_SESSION":
      case "END_SESSION":
      case "LOAD_STATE":
        break;
    }
  } catch (err) {
    // Thrown/rejected write (network failure, client misconfiguration) —
    // resolved writes with `{ error }` are handled by logIfError above.
    console.error(`[ChoreQuest:syncAction] Failed to sync action "${action.type}":`, err);
  }
}

// ---------------------------------------------------------------------------
// pushMigration
// ---------------------------------------------------------------------------

/**
 * One-time bulk upsert: pushes the entire current GameState into Supabase.
 * Called when the app connects for the first time with existing localStorage data.
 */
export async function pushMigration(
  state: GameState,
  familyId: string
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;

  const ops: PromiseLike<unknown>[] = [];

  if (state.players.length > 0) {
    ops.push(
      client.from("players").upsert(state.players.map((p) => playerToRow(p, familyId)))
    );
  }
  if (state.quests.length > 0) {
    ops.push(
      client.from("quests").upsert(state.quests.map((q) => questToRow(q, familyId)))
    );
  }
  if (state.claims.length > 0) {
    ops.push(
      client.from("quest_claims").upsert(state.claims.map((c) => claimToRow(c, familyId)))
    );
  }
  if (state.rewards.length > 0) {
    ops.push(
      client.from("rewards").upsert(state.rewards.map((r) => rewardToRow(r, familyId)))
    );
  }
  if (state.redemptions.length > 0) {
    ops.push(
      client.from("reward_redemptions").upsert(
        state.redemptions.map((r) => redemptionToRow(r, familyId))
      )
    );
  }
  if (state.parentConfig !== null) {
    ops.push(
      client
        .from("parent_config")
        .upsert(parentConfigToRow(state.parentConfig, familyId))
    );
  }

  try {
    await Promise.all(ops);
  } catch (err) {
    console.error("[ChoreQuest:pushMigration] Migration failed:", err);
    throw err; // re-throw so GameContext's outer try/catch can log it too
  }
}

// ---------------------------------------------------------------------------
// subscribeToFamily
// ---------------------------------------------------------------------------

/**
 * Opens a Supabase Realtime channel that fires `onChange` whenever any row
 * in the family's tables is inserted, updated, or deleted.
 *
 * The caller is responsible for calling `supabase.removeChannel(channel)` on
 * unmount.
 */
export function subscribeToFamily(
  familyId: string,
  onChange: () => void
): RealtimeChannel {
  const client = getSupabaseClient()!;
  const filter = (table: string) =>
    ({ event: "*", schema: "public", table, filter: `family_id=eq.${familyId}` } as const);

  return client
    .channel(`chorequest-family-${familyId}`)
    .on("postgres_changes", filter("players"), onChange)
    .on("postgres_changes", filter("quests"), onChange)
    .on("postgres_changes", filter("quest_claims"), onChange)
    .on("postgres_changes", filter("rewards"), onChange)
    .on("postgres_changes", filter("reward_redemptions"), onChange)
    .on("postgres_changes", filter("parent_config"), onChange)
    .subscribe((_, err) => {
      if (err) {
        console.error("[ChoreQuest:subscribeToFamily] Subscription error:", err);
      }
    });
}
