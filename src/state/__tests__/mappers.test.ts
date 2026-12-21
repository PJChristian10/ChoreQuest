import { describe, it, expect } from "vitest";
import {
  rowToPlayer,
  playerToRow,
  rowToQuest,
  questToRow,
  rowToClaim,
  claimToRow,
  rowToReward,
  rewardToRow,
  rowToRedemption,
  redemptionToRow,
  rowToParentConfig,
  parentConfigToRow,
} from "../mappers.js";
import { makePlayer, makeQuest, makeClaim, makeReward, makeRedemption } from "../../test/fixtures.js";
import type { ParentConfig } from "../../models/auth.js";

const FAMILY_ID = "family-uuid-123";

// ---------------------------------------------------------------------------
// Player
// ---------------------------------------------------------------------------

describe("Player mapper", () => {
  it("round-trips a full player through playerToRow -> rowToPlayer", () => {
    const player = makePlayer({
      avatar: "cat",
      lastActivityDate: "2026-03-18",
      playerPin: "hashed-pin",
      longestStreak: 5,
      badges: [{ id: "b1", name: "First Quest", awardedAt: new Date("2026-01-15T00:00:00Z") }],
    });

    const row = playerToRow(player, FAMILY_ID);
    expect(row.family_id).toBe(FAMILY_ID);
    expect(row.id).toBe(player.id);

    const revived = rowToPlayer(row);
    expect(revived).toEqual(player);
  });

  it("maps null/absent optional row fields to undefined on the model", () => {
    const { avatar: _a, playerPin: _p, lastActivityDate: _l, ...bare } = makePlayer();
    const row = playerToRow(bare, FAMILY_ID);
    expect(row.avatar).toBeNull();
    expect(row.player_pin).toBeNull();
    expect(row.last_activity_date).toBeNull();

    const revived = rowToPlayer(row);
    expect(revived.avatar).toBeUndefined();
    expect(revived.playerPin).toBeUndefined();
    expect(revived.lastActivityDate).toBeUndefined();
  });

  it("defaults badges to [] when the row's badges field is not an array", () => {
    const player = makePlayer();
    const row = playerToRow(player, FAMILY_ID);
    const corrupted = { ...row, badges: null };

    expect(rowToPlayer(corrupted).badges).toEqual([]);
  });

  it("defaults longestStreak to 0 when absent from the player", () => {
    const { longestStreak: _longestStreak, ...withoutStreak } = makePlayer();
    const row = playerToRow(withoutStreak, FAMILY_ID);
    expect(row.longest_streak).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Quest
// ---------------------------------------------------------------------------

describe("Quest mapper", () => {
  it("round-trips a quest through questToRow -> rowToQuest", () => {
    const quest = makeQuest({ category: "kitchen", recurrence: "daily", difficulty: 2 });
    const row = questToRow(quest, FAMILY_ID);

    expect(row.family_id).toBe(FAMILY_ID);
    // makeQuest() fixtures carry a runtime-only "status" field that isn't
    // part of the actual Quest model (see fixtures.ts) — the mapper
    // correctly excludes it, so exclude it from the expected value too.
    const { status: _status, ...expectedQuest } = quest as unknown as Record<string, unknown>;
    expect(rowToQuest(row)).toEqual(expectedQuest);
  });

  it("serialises a string createdAt through questToRow without throwing", () => {
    const quest = makeQuest({ createdAt: "2026-01-01T00:00:00.000Z" as unknown as Date });
    const row = questToRow(quest, FAMILY_ID);
    expect(row.created_at).toBe("2026-01-01T00:00:00.000Z");
  });
});

// ---------------------------------------------------------------------------
// QuestClaim
// ---------------------------------------------------------------------------

describe("QuestClaim mapper", () => {
  it("round-trips a claim with a resolved claim through claimToRow -> rowToClaim", () => {
    const claim = makeClaim({
      status: "approved",
      resolvedAt: new Date("2026-03-19T11:00:00Z"),
      resolvedBy: "parent",
      xpAwarded: 15,
      coinsAwarded: 10,
    });
    const row = claimToRow(claim, FAMILY_ID);

    expect(row.family_id).toBe(FAMILY_ID);
    expect(rowToClaim(row)).toEqual(claim);
  });

  it("maps a null resolvedAt row field to null on the model (pending claim)", () => {
    const claim = makeClaim({ resolvedAt: null, resolvedBy: null });
    const row = claimToRow(claim, FAMILY_ID);

    expect(row.resolved_at).toBeNull();
    expect(rowToClaim(row).resolvedAt).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Reward
// ---------------------------------------------------------------------------

describe("Reward mapper", () => {
  it("round-trips a reward with an expiry through rewardToRow -> rowToReward", () => {
    const reward = makeReward({ expiresAt: new Date("2026-04-01T00:00:00Z") });
    const row = rewardToRow(reward, FAMILY_ID);

    expect(row.family_id).toBe(FAMILY_ID);
    expect(rowToReward(row)).toEqual(reward);
  });

  it("maps an absent expiresAt to null on the row and undefined back on the model", () => {
    const { expiresAt: _expiresAt, ...reward } = makeReward();
    const row = rewardToRow(reward, FAMILY_ID);

    expect(row.expires_at).toBeNull();
    expect(rowToReward(row).expiresAt).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// RewardRedemption
// ---------------------------------------------------------------------------

describe("RewardRedemption mapper", () => {
  it("round-trips a fulfilled redemption through redemptionToRow -> rowToRedemption", () => {
    const redemption = makeRedemption({
      status: "fulfilled",
      fulfilledAt: new Date("2026-03-20T09:00:00Z"),
    });
    const row = redemptionToRow(redemption, FAMILY_ID);

    expect(row.family_id).toBe(FAMILY_ID);
    expect(rowToRedemption(row)).toEqual(redemption);
  });

  it("maps an absent fulfilledAt to null on the row and undefined back on the model", () => {
    const { fulfilledAt: _fulfilledAt, ...redemption } = makeRedemption();
    const row = redemptionToRow(redemption, FAMILY_ID);

    expect(row.fulfilled_at).toBeNull();
    expect(rowToRedemption(row).fulfilledAt).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// ParentConfig
// ---------------------------------------------------------------------------

describe("ParentConfig mapper", () => {
  it("round-trips a config with a lockout through parentConfigToRow -> rowToParentConfig", () => {
    const config: ParentConfig = {
      hashedPin: "hash",
      failedAttempts: 5,
      lockedUntil: new Date("2026-03-19T12:05:00Z"),
    };
    const row = parentConfigToRow(config, FAMILY_ID);

    expect(row.family_id).toBe(FAMILY_ID);
    expect(row.locked_until).toBe("2026-03-19T12:05:00.000Z");
    expect(rowToParentConfig(row)).toEqual(config);
  });

  it("maps an absent lockedUntil to null on the row and undefined back on the model", () => {
    const config: ParentConfig = { hashedPin: "hash", failedAttempts: 0 };
    const row = parentConfigToRow(config, FAMILY_ID);

    expect(row.locked_until).toBeNull();
    expect(rowToParentConfig(row).lockedUntil).toBeUndefined();
  });
});
