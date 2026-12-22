import { describe, it, expect } from "vitest";
import { gameReducer, INITIAL_STATE } from "../reducer.js";
import type { GameState } from "../types.js";
import type { Player } from "../../models/player.js";
import type { Quest, QuestClaim } from "../../models/quest.js";
import type { Reward, RewardRedemption } from "../../models/reward.js";
import type { ParentConfig, ParentSession } from "../../models/auth.js";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function makePlayer(overrides: Partial<Player> = {}): Player {
  return {
    id: "player-1",
    name: "Alice",
    xp: 100,
    lifetimeXP: 100,
    coins: 50,
    lifetimeCoins: 60,
    level: 2,
    streak: 3,
    longestStreak: 5,
    lastActivityDate: "2026-03-17",
    badges: [],
    ...overrides,
  };
}

function makeQuest(overrides: Partial<Quest> = {}): Quest {
  return {
    id: "quest-1",
    title: "Wash the Dishes",
    icon: "🍳",
    xpReward: 15,
    coinReward: 10,
    difficulty: 1,
    recurrence: "daily",
    category: "kitchen",
    artKey: "dishes",
    description: "",
    isActive: true,
    createdBy: "seed",
    createdAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  };
}

function makeClaim(overrides: Partial<QuestClaim> = {}): QuestClaim {
  return {
    id: "claim-1",
    questId: "quest-1",
    playerId: "player-1",
    status: "pending",
    claimedAt: new Date("2026-03-18T10:00:00Z"),
    resolvedAt: null,
    resolvedBy: null,
    xpAwarded: 0,
    coinsAwarded: 0,
    ...overrides,
  };
}

function makeReward(overrides: Partial<Reward> = {}): Reward {
  return {
    id: "reward-1",
    title: "Extra Screen Time",
    icon: "📺",
    description: "One extra hour of screen time",
    coinCost: 50,
    stock: -1,
    isActive: true,
    category: "screen_time",
    ...overrides,
  };
}

function makeRedemption(overrides: Partial<RewardRedemption> = {}): RewardRedemption {
  return {
    id: "redemption-1",
    rewardId: "reward-1",
    playerId: "player-1",
    status: "pending",
    redeemedAt: new Date("2026-03-18T10:00:00Z"),
    ...overrides,
  };
}

function makeParentSession(overrides: Partial<ParentSession> = {}): ParentSession {
  return {
    isActive: true,
    createdAt: new Date("2026-03-18T09:00:00Z"),
    lastActivityAt: new Date("2026-03-18T09:00:00Z"),
    ...overrides,
  };
}

/** Active session stamped at current time — passes isSessionActive check. */
function makeActiveSession(): ParentSession {
  return {
    isActive: true,
    createdAt: new Date(),
    lastActivityAt: new Date(),
  };
}

function makeParentConfig(overrides: Partial<ParentConfig> = {}): ParentConfig {
  return {
    hashedPin: "$2b$10$somehashedpin",
    failedAttempts: 0,
    ...overrides,
  };
}

function makeState(overrides: Partial<GameState> = {}): GameState {
  return {
    ...INITIAL_STATE,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// INITIAL_STATE
// ---------------------------------------------------------------------------

describe("INITIAL_STATE", () => {
  it("has empty arrays and null session/config", () => {
    expect(INITIAL_STATE.players).toEqual([]);
    expect(INITIAL_STATE.quests).toEqual([]);
    expect(INITIAL_STATE.claims).toEqual([]);
    expect(INITIAL_STATE.rewards).toEqual([]);
    expect(INITIAL_STATE.redemptions).toEqual([]);
    expect(INITIAL_STATE.parentConfig).toBeNull();
    expect(INITIAL_STATE.parentSession).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// LOAD_STATE
// ---------------------------------------------------------------------------

describe("LOAD_STATE", () => {
  it("replaces entire state with payload", () => {
    const player = makePlayer();
    const newState: GameState = makeState({ players: [player] });

    const result = gameReducer(INITIAL_STATE, { type: "LOAD_STATE", payload: newState });

    expect(result).toBe(newState);
    expect(result.players).toHaveLength(1);
    expect(result.players[0]).toBe(player);
  });

  it("keeps this device's parent session when the payload has none (remote reload)", () => {
    const session: ParentSession = {
      isActive: true,
      createdAt: new Date("2026-03-19T10:00:00Z"),
      lastActivityAt: new Date("2026-03-19T10:00:00Z"),
    };
    const local = makeState({ parentSession: session });
    const remote = makeState({ players: [makePlayer()], parentSession: null });

    const result = gameReducer(local, { type: "LOAD_STATE", payload: remote });

    expect(result.parentSession).toBe(session);
    expect(result.players).toBe(remote.players);
  });

  it("uses the payload's session when it carries one", () => {
    const session: ParentSession = {
      isActive: true,
      createdAt: new Date("2026-03-19T10:00:00Z"),
      lastActivityAt: new Date("2026-03-19T10:00:00Z"),
    };
    const payload = makeState({ parentSession: session });

    const result = gameReducer(INITIAL_STATE, { type: "LOAD_STATE", payload });

    expect(result).toBe(payload);
  });
});

// ---------------------------------------------------------------------------
// CLAIM_QUEST
// ---------------------------------------------------------------------------

describe("CLAIM_QUEST", () => {
  const now = new Date("2026-03-18T12:00:00Z");

  it("appends a pending claim and leaves the quest unchanged", () => {
    const quest = makeQuest();
    const state = makeState({ players: [makePlayer()], quests: [quest] });

    const result = gameReducer(state, { type: "CLAIM_QUEST", questId: "quest-1", playerId: "player-1", now });

    expect(result.claims).toHaveLength(1);
    expect(result.claims[0]?.questId).toBe("quest-1");
    expect(result.claims[0]?.playerId).toBe("player-1");
    expect(result.claims[0]?.status).toBe("pending");
    expect(result.claims[0]?.claimedAt).toBe(now);
    expect(result.quests[0]).toBe(quest);
  });

  it("returns unchanged state if questId not found", () => {
    const state = makeState({ players: [makePlayer()] });
    const result = gameReducer(state, { type: "CLAIM_QUEST", questId: "nonexistent-quest", playerId: "player-1", now });
    expect(result).toBe(state);
  });

  it("returns unchanged state if playerId not found", () => {
    const state = makeState({ quests: [makeQuest()] });
    const result = gameReducer(state, { type: "CLAIM_QUEST", questId: "quest-1", playerId: "ghost", now });
    expect(result).toBe(state);
  });

  it("returns unchanged state if quest is not active (isActive === false)", () => {
    const state = makeState({ players: [makePlayer()], quests: [makeQuest({ isActive: false })] });
    const result = gameReducer(state, { type: "CLAIM_QUEST", questId: "quest-1", playerId: "player-1", now });
    expect(result).toBe(state);
  });

  it("returns unchanged state if the player already has a pending claim", () => {
    const state = makeState({ players: [makePlayer()], quests: [makeQuest()], claims: [makeClaim()] });
    const result = gameReducer(state, { type: "CLAIM_QUEST", questId: "quest-1", playerId: "player-1", now });
    expect(result).toBe(state);
  });

  it("lets a second child claim a quest another child has pending", () => {
    const state = makeState({
      players: [makePlayer(), makePlayer({ id: "player-2", name: "Bob" })],
      quests: [makeQuest()],
      claims: [makeClaim()],
    });
    const result = gameReducer(state, { type: "CLAIM_QUEST", questId: "quest-1", playerId: "player-2", now });
    expect(result.claims).toHaveLength(2);
    expect(result.claims[1]?.playerId).toBe("player-2");
  });
});

// ---------------------------------------------------------------------------
// APPROVE_QUEST
// ---------------------------------------------------------------------------

describe("APPROVE_QUEST", () => {
  const now = new Date("2026-03-18T12:00:00Z");

  function approve(questOverrides: Partial<Quest> = {}, playerOverrides: Partial<Player> = {}) {
    const state = makeState({
      players: [makePlayer(playerOverrides)],
      quests: [makeQuest(questOverrides)],
      claims: [makeClaim()],
      parentSession: makeActiveSession(),
    });
    return gameReducer(state, { type: "APPROVE_QUEST", claimId: "claim-1", now });
  }

  it("awards XP and coins to the claiming player", () => {
    const result = approve({ xpReward: 15, coinReward: 10 }, { xp: 100, lifetimeXP: 100, coins: 50, lifetimeCoins: 60 });
    const p = result.players[0];
    expect(p?.xp).toBe(115);
    expect(p?.lifetimeXP).toBe(115);
    expect(p?.coins).toBe(60);
    expect(p?.lifetimeCoins).toBe(70);
  });

  it("updates player streak via streakService", () => {
    const p = approve({}, { streak: 3, lastActivityDate: "2026-03-17" }).players[0];
    expect(p?.streak).toBe(4);
    expect(p?.lastActivityDate).toBe("2026-03-18");
  });

  it("credits the streak to the day the chore was done, not the approval day", () => {
    const state = makeState({
      players: [makePlayer({ streak: 3, lastActivityDate: "2026-03-17" })],
      quests: [makeQuest()],
      // done Wed 03-18 evening (ET), approved Thu 03-19 morning
      claims: [makeClaim({ claimedAt: new Date("2026-03-18T23:00:00Z") })],
      parentSession: makeActiveSession(),
    });
    const later = new Date("2026-03-19T13:00:00Z");
    const result = gameReducer(state, { type: "APPROVE_QUEST", claimId: "claim-1", now: later });
    expect(result.players[0]?.streak).toBe(4);
    expect(result.players[0]?.lastActivityDate).toBe("2026-03-18");
  });

  it("marks claim approved with xpAwarded, coinsAwarded, resolvedAt snapshots", () => {
    const c = approve({ xpReward: 15, coinReward: 10 }).claims[0];
    expect(c?.status).toBe("approved");
    expect(c?.xpAwarded).toBe(15);
    expect(c?.coinsAwarded).toBe(10);
    expect(c?.resolvedAt).toBe(now);
  });

  it("keeps daily and weekly quests active after approval", () => {
    expect(approve({ recurrence: "daily" }).quests[0]?.isActive).toBe(true);
    expect(approve({ recurrence: "weekly" }).quests[0]?.isActive).toBe(true);
  });

  it("deactivates one-time quest after approval", () => {
    expect(approve({ recurrence: "one-time" }).quests[0]?.isActive).toBe(false);
  });

  it("deactivates bonus quest after approval", () => {
    expect(approve({ recurrence: "bonus" }).quests[0]?.isActive).toBe(false);
  });

  it("returns unchanged state if claimId not found", () => {
    const state = makeState({ parentSession: makeActiveSession() });
    const result = gameReducer(state, { type: "APPROVE_QUEST", claimId: "nonexistent-claim", now });
    expect(result).toBe(state);
  });

  it("returns unchanged state if the claim is no longer pending", () => {
    const state = makeState({
      players: [makePlayer()],
      quests: [makeQuest()],
      claims: [makeClaim({ status: "approved", resolvedAt: now })],
      parentSession: makeActiveSession(),
    });
    const result = gameReducer(state, { type: "APPROVE_QUEST", claimId: "claim-1", now });
    expect(result).toBe(state);
  });
});

// ---------------------------------------------------------------------------
// DENY_QUEST
// ---------------------------------------------------------------------------

describe("DENY_QUEST", () => {
  it("marks the claim denied and leaves the quest unchanged", () => {
    const quest = makeQuest();
    const now = new Date("2026-03-18T12:00:00Z");
    const state = makeState({ quests: [quest], claims: [makeClaim()], parentSession: makeActiveSession() });

    const result = gameReducer(state, { type: "DENY_QUEST", claimId: "claim-1", now });

    expect(result.claims[0]?.status).toBe("denied");
    expect(result.claims[0]?.resolvedAt).toBe(now);
    expect(result.quests[0]).toBe(quest);
  });

  it("returns unchanged state if claimId not found", () => {
    const state = makeState({ parentSession: makeActiveSession() });
    const result = gameReducer(state, { type: "DENY_QUEST", claimId: "nonexistent-claim", now: new Date() });
    expect(result).toBe(state);
  });

  it("returns unchanged state if the claim is no longer pending", () => {
    const state = makeState({ claims: [makeClaim({ status: "denied" })], parentSession: makeActiveSession() });
    const result = gameReducer(state, { type: "DENY_QUEST", claimId: "claim-1", now: new Date() });
    expect(result).toBe(state);
  });
});

// ---------------------------------------------------------------------------
// REDEEM_REWARD
// ---------------------------------------------------------------------------

describe("REDEEM_REWARD", () => {
  it("stamps the redemption with action.now", () => {
    const now = new Date("2026-03-18T15:30:00Z");
    const state = makeState({ players: [makePlayer({ coins: 100 })], rewards: [makeReward({ coinCost: 50 })] });
    const result = gameReducer(state, { type: "REDEEM_REWARD", rewardId: "reward-1", playerId: "player-1", now });
    expect(result.redemptions[0]?.redeemedAt).toBe(now);
  });

  it("deducts coinCost from player.coins and leaves lifetimeCoins unchanged", () => {
    const player = makePlayer({ coins: 100, lifetimeCoins: 150 });
    const reward = makeReward({ coinCost: 50, stock: -1 });
    const state = makeState({ players: [player], rewards: [reward] });

    const result = gameReducer(state, {
      type: "REDEEM_REWARD",
      rewardId: "reward-1",
      playerId: "player-1",
      now: new Date(),
    });

    const updatedPlayer = result.players.find((p) => p.id === "player-1");
    expect(updatedPlayer?.coins).toBe(50);
    expect(updatedPlayer?.lifetimeCoins).toBe(150);
  });

  it("decrements reward stock by 1 (stock -1 stays -1)", () => {
    const player = makePlayer({ coins: 100 });
    const rewardUnlimited = makeReward({ stock: -1, coinCost: 50 });
    const rewardLimited = makeReward({ id: "reward-2", stock: 3, coinCost: 50 });
    const state = makeState({
      players: [player],
      rewards: [rewardUnlimited, rewardLimited],
    });

    const resultUnlimited = gameReducer(state, {
      type: "REDEEM_REWARD",
      rewardId: "reward-1",
      playerId: "player-1",
      now: new Date(),
    });
    expect(resultUnlimited.rewards.find((r) => r.id === "reward-1")?.stock).toBe(-1);

    const stateLimited = makeState({
      players: [player],
      rewards: [rewardUnlimited, rewardLimited],
    });
    const resultLimited = gameReducer(stateLimited, {
      type: "REDEEM_REWARD",
      rewardId: "reward-2",
      playerId: "player-1",
      now: new Date(),
    });
    expect(resultLimited.rewards.find((r) => r.id === "reward-2")?.stock).toBe(2);
  });

  it("adds new RewardRedemption with status pending to state.redemptions", () => {
    const player = makePlayer({ coins: 100 });
    const reward = makeReward({ coinCost: 50 });
    const state = makeState({ players: [player], rewards: [reward] });

    const result = gameReducer(state, {
      type: "REDEEM_REWARD",
      rewardId: "reward-1",
      playerId: "player-1",
      now: new Date(),
    });

    expect(result.redemptions).toHaveLength(1);
    expect(result.redemptions[0]?.rewardId).toBe("reward-1");
    expect(result.redemptions[0]?.playerId).toBe("player-1");
    expect(result.redemptions[0]?.status).toBe("pending");
  });

  it("returns unchanged state if rewardId not found", () => {
    const player = makePlayer();
    const state = makeState({ players: [player] });

    const result = gameReducer(state, {
      type: "REDEEM_REWARD",
      rewardId: "nonexistent-reward",
      playerId: "player-1",
      now: new Date(),
    });

    expect(result).toBe(state);
  });

  it("returns unchanged state if playerId not found", () => {
    const reward = makeReward();
    const state = makeState({ rewards: [reward] });

    const result = gameReducer(state, {
      type: "REDEEM_REWARD",
      rewardId: "reward-1",
      playerId: "nonexistent-player",
      now: new Date(),
    });

    expect(result).toBe(state);
  });

  it("returns unchanged state if player has insufficient coins", () => {
    const player = makePlayer({ coins: 30 });
    const reward = makeReward({ coinCost: 50 });
    const state = makeState({ players: [player], rewards: [reward] });

    const result = gameReducer(state, {
      type: "REDEEM_REWARD",
      rewardId: "reward-1",
      playerId: "player-1",
      now: new Date(),
    });

    expect(result).toBe(state);
  });

  it("returns unchanged state if reward is out of stock (stock === 0)", () => {
    const player = makePlayer({ coins: 100 });
    const reward = makeReward({ stock: 0, coinCost: 50 });
    const state = makeState({ players: [player], rewards: [reward] });

    const result = gameReducer(state, {
      type: "REDEEM_REWARD",
      rewardId: "reward-1",
      playerId: "player-1",
      now: new Date(),
    });

    expect(result).toBe(state);
  });
});

// ---------------------------------------------------------------------------
// FULFILL_REDEMPTION
// ---------------------------------------------------------------------------

describe("FULFILL_REDEMPTION", () => {
  it("sets redemption status to fulfilled and sets fulfilledAt", () => {
    const redemption = makeRedemption({ status: "pending" });
    const state = makeState({ redemptions: [redemption], parentSession: makeActiveSession() });
    const now = new Date("2026-03-18T14:00:00Z");

    const result = gameReducer(state, {
      type: "FULFILL_REDEMPTION",
      redemptionId: "redemption-1",
      now,
    });

    const updated = result.redemptions.find((r) => r.id === "redemption-1");
    expect(updated?.status).toBe("fulfilled");
    expect(updated?.fulfilledAt).toBeInstanceOf(Date);
  });

  it("returns unchanged state if redemptionId not found", () => {
    const state = makeState({ parentSession: makeActiveSession() });

    const result = gameReducer(state, {
      type: "FULFILL_REDEMPTION",
      redemptionId: "nonexistent",
      now: new Date(),
    });

    expect(result).toBe(state);
  });

  it("returns unchanged state if redemption is already fulfilled", () => {
    const redemption = makeRedemption({ status: "fulfilled" });
    const state = makeState({ redemptions: [redemption], parentSession: makeActiveSession() });

    const result = gameReducer(state, {
      type: "FULFILL_REDEMPTION",
      redemptionId: "redemption-1",
      now: new Date(),
    });

    expect(result).toBe(state);
  });
});

// ---------------------------------------------------------------------------
// ADJUST_COINS
// ---------------------------------------------------------------------------

describe("ADJUST_COINS", () => {
  const now = new Date("2026-03-18T12:00:00Z");

  function adjust(delta: number, coins = 50, session = makeActiveSession()) {
    const state = makeState({ players: [makePlayer({ id: "p1", coins })], parentSession: session });
    return gameReducer(state, { type: "ADJUST_COINS", playerId: "p1", delta, now });
  }

  it("adds a positive delta", () => {
    expect(adjust(10).players[0]?.coins).toBe(60);
  });

  it("subtracts a negative delta but never goes below zero", () => {
    expect(adjust(-20).players[0]?.coins).toBe(30);
    expect(adjust(-80).players[0]?.coins).toBe(0);
  });

  it("leaves lifetimeCoins alone", () => {
    expect(adjust(10).players[0]?.lifetimeCoins).toBe(makePlayer().lifetimeCoins);
  });

  it("is ignored without an active parent session", () => {
    const state = makeState({ players: [makePlayer({ id: "p1", coins: 50 })], parentSession: null });
    expect(gameReducer(state, { type: "ADJUST_COINS", playerId: "p1", delta: 10, now })).toBe(state);
  });

  it("is ignored for a zero or fractional delta, or an unknown player", () => {
    const state = makeState({ players: [makePlayer({ id: "p1" })], parentSession: makeActiveSession() });
    expect(gameReducer(state, { type: "ADJUST_COINS", playerId: "p1", delta: 0, now })).toBe(state);
    expect(gameReducer(state, { type: "ADJUST_COINS", playerId: "p1", delta: 1.5, now })).toBe(state);
    expect(gameReducer(state, { type: "ADJUST_COINS", playerId: "nobody", delta: 5, now })).toBe(state);
  });
});

// ---------------------------------------------------------------------------
// SET_PARENT_SESSION
// ---------------------------------------------------------------------------

describe("SET_PARENT_SESSION", () => {
  it("sets parentSession to provided session", () => {
    const session = makeParentSession();
    const state = makeState();

    const result = gameReducer(state, { type: "SET_PARENT_SESSION", session });

    expect(result.parentSession).toBe(session);
  });

  it("clears parentSession when null is passed", () => {
    const session = makeParentSession();
    const state = makeState({ parentSession: session });

    const result = gameReducer(state, { type: "SET_PARENT_SESSION", session: null });

    expect(result.parentSession).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// TOUCH_SESSION
// ---------------------------------------------------------------------------

describe("TOUCH_SESSION", () => {
  it("updates parentSession.lastActivityAt to action.now", () => {
    const session = makeParentSession({
      lastActivityAt: new Date("2026-03-18T09:00:00Z"),
    });
    const state = makeState({ parentSession: session });
    const now = new Date("2026-03-18T09:05:00Z");

    const result = gameReducer(state, { type: "TOUCH_SESSION", now });

    expect(result.parentSession?.lastActivityAt).toBe(now);
  });

  it("returns unchanged state when no parentSession exists", () => {
    const state = makeState({ parentSession: null });

    const result = gameReducer(state, {
      type: "TOUCH_SESSION",
      now: new Date(),
    });

    expect(result).toBe(state);
  });
});

// ---------------------------------------------------------------------------
// END_SESSION
// ---------------------------------------------------------------------------

describe("END_SESSION", () => {
  it("sets parentSession.isActive to false", () => {
    const session = makeParentSession({ isActive: true });
    const state = makeState({ parentSession: session });

    const result = gameReducer(state, { type: "END_SESSION" });

    expect(result.parentSession?.isActive).toBe(false);
  });

  it("returns unchanged state when no parentSession exists", () => {
    const state = makeState({ parentSession: null });

    const result = gameReducer(state, { type: "END_SESSION" });

    expect(result).toBe(state);
  });
});

// ---------------------------------------------------------------------------
// SET_PARENT_CONFIG
// ---------------------------------------------------------------------------

describe("SET_PARENT_CONFIG", () => {
  it("sets parentConfig on initial setup (no existing parentConfig)", () => {
    const config = makeParentConfig();
    // parentConfig is null (initial setup) — no session required
    const state = makeState({ parentConfig: null, parentSession: null });

    const result = gameReducer(state, { type: "SET_PARENT_CONFIG", config, now: new Date() });

    expect(result.parentConfig).toBe(config);
  });

  it("sets parentConfig when re-configuring with an active session", () => {
    const existingConfig = makeParentConfig({ hashedPin: "oldhash" });
    const newConfig = makeParentConfig({ hashedPin: "newhash" });
    const state = makeState({ parentConfig: existingConfig, parentSession: makeActiveSession() });

    const result = gameReducer(state, { type: "SET_PARENT_CONFIG", config: newConfig, now: new Date() });

    expect(result.parentConfig).toBe(newConfig);
  });
});

// ---------------------------------------------------------------------------
// unknown action
// ---------------------------------------------------------------------------

describe("unknown action", () => {
  it("returns state unchanged and never throws", () => {
    const state = makeState({ players: [makePlayer()] });

    // Cast to GameAction to simulate unknown dispatch
    const result = gameReducer(state, { type: "UNKNOWN_ACTION" } as never);

    expect(result).toBe(state);
  });
});

// ---------------------------------------------------------------------------
// ADD_QUESTS_BATCH
// ---------------------------------------------------------------------------

describe("ADD_QUESTS_BATCH", () => {
  it("appends all quests to an empty quests array", () => {
    const state = makeState();
    const q1 = makeQuest({ id: "q-1", title: "Make Bed" });
    const q2 = makeQuest({ id: "q-2", title: "Brush Teeth" });

    const result = gameReducer(state, {
      type: "ADD_QUESTS_BATCH",
      payload: { quests: [q1, q2] },
    });

    expect(result.quests).toHaveLength(2);
    expect(result.quests).toContain(q1);
    expect(result.quests).toContain(q2);
  });

  it("appends new quests to an already-populated quests array", () => {
    const existing = makeQuest({ id: "q-existing" });
    const state = makeState({ quests: [existing] });
    const incoming = makeQuest({ id: "q-new" });

    const result = gameReducer(state, {
      type: "ADD_QUESTS_BATCH",
      payload: { quests: [incoming] },
    });

    expect(result.quests).toHaveLength(2);
    expect(result.quests).toContain(existing);
    expect(result.quests).toContain(incoming);
  });

  it("ignores quests whose id already exists in state (idempotent)", () => {
    const original = makeQuest({ id: "q-1", title: "Original" });
    const state = makeState({ quests: [original] });
    const duplicate = makeQuest({ id: "q-1", title: "Duplicate" });

    const result = gameReducer(state, {
      type: "ADD_QUESTS_BATCH",
      payload: { quests: [duplicate] },
    });

    expect(result.quests).toHaveLength(1);
    expect(result.quests[0]!.title).toBe("Original");
  });

  it("adds only truly new quests when payload mixes new and duplicate ids", () => {
    const existing = makeQuest({ id: "q-1" });
    const state = makeState({ quests: [existing] });
    const duplicate = makeQuest({ id: "q-1" });
    const fresh = makeQuest({ id: "q-2" });

    const result = gameReducer(state, {
      type: "ADD_QUESTS_BATCH",
      payload: { quests: [duplicate, fresh] },
    });

    expect(result.quests).toHaveLength(2);
    expect(result.quests.find((q) => q.id === "q-2")).toBe(fresh);
  });

  it("returns state unchanged when payload is empty", () => {
    const state = makeState({ quests: [makeQuest()] });

    const result = gameReducer(state, {
      type: "ADD_QUESTS_BATCH",
      payload: { quests: [] },
    });

    expect(result).toBe(state);
  });

  it("does not mutate existing quests in state", () => {
    const state = makeState({ quests: [makeQuest({ id: "q-1" })] });
    const before = state.quests;

    gameReducer(state, {
      type: "ADD_QUESTS_BATCH",
      payload: { quests: [makeQuest({ id: "q-2" })] },
    });

    expect(state.quests).toBe(before);
  });

  it("preserves all other state slices unchanged", () => {
    const player = makePlayer();
    const reward = makeReward();
    const state = makeState({ players: [player], rewards: [reward] });

    const result = gameReducer(state, {
      type: "ADD_QUESTS_BATCH",
      payload: { quests: [makeQuest({ id: "q-new" })] },
    });

    expect(result.players).toBe(state.players);
    expect(result.rewards).toBe(state.rewards);
    expect(result.claims).toBe(state.claims);
    expect(result.redemptions).toBe(state.redemptions);
  });
});

// ---------------------------------------------------------------------------
// ADD_REWARDS_BATCH
// ---------------------------------------------------------------------------

describe("ADD_REWARDS_BATCH", () => {
  it("appends all rewards to an empty rewards array", () => {
    const state = makeState();
    const r1 = makeReward({ id: "r-1", title: "Screen Time" });
    const r2 = makeReward({ id: "r-2", title: "Dessert" });

    const result = gameReducer(state, {
      type: "ADD_REWARDS_BATCH",
      payload: { rewards: [r1, r2] },
    });

    expect(result.rewards).toHaveLength(2);
    expect(result.rewards).toContain(r1);
    expect(result.rewards).toContain(r2);
  });

  it("appends new rewards to an already-populated rewards array", () => {
    const existing = makeReward({ id: "r-existing" });
    const state = makeState({ rewards: [existing] });
    const incoming = makeReward({ id: "r-new" });

    const result = gameReducer(state, {
      type: "ADD_REWARDS_BATCH",
      payload: { rewards: [incoming] },
    });

    expect(result.rewards).toHaveLength(2);
    expect(result.rewards).toContain(existing);
    expect(result.rewards).toContain(incoming);
  });

  it("ignores rewards whose id already exists in state (idempotent)", () => {
    const original = makeReward({ id: "r-1", title: "Original" });
    const state = makeState({ rewards: [original] });
    const duplicate = makeReward({ id: "r-1", title: "Duplicate" });

    const result = gameReducer(state, {
      type: "ADD_REWARDS_BATCH",
      payload: { rewards: [duplicate] },
    });

    expect(result.rewards).toHaveLength(1);
    expect(result.rewards[0]!.title).toBe("Original");
  });

  it("adds only truly new rewards when payload mixes new and duplicate ids", () => {
    const existing = makeReward({ id: "r-1" });
    const state = makeState({ rewards: [existing] });
    const duplicate = makeReward({ id: "r-1" });
    const fresh = makeReward({ id: "r-2" });

    const result = gameReducer(state, {
      type: "ADD_REWARDS_BATCH",
      payload: { rewards: [duplicate, fresh] },
    });

    expect(result.rewards).toHaveLength(2);
    expect(result.rewards.find((r) => r.id === "r-2")).toBe(fresh);
  });

  it("returns state unchanged when payload is empty", () => {
    const state = makeState({ rewards: [makeReward()] });

    const result = gameReducer(state, {
      type: "ADD_REWARDS_BATCH",
      payload: { rewards: [] },
    });

    expect(result).toBe(state);
  });

  it("does not mutate existing rewards in state", () => {
    const state = makeState({ rewards: [makeReward({ id: "r-1" })] });
    const before = state.rewards;

    gameReducer(state, {
      type: "ADD_REWARDS_BATCH",
      payload: { rewards: [makeReward({ id: "r-2" })] },
    });

    expect(state.rewards).toBe(before);
  });

  it("preserves all other state slices unchanged", () => {
    const player = makePlayer();
    const quest = makeQuest();
    const state = makeState({ players: [player], quests: [quest] });

    const result = gameReducer(state, {
      type: "ADD_REWARDS_BATCH",
      payload: { rewards: [makeReward({ id: "r-new" })] },
    });

    expect(result.players).toBe(state.players);
    expect(result.quests).toBe(state.quests);
    expect(result.claims).toBe(state.claims);
    expect(result.redemptions).toBe(state.redemptions);
  });
});

// ---------------------------------------------------------------------------
// SET_PLAYER_AVATAR
// ---------------------------------------------------------------------------

describe("SET_PLAYER_AVATAR", () => {
  it("lets a child change their own avatar without a parent session", () => {
    const player = makePlayer({ id: "p1", avatar: "cat" });
    const state = makeState({ players: [player], parentSession: null });

    const result = gameReducer(state, { type: "SET_PLAYER_AVATAR", playerId: "p1", avatar: "dragon" });

    expect(result.players[0]!.avatar).toBe("dragon");
    expect({ ...result.players[0], avatar: "cat" }).toEqual(player);
  });

  it("ignores avatars that aren't on the list", () => {
    const state = makeState({ players: [makePlayer({ id: "p1", avatar: "cat" })] });
    expect(gameReducer(state, { type: "SET_PLAYER_AVATAR", playerId: "p1", avatar: "skull" })).toBe(state);
  });

  it("ignores unknown players and unchanged avatars", () => {
    const state = makeState({ players: [makePlayer({ id: "p1", avatar: "cat" })] });
    expect(gameReducer(state, { type: "SET_PLAYER_AVATAR", playerId: "nobody", avatar: "dog" })).toBe(state);
    expect(gameReducer(state, { type: "SET_PLAYER_AVATAR", playerId: "p1", avatar: "cat" })).toBe(state);
  });
});

describe("SET_PLAYER_AVATAR — legendary heroes", () => {
  it("refuses a legendary hero before its level", () => {
    const state = makeState({ players: [makePlayer({ id: "p1", avatar: "cat", level: 4 })] });
    expect(gameReducer(state, { type: "SET_PLAYER_AVATAR", playerId: "p1", avatar: "wizard" })).toBe(state);
  });

  it("allows it once the level is reached", () => {
    const state = makeState({ players: [makePlayer({ id: "p1", avatar: "cat", level: 5 })] });
    const result = gameReducer(state, { type: "SET_PLAYER_AVATAR", playerId: "p1", avatar: "wizard" });
    expect(result.players[0]!.avatar).toBe("wizard");
  });
});
