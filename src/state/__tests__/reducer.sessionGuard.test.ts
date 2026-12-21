import { describe, it, expect } from "vitest";
import { gameReducer } from "../reducer.js";
import { SESSION_TIMEOUT_MS } from "../../services/authService.js";
import {
  makeGameState,
  makePlayer,
  makeQuest,
  makeClaim,
  makeRedemption,
  makeActiveSession,
  makeExpiredSession,
  makeParentConfig,
} from "../../test/fixtures.js";

// ---------------------------------------------------------------------------
// Helpers
//
// These guards read `action.now` (not the wall clock — see reducer.ts), so
// every session/action timestamp here is pinned to a fixed NOW instead of
// `new Date()`. That is what makes an exact SESSION_TIMEOUT_MS boundary test
// possible below; it was not possible while the reducer called `new Date()`
// internally.
// ---------------------------------------------------------------------------

const NOW = new Date("2026-03-19T10:00:00Z");

function stateWithNoSession() {
  return makeGameState({ parentSession: null });
}

function stateWithExpiredSession() {
  const longAgo = new Date(NOW.getTime() - 20 * 60 * 1000); // 20 min before NOW
  return makeGameState({
    parentSession: makeExpiredSession({ createdAt: longAgo, lastActivityAt: longAgo }),
  });
}

function stateWithActiveSession() {
  return makeGameState({
    parentSession: makeActiveSession({ createdAt: NOW, lastActivityAt: NOW }),
  });
}

// ---------------------------------------------------------------------------
// APPROVE_QUEST session guard tests
// ---------------------------------------------------------------------------

describe("reducer session guard — APPROVE_QUEST", () => {
  it("returns unchanged state when parentSession is null", () => {
    const player = makePlayer({ id: "p1" });
    const quest = makeQuest({ id: "q1", status: "awaiting_approval" });
    const claim = makeClaim({ id: "c1", questId: "q1", playerId: "p1" });
    const state = {
      ...stateWithNoSession(),
      players: [player],
      quests: [quest],
      claims: [claim],
    };

    const result = gameReducer(state, {
      type: "APPROVE_QUEST",
      claimId: "c1",
      now: NOW,
    });

    expect(result).toBe(state);
  });

  it("returns unchanged state when parentSession is expired", () => {
    const player = makePlayer({ id: "p1" });
    const quest = makeQuest({ id: "q1", status: "awaiting_approval" });
    const claim = makeClaim({ id: "c1", questId: "q1", playerId: "p1" });
    const state = {
      ...stateWithExpiredSession(),
      players: [player],
      quests: [quest],
      claims: [claim],
    };

    const result = gameReducer(state, {
      type: "APPROVE_QUEST",
      claimId: "c1",
      now: NOW,
    });

    expect(result).toBe(state);
  });

  it("executes normally when parentSession is active", () => {
    const player = makePlayer({ id: "p1" });
    const quest = makeQuest({ id: "q1", status: "awaiting_approval" });
    const claim = makeClaim({ id: "c1", questId: "q1", playerId: "p1" });
    const state = {
      ...stateWithActiveSession(),
      players: [player],
      quests: [quest],
      claims: [claim],
    };

    const result = gameReducer(state, {
      type: "APPROVE_QUEST",
      claimId: "c1",
      now: NOW,
    });

    // Should have changed (quest approved, player rewarded)
    expect(result).not.toBe(state);
    // Player should have updated XP/coins
    const resultPlayer = result.players.find((p) => p.id === "p1");
    expect(resultPlayer?.xp).toBeGreaterThan(player.xp);
  });
});

// ---------------------------------------------------------------------------
// DENY_QUEST session guard tests
// ---------------------------------------------------------------------------

describe("reducer session guard — DENY_QUEST", () => {
  it("returns unchanged state when parentSession is null", () => {
    const quest = makeQuest({ id: "q1", status: "awaiting_approval" });
    const claim = makeClaim({ id: "c1", questId: "q1", playerId: "p1" });
    const state = {
      ...stateWithNoSession(),
      quests: [quest],
      claims: [claim],
    };

    const result = gameReducer(state, {
      type: "DENY_QUEST",
      claimId: "c1",
      now: NOW,
    });

    expect(result).toBe(state);
  });

  it("returns unchanged state when parentSession is expired", () => {
    const quest = makeQuest({ id: "q1", status: "awaiting_approval" });
    const claim = makeClaim({ id: "c1", questId: "q1", playerId: "p1" });
    const state = {
      ...stateWithExpiredSession(),
      quests: [quest],
      claims: [claim],
    };

    const result = gameReducer(state, {
      type: "DENY_QUEST",
      claimId: "c1",
      now: NOW,
    });

    expect(result).toBe(state);
  });

  it("executes normally when parentSession is active", () => {
    const quest = makeQuest({ id: "q1", status: "awaiting_approval" });
    const claim = makeClaim({ id: "c1", questId: "q1", playerId: "p1" });
    const state = {
      ...stateWithActiveSession(),
      quests: [quest],
      claims: [claim],
    };

    const result = gameReducer(state, {
      type: "DENY_QUEST",
      claimId: "c1",
      now: NOW,
    });

    // Should have changed (quest denied)
    expect(result).not.toBe(state);
    const resultQuest = result.quests.find((q) => q.id === "q1");
    expect(resultQuest?.status).toBe("available");
  });
});

// ---------------------------------------------------------------------------
// FULFILL_REDEMPTION session guard tests
// ---------------------------------------------------------------------------

describe("reducer session guard — FULFILL_REDEMPTION", () => {
  it("returns unchanged state when parentSession is null", () => {
    const redemption = makeRedemption({ id: "r1", status: "pending" });
    const state = {
      ...stateWithNoSession(),
      redemptions: [redemption],
    };

    const result = gameReducer(state, {
      type: "FULFILL_REDEMPTION",
      redemptionId: "r1",
      now: NOW,
    });

    expect(result).toBe(state);
  });

  it("returns unchanged state when parentSession is expired", () => {
    const redemption = makeRedemption({ id: "r1", status: "pending" });
    const state = {
      ...stateWithExpiredSession(),
      redemptions: [redemption],
    };

    const result = gameReducer(state, {
      type: "FULFILL_REDEMPTION",
      redemptionId: "r1",
      now: NOW,
    });

    expect(result).toBe(state);
  });

  it("executes normally when parentSession is active", () => {
    const redemption = makeRedemption({ id: "r1", status: "pending" });
    const state = {
      ...stateWithActiveSession(),
      redemptions: [redemption],
    };

    const result = gameReducer(state, {
      type: "FULFILL_REDEMPTION",
      redemptionId: "r1",
      now: NOW,
    });

    // Should have changed (redemption fulfilled)
    expect(result).not.toBe(state);
    const resultRedemption = result.redemptions.find((r) => r.id === "r1");
    expect(resultRedemption?.status).toBe("fulfilled");
  });
});

// ---------------------------------------------------------------------------
// SET_PARENT_CONFIG session guard tests
// ---------------------------------------------------------------------------

describe("reducer session guard — SET_PARENT_CONFIG", () => {
  it("returns unchanged state when parentSession is null (re-configuration)", () => {
    // parentConfig already set → guard fires
    const existingConfig = makeParentConfig({ hashedPin: "oldhash" });
    const state = { ...stateWithNoSession(), parentConfig: existingConfig };
    const newConfig = makeParentConfig({ hashedPin: "newhash" });

    const result = gameReducer(state, {
      type: "SET_PARENT_CONFIG",
      config: newConfig,
      now: NOW,
    });

    expect(result).toBe(state);
  });

  it("returns unchanged state when parentSession is expired (re-configuration)", () => {
    // parentConfig already set → guard fires
    const existingConfig = makeParentConfig({ hashedPin: "oldhash" });
    const state = { ...stateWithExpiredSession(), parentConfig: existingConfig };
    const newConfig = makeParentConfig({ hashedPin: "newhash" });

    const result = gameReducer(state, {
      type: "SET_PARENT_CONFIG",
      config: newConfig,
      now: NOW,
    });

    expect(result).toBe(state);
  });

  it("executes normally when parentSession is active (re-configuration)", () => {
    const existingConfig = makeParentConfig({ hashedPin: "oldhash" });
    const state = { ...stateWithActiveSession(), parentConfig: existingConfig };
    const newConfig = makeParentConfig({ hashedPin: "newhash" });

    const result = gameReducer(state, {
      type: "SET_PARENT_CONFIG",
      config: newConfig,
      now: NOW,
    });

    expect(result).not.toBe(state);
    expect(result.parentConfig?.hashedPin).toBe("newhash");
  });

  it("allows initial setup (parentConfig is null) without a session", () => {
    // First-time setup: no parentConfig yet, no session needed
    const state = stateWithNoSession();
    const config = makeParentConfig({ hashedPin: "firsthash" });

    const result = gameReducer(state, {
      type: "SET_PARENT_CONFIG",
      config,
      now: NOW,
    });

    expect(result).not.toBe(state);
    expect(result.parentConfig?.hashedPin).toBe("firsthash");
  });
});

// ---------------------------------------------------------------------------
// Exact SESSION_TIMEOUT_MS boundary
//
// Only possible now that the guard reads action.now instead of calling
// `new Date()` internally — the two moments below can be positioned exactly
// relative to each other, sub-millisecond, which real wall-clock time cannot
// guarantee test-to-test.
// ---------------------------------------------------------------------------

describe("reducer session guard — exact SESSION_TIMEOUT_MS boundary", () => {
  it("treats a session exactly at the timeout as expired (isSessionActive uses strict <)", () => {
    const lastActivityAt = new Date(NOW.getTime() - SESSION_TIMEOUT_MS);
    const state = {
      ...makeGameState({
        parentSession: makeActiveSession({ createdAt: lastActivityAt, lastActivityAt }),
      }),
      quests: [makeQuest({ id: "q1", status: "awaiting_approval" })],
      claims: [makeClaim({ id: "c1", questId: "q1", playerId: "p1" })],
    };

    const result = gameReducer(state, { type: "DENY_QUEST", claimId: "c1", now: NOW });

    expect(result).toBe(state);
  });

  it("treats a session 1ms under the timeout as still active", () => {
    const lastActivityAt = new Date(NOW.getTime() - SESSION_TIMEOUT_MS + 1);
    const state = {
      ...makeGameState({
        parentSession: makeActiveSession({ createdAt: lastActivityAt, lastActivityAt }),
      }),
      quests: [makeQuest({ id: "q1", status: "awaiting_approval" })],
      claims: [makeClaim({ id: "c1", questId: "q1", playerId: "p1" })],
    };

    const result = gameReducer(state, { type: "DENY_QUEST", claimId: "c1", now: NOW });

    expect(result).not.toBe(state);
  });
});
