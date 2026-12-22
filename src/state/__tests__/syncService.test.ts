import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  loadFromSupabase,
  syncAction,
  pushMigration,
  subscribeToFamily,
} from "../syncService.js";
import {
  makeGameState,
  makePlayer,
  makeQuest,
  makeClaim,
  makeReward,
  makeRedemption,
  makeParentConfig,
} from "../../test/fixtures.js";
import type { GameAction } from "../types.js";

// ---------------------------------------------------------------------------
// Mock the Supabase client
// ---------------------------------------------------------------------------

vi.mock("../../lib/supabaseClient.js", () => ({
  getSupabaseClient: vi.fn(),
}));

import { getSupabaseClient } from "../../lib/supabaseClient.js";

const mockGetSupabaseClient = vi.mocked(getSupabaseClient);
const FAMILY_ID = "family-uuid-123";

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Mock client for loadFromSupabase: each table's select().eq() resolves the
 *  given result; parent_config additionally chains .maybeSingle(). */
function makeLoadClient(rowsByTable: Record<string, { data: unknown; error: unknown }>) {
  const from = vi.fn((table: string) => {
    const fallback = table === "parent_config" ? { data: null, error: null } : { data: [], error: null };
    const result = rowsByTable[table] ?? fallback;
    return {
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue(
          table === "parent_config"
            ? { maybeSingle: vi.fn().mockResolvedValue(result) }
            : Promise.resolve(result)
        ),
      }),
    };
  });
  return { from };
}

/** Mock client for syncAction/pushMigration writes: insert/upsert resolve
 *  `{ error }`; delete().eq() resolves `{ error }` too. */
function makeWriteClient(error: { message: string } | null = null) {
  const update = vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ error }) });
  const from = vi.fn(() => ({
    insert: vi.fn().mockResolvedValue({ error }),
    upsert: vi.fn().mockResolvedValue({ error }),
    update,
    delete: vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ error }) }),
  }));
  const rpc = vi.fn().mockResolvedValue({ data: true, error });
  return { from, rpc, update };
}

// ---------------------------------------------------------------------------
// loadFromSupabase
// ---------------------------------------------------------------------------

describe("loadFromSupabase", () => {
  it("returns { state: null, hadError: false } when Supabase is not configured", async () => {
    mockGetSupabaseClient.mockReturnValue(null);

    expect(await loadFromSupabase(FAMILY_ID)).toEqual({ state: null, hadError: false });
  });

  it("returns { state: null, hadError: false } when the family has no rows yet", async () => {
    const client = makeLoadClient({});
    mockGetSupabaseClient.mockReturnValue(client as never);

    expect(await loadFromSupabase(FAMILY_ID)).toEqual({ state: null, hadError: false });
  });

  it("returns { state: null, hadError: true } when a query errors", async () => {
    const client = makeLoadClient({
      players: { data: null, error: { message: "RLS denied" } },
    });
    mockGetSupabaseClient.mockReturnValue(client as never);
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(await loadFromSupabase(FAMILY_ID)).toEqual({ state: null, hadError: true });
    expect(consoleSpy).toHaveBeenCalled();
  });

  it("assembles a full GameState when rows are present", async () => {
    const playerRow = {
      id: "p1", family_id: FAMILY_ID, name: "Alex", avatar: "cat",
      xp: 10, lifetime_xp: 10, coins: 5, lifetime_coins: 5, weekly_coins: 5,
      level: 1, streak: 0, longest_streak: 0, last_activity_date: null,
      player_pin: null, badges: [],
    };
    const configRow = {
      family_id: FAMILY_ID, hashed_pin: "hash", failed_attempts: 0, locked_until: null,
    };
    const client = makeLoadClient({
      players: { data: [playerRow], error: null },
      parent_config: { data: configRow, error: null },
    });
    mockGetSupabaseClient.mockReturnValue(client as never);

    const { state, hadError } = await loadFromSupabase(FAMILY_ID);

    expect(hadError).toBe(false);
    expect(state?.players).toHaveLength(1);
    expect(state?.players[0]?.name).toBe("Alex");
    expect(state?.parentConfig?.hashedPin).toBe("hash");
    expect(state?.parentSession).toBeNull();
  });

  it("returns { state: null, hadError: true } when the client throws", async () => {
    mockGetSupabaseClient.mockReturnValue({
      from: () => {
        throw new Error("network down");
      },
    } as never);
    vi.spyOn(console, "error").mockImplementation(() => {});

    expect(await loadFromSupabase(FAMILY_ID)).toEqual({ state: null, hadError: true });
  });
});

// ---------------------------------------------------------------------------
// syncAction
// ---------------------------------------------------------------------------

describe("syncAction", () => {
  it("does nothing when Supabase is not configured", async () => {
    mockGetSupabaseClient.mockReturnValue(null);
    const nextState = makeGameState();

    await expect(
      syncAction({ type: "ADD_PLAYER", player: makePlayer() }, nextState, FAMILY_ID)
    ).resolves.toBeUndefined();
  });

  it("inserts a row for ADD_PLAYER", async () => {
    const client = makeWriteClient();
    mockGetSupabaseClient.mockReturnValue(client as never);
    const player = makePlayer();

    await syncAction({ type: "ADD_PLAYER", player }, makeGameState({ players: [player] }), FAMILY_ID);

    expect(client.from).toHaveBeenCalledWith("players");
  });

  it("logs (does not throw) when a write resolves with an error", async () => {
    const client = makeWriteClient({ message: "RLS denied" });
    mockGetSupabaseClient.mockReturnValue(client as never);
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const player = makePlayer();

    await syncAction({ type: "ADD_PLAYER", player }, makeGameState({ players: [player] }), FAMILY_ID);

    expect(consoleSpy).toHaveBeenCalledWith(
      expect.stringContaining("ADD_PLAYER"),
      "RLS denied"
    );
  });

  it("UPDATE_PLAYER writes profile fields only, never balances, and no-ops if not found", async () => {
    const client = makeWriteClient();
    mockGetSupabaseClient.mockReturnValue(client as never);
    const player = makePlayer({ id: "p1" });

    await syncAction(
      { type: "UPDATE_PLAYER", player },
      makeGameState({ players: [] }), // not found
      FAMILY_ID
    );
    expect(client.from).not.toHaveBeenCalled();

    await syncAction(
      { type: "UPDATE_PLAYER", player },
      makeGameState({ players: [player] }),
      FAMILY_ID
    );
    expect(client.from).toHaveBeenCalledWith("players");
    const written = client.update.mock.calls[0]![0] as Record<string, unknown>;
    expect(Object.keys(written).sort()).toEqual(["avatar", "name", "player_pin"]);
  });

  it("SET_PLAYER_AVATAR writes only the avatar column, and only if it was applied", async () => {
    const client = makeWriteClient();
    mockGetSupabaseClient.mockReturnValue(client as never);

    await syncAction(
      { type: "SET_PLAYER_AVATAR", playerId: "p1", avatar: "dragon" },
      makeGameState({ players: [makePlayer({ id: "p1", avatar: "cat" })] }), // rejected by reducer
      FAMILY_ID
    );
    expect(client.from).not.toHaveBeenCalled();

    await syncAction(
      { type: "SET_PLAYER_AVATAR", playerId: "p1", avatar: "dragon" },
      makeGameState({ players: [makePlayer({ id: "p1", avatar: "dragon" })] }),
      FAMILY_ID
    );
    expect(client.from).toHaveBeenCalledWith("players");
    expect(client.update).toHaveBeenCalledWith({ avatar: "dragon" });
  });

  it("ADJUST_COINS sends a delta through adjust_player_coins, not a total", async () => {
    const client = makeWriteClient();
    mockGetSupabaseClient.mockReturnValue(client as never);

    await syncAction(
      { type: "ADJUST_COINS", playerId: "p1", delta: -5, now: new Date() },
      makeGameState({ players: [makePlayer({ id: "p1" })] }),
      FAMILY_ID
    );

    expect(client.rpc).toHaveBeenCalledWith("adjust_player_coins", { p_player_id: "p1", p_delta: -5 });
    expect(client.from).not.toHaveBeenCalled();
  });

  it("deletes by id for DELETE_PLAYER", async () => {
    const client = makeWriteClient();
    mockGetSupabaseClient.mockReturnValue(client as never);

    await syncAction({ type: "DELETE_PLAYER", playerId: "p1", now: new Date() }, makeGameState(), FAMILY_ID);

    expect(client.from).toHaveBeenCalledWith("players");
  });

  it("inserts for ADD_QUEST, upserts for UPDATE_QUEST, deletes for DELETE_QUEST", async () => {
    const client = makeWriteClient();
    mockGetSupabaseClient.mockReturnValue(client as never);
    const quest = makeQuest();

    await syncAction({ type: "ADD_QUEST", quest }, makeGameState(), FAMILY_ID);
    await syncAction({ type: "UPDATE_QUEST", quest }, makeGameState(), FAMILY_ID);
    await syncAction({ type: "DELETE_QUEST", questId: quest.id }, makeGameState(), FAMILY_ID);

    expect(client.from).toHaveBeenCalledWith("quests");
    expect(client.from).toHaveBeenCalledTimes(3);
  });

  it("CLAIM_QUEST inserts the new claim and upserts the affected quest", async () => {
    const client = makeWriteClient();
    mockGetSupabaseClient.mockReturnValue(client as never);
    const quest = makeQuest({ id: "q1" });
    const claim = makeClaim({ id: "c1", questId: "q1" });

    await syncAction(
      { type: "CLAIM_QUEST", questId: "q1", playerId: "p1", now: new Date() },
      makeGameState({ quests: [quest], claims: [claim] }),
      FAMILY_ID
    );

    expect(client.from).toHaveBeenCalledWith("quest_claims");
    expect(client.from).toHaveBeenCalledWith("quests");
  });

  it("APPROVE_QUEST calls the atomic approve_claim RPC and writes no rows directly", async () => {
    const client = makeWriteClient();
    mockGetSupabaseClient.mockReturnValue(client as never);
    const resolvedAt = new Date("2026-03-19T14:00:00Z");
    const claim = makeClaim({ id: "c1", questId: "q1", playerId: "p1", status: "approved", resolvedAt });

    await syncAction(
      { type: "APPROVE_QUEST", claimId: "c1", now: new Date() },
      makeGameState({ players: [makePlayer({ id: "p1" })], quests: [makeQuest({ id: "q1" })], claims: [claim] }),
      FAMILY_ID
    );

    expect(client.rpc).toHaveBeenCalledWith("approve_claim", {
      p_claim_id: "c1",
      p_resolved_at: resolvedAt.toISOString(),
    });
    expect(client.from).not.toHaveBeenCalled();
  });

  it("APPROVE_QUEST does nothing when the reducer didn't approve the claim", async () => {
    const client = makeWriteClient();
    mockGetSupabaseClient.mockReturnValue(client as never);

    await syncAction(
      { type: "APPROVE_QUEST", claimId: "c1", now: new Date() },
      makeGameState({ claims: [makeClaim({ id: "c1", status: "pending" })] }),
      FAMILY_ID
    );

    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("APPROVE_QUEST no-ops when the claim is not found in nextState", async () => {
    const client = makeWriteClient();
    mockGetSupabaseClient.mockReturnValue(client as never);

    await syncAction(
      { type: "APPROVE_QUEST", claimId: "missing", now: new Date() },
      makeGameState(),
      FAMILY_ID
    );

    expect(client.from).not.toHaveBeenCalled();
  });

  it("DENY_QUEST upserts the claim when found, no-ops otherwise", async () => {
    const client = makeWriteClient();
    mockGetSupabaseClient.mockReturnValue(client as never);
    const claim = makeClaim({ id: "c1" });

    await syncAction({ type: "DENY_QUEST", claimId: "missing", now: new Date() }, makeGameState(), FAMILY_ID);
    expect(client.from).not.toHaveBeenCalled();

    await syncAction(
      { type: "DENY_QUEST", claimId: "c1", now: new Date() },
      makeGameState({ claims: [claim] }),
      FAMILY_ID
    );
    expect(client.from).toHaveBeenCalledWith("quest_claims");
  });

  it("ADD_QUESTS_BATCH / ADD_REWARDS_BATCH skip the insert when the payload is empty", async () => {
    const client = makeWriteClient();
    mockGetSupabaseClient.mockReturnValue(client as never);

    await syncAction({ type: "ADD_QUESTS_BATCH", payload: { quests: [] } }, makeGameState(), FAMILY_ID);
    await syncAction({ type: "ADD_REWARDS_BATCH", payload: { rewards: [] } }, makeGameState(), FAMILY_ID);

    expect(client.from).not.toHaveBeenCalled();
  });

  it("ADD_QUESTS_BATCH / ADD_REWARDS_BATCH insert when the payload is non-empty", async () => {
    const client = makeWriteClient();
    mockGetSupabaseClient.mockReturnValue(client as never);

    await syncAction(
      { type: "ADD_QUESTS_BATCH", payload: { quests: [makeQuest()] } },
      makeGameState(),
      FAMILY_ID
    );
    await syncAction(
      { type: "ADD_REWARDS_BATCH", payload: { rewards: [makeReward()] } },
      makeGameState(),
      FAMILY_ID
    );

    expect(client.from).toHaveBeenCalledWith("quests");
    expect(client.from).toHaveBeenCalledWith("rewards");
  });

  it("inserts for ADD_REWARD, deletes for DELETE_REWARD", async () => {
    const client = makeWriteClient();
    mockGetSupabaseClient.mockReturnValue(client as never);

    await syncAction({ type: "ADD_REWARD", reward: makeReward() }, makeGameState(), FAMILY_ID);
    await syncAction({ type: "DELETE_REWARD", rewardId: "r1" }, makeGameState(), FAMILY_ID);

    expect(client.from).toHaveBeenCalledWith("rewards");
    expect(client.from).toHaveBeenCalledTimes(2);
  });

  it("REDEEM_REWARD calls the atomic redeem_reward RPC and writes no rows directly", async () => {
    const client = makeWriteClient();
    mockGetSupabaseClient.mockReturnValue(client as never);
    const redeemedAt = new Date("2026-03-19T14:00:00Z");
    const redemption = makeRedemption({ id: "red1", rewardId: "r1", playerId: "p1", redeemedAt });

    await syncAction(
      { type: "REDEEM_REWARD", rewardId: "r1", playerId: "p1", now: new Date() },
      makeGameState({ players: [makePlayer({ id: "p1" })], rewards: [makeReward({ id: "r1" })], redemptions: [redemption] }),
      FAMILY_ID
    );

    expect(client.rpc).toHaveBeenCalledWith("redeem_reward", {
      p_redemption_id: "red1",
      p_reward_id: "r1",
      p_player_id: "p1",
      p_redeemed_at: redeemedAt.toISOString(),
    });
    expect(client.from).not.toHaveBeenCalled();
  });

  it("REDEEM_REWARD does nothing when the reducer rejected the redemption", async () => {
    const client = makeWriteClient();
    mockGetSupabaseClient.mockReturnValue(client as never);

    await syncAction(
      { type: "REDEEM_REWARD", rewardId: "r1", playerId: "p1", now: new Date() },
      makeGameState({ redemptions: [] }),
      FAMILY_ID
    );

    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("FULFILL_REDEMPTION upserts the redemption when found", async () => {
    const client = makeWriteClient();
    mockGetSupabaseClient.mockReturnValue(client as never);
    const redemption = makeRedemption({ id: "red1" });

    await syncAction(
      { type: "FULFILL_REDEMPTION", redemptionId: "red1", now: new Date() },
      makeGameState({ redemptions: [redemption] }),
      FAMILY_ID
    );

    expect(client.from).toHaveBeenCalledWith("reward_redemptions");
  });

  it("SET_PARENT_CONFIG upserts parent_config", async () => {
    const client = makeWriteClient();
    mockGetSupabaseClient.mockReturnValue(client as never);

    await syncAction(
      { type: "SET_PARENT_CONFIG", config: makeParentConfig(), now: new Date() },
      makeGameState(),
      FAMILY_ID
    );

    expect(client.from).toHaveBeenCalledWith("parent_config");
  });

  it("RECORD_PIN_ATTEMPT upserts parent_config from nextState when present, no-ops otherwise", async () => {
    const client = makeWriteClient();
    mockGetSupabaseClient.mockReturnValue(client as never);

    await syncAction(
      { type: "RECORD_PIN_ATTEMPT", success: false, now: new Date() },
      makeGameState({ parentConfig: null }),
      FAMILY_ID
    );
    expect(client.from).not.toHaveBeenCalled();

    await syncAction(
      { type: "RECORD_PIN_ATTEMPT", success: false, now: new Date() },
      makeGameState({ parentConfig: makeParentConfig() }),
      FAMILY_ID
    );
    expect(client.from).toHaveBeenCalledWith("parent_config");
  });

  it.each<GameAction["type"]>(["SET_PARENT_SESSION", "TOUCH_SESSION", "END_SESSION", "LOAD_STATE"])(
    "%s is ephemeral — no Supabase write",
    async (type) => {
      const client = makeWriteClient();
      mockGetSupabaseClient.mockReturnValue(client as never);
      const action =
        type === "SET_PARENT_SESSION" ? { type, session: null } :
        type === "TOUCH_SESSION" ? { type, now: new Date() } :
        type === "LOAD_STATE" ? { type, payload: makeGameState() } :
        { type };

      await syncAction(action as GameAction, makeGameState(), FAMILY_ID);
      expect(client.from).not.toHaveBeenCalled();
    }
  );

  it("logs and does not throw when the client itself throws", async () => {
    mockGetSupabaseClient.mockReturnValue({
      from: () => {
        throw new Error("boom");
      },
    } as never);
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(
      syncAction({ type: "ADD_PLAYER", player: makePlayer() }, makeGameState(), FAMILY_ID)
    ).resolves.toBeUndefined();
    expect(consoleSpy).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// pushMigration
// ---------------------------------------------------------------------------

describe("pushMigration", () => {
  it("does nothing when Supabase is not configured", async () => {
    mockGetSupabaseClient.mockReturnValue(null);
    await expect(pushMigration(makeGameState(), FAMILY_ID)).resolves.toBeUndefined();
  });

  it("issues no upserts for an empty state", async () => {
    const client = makeWriteClient();
    mockGetSupabaseClient.mockReturnValue(client as never);

    await pushMigration(makeGameState(), FAMILY_ID);

    expect(client.from).not.toHaveBeenCalled();
  });

  it("upserts every non-empty collection", async () => {
    const client = makeWriteClient();
    mockGetSupabaseClient.mockReturnValue(client as never);

    await pushMigration(
      makeGameState({
        players: [makePlayer()],
        quests: [makeQuest()],
        claims: [makeClaim()],
        rewards: [makeReward()],
        redemptions: [makeRedemption()],
        parentConfig: makeParentConfig(),
      }),
      FAMILY_ID
    );

    for (const table of ["players", "quests", "quest_claims", "rewards", "reward_redemptions", "parent_config"]) {
      expect(client.from).toHaveBeenCalledWith(table);
    }
  });

  it("rethrows when an upsert rejects", async () => {
    const client = {
      from: vi.fn(() => ({
        upsert: vi.fn().mockRejectedValue(new Error("upsert failed")),
      })),
    };
    mockGetSupabaseClient.mockReturnValue(client as never);
    vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(
      pushMigration(makeGameState({ players: [makePlayer()] }), FAMILY_ID)
    ).rejects.toThrow("upsert failed");
  });
});

// ---------------------------------------------------------------------------
// subscribeToFamily
// ---------------------------------------------------------------------------

describe("subscribeToFamily", () => {
  it("opens a channel named for the family and registers a handler per table", () => {
    const onFn = vi.fn().mockReturnThis();
    const subscribeFn = vi.fn().mockImplementation((cb: (status: string, err?: unknown) => void) => {
      cb("SUBSCRIBED");
      return "channel-handle";
    });
    const channelFn = vi.fn().mockReturnValue({ on: onFn, subscribe: subscribeFn });
    mockGetSupabaseClient.mockReturnValue({ channel: channelFn } as never);

    const onChange = vi.fn();
    const result = subscribeToFamily(FAMILY_ID, onChange);

    expect(channelFn).toHaveBeenCalledWith(`chorequest-family-${FAMILY_ID}`);
    expect(onFn).toHaveBeenCalledTimes(6); // one per synced table
    expect(subscribeFn).toHaveBeenCalled();
    expect(result).toBe("channel-handle");
  });

  it("logs a subscription error via the subscribe callback", () => {
    const onFn = vi.fn().mockReturnThis();
    const subscribeFn = vi.fn().mockImplementation((cb: (status: string, err?: unknown) => void) => {
      cb("CHANNEL_ERROR", new Error("denied"));
      return "channel-handle";
    });
    mockGetSupabaseClient.mockReturnValue({
      channel: vi.fn().mockReturnValue({ on: onFn, subscribe: subscribeFn }),
    } as never);
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    subscribeToFamily(FAMILY_ID, vi.fn());

    expect(consoleSpy).toHaveBeenCalled();
  });
});
