import { describe, it, expect } from "vitest";
import {
  claimQuest,
  approveQuest,
  denyQuest,
  calculateLevel,
  isClaimCurrent,
  findActiveClaim,
} from "../questService.js";
import type { QuestClaim } from "../../models/quest.js";
import { makeQuest, makePlayer, makeClaim } from "../../test/fixtures.js";

// Periods follow US Eastern time (EDT, UTC-4, on these dates).
const NOW = new Date("2026-03-19T14:00:00Z");             // Thu 10:00 ET
const LATER_SAME_DAY = new Date("2026-03-20T00:30:00Z");  // Thu 20:30 ET (Fri in UTC)
const NEXT_DAY = new Date("2026-03-20T13:00:00Z");        // Fri 09:00 ET
const SATURDAY_NIGHT = new Date("2026-03-22T01:00:00Z");  // Sat 21:00 ET (Sun in UTC)
const NEXT_SUNDAY = new Date("2026-03-22T05:00:00Z");     // Sun 01:00 ET

// ---------------------------------------------------------------------------
// calculateLevel — pure leveling function
// ---------------------------------------------------------------------------

describe("calculateLevel", () => {
  it("returns level 1 at 0 XP", () => {
    expect(calculateLevel(0)).toBe(1);
  });

  it("returns level 1 just below 100 XP", () => {
    expect(calculateLevel(99)).toBe(1);
  });

  it("returns level 2 at exactly 100 XP (Squire threshold)", () => {
    expect(calculateLevel(100)).toBe(2);
  });

  it("returns level 3 at exactly 250 XP (Scout threshold)", () => {
    expect(calculateLevel(250)).toBe(3);
  });

  it("returns level 4 at exactly 500 XP (Ranger threshold)", () => {
    expect(calculateLevel(500)).toBe(4);
  });

  it("returns level 5 at exactly 900 XP (Knight threshold)", () => {
    expect(calculateLevel(900)).toBe(5);
  });

  it("returns level 6 at exactly 1400 XP (Champion threshold)", () => {
    expect(calculateLevel(1400)).toBe(6);
  });

  it("returns level 7 at exactly 2000 XP (Guardian threshold)", () => {
    expect(calculateLevel(2000)).toBe(7);
  });

  it("returns level 8 at exactly 2800 XP (Warlord threshold)", () => {
    expect(calculateLevel(2800)).toBe(8);
  });

  it("returns level 9 at exactly 3800 XP (Legend threshold)", () => {
    expect(calculateLevel(3800)).toBe(9);
  });

  it("returns level 10 at exactly 5000 XP (Grand Master threshold)", () => {
    expect(calculateLevel(5000)).toBe(10);
  });

  it("returns level 10 for XP beyond Grand Master threshold", () => {
    expect(calculateLevel(99999)).toBe(10);
  });

  it("returns level 1 for negative XP (guard against bad data)", () => {
    expect(calculateLevel(-1)).toBe(1);
  });
});

describe("calculateLevel — sub-threshold boundaries (PRD §5.2.2)", () => {
  it("returns level 2 at 249 XP (one below Scout threshold of 250)", () => {
    expect(calculateLevel(249)).toBe(2);
  });

  it("returns level 3 at 499 XP (one below Ranger threshold of 500)", () => {
    expect(calculateLevel(499)).toBe(3);
  });

  it("returns level 4 at 899 XP (one below Knight threshold of 900)", () => {
    expect(calculateLevel(899)).toBe(4);
  });

  it("returns level 5 at 1399 XP (one below Champion threshold of 1400)", () => {
    expect(calculateLevel(1399)).toBe(5);
  });

  it("returns level 6 at 1999 XP (one below Guardian threshold of 2000)", () => {
    expect(calculateLevel(1999)).toBe(6);
  });

  it("returns level 7 at 2799 XP (one below Warlord threshold of 2800)", () => {
    expect(calculateLevel(2799)).toBe(7);
  });

  it("returns level 8 at 3799 XP (one below Legend threshold of 3800)", () => {
    expect(calculateLevel(3799)).toBe(8);
  });

  it("returns level 9 at 4999 XP (one below Grand Master threshold of 5000)", () => {
    expect(calculateLevel(4999)).toBe(9);
  });
});

// ---------------------------------------------------------------------------
// claimQuest
// ---------------------------------------------------------------------------

describe("claimQuest", () => {
  it("returns a pending claim linking quest and player", () => {
    const { claim } = claimQuest(makeQuest(), makePlayer(), [], NOW);
    expect(claim.questId).toBe("quest-1");
    expect(claim.playerId).toBe("player-1");
    expect(claim.status).toBe("pending");
  });

  it("gives the claim a UUID id (Supabase id columns are uuid)", () => {
    expect(claimQuest(makeQuest(), makePlayer(), [], NOW).claim.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("stamps claimedAt with the supplied now and leaves resolution empty", () => {
    const { claim } = claimQuest(makeQuest(), makePlayer(), [], NOW);
    expect(claim.claimedAt).toBe(NOW);
    expect(claim.resolvedAt).toBeNull();
    expect(claim.resolvedBy).toBeNull();
    expect(claim.xpAwarded).toBe(0);
    expect(claim.coinsAwarded).toBe(0);
  });

  it("generates unique non-empty claim ids", () => {
    const a = claimQuest(makeQuest(), makePlayer(), [], NOW).claim;
    const b = claimQuest(makeQuest(), makePlayer(), [], NOW).claim;
    expect(a.id).not.toBe("");
    expect(a.id).not.toBe(b.id);
  });

  it("does not mutate the claims array", () => {
    const claims: QuestClaim[] = [];
    claimQuest(makeQuest(), makePlayer(), claims, NOW);
    expect(claims).toHaveLength(0);
  });

  it("throws when the quest is inactive", () => {
    expect(() => claimQuest(makeQuest({ isActive: false }), makePlayer(), [], NOW)).toThrow(/not active/);
  });

  it("throws when the player already has a pending claim", () => {
    const claims = [makeClaim({ status: "pending" })];
    expect(() => claimQuest(makeQuest(), makePlayer(), claims, NOW)).toThrow(/pending/);
  });

  it("throws when a daily quest was already approved today", () => {
    const claims = [makeClaim({ status: "approved", resolvedAt: NOW })];
    expect(() => claimQuest(makeQuest(), makePlayer(), claims, LATER_SAME_DAY)).toThrow(/approved/);
  });

  it("allows re-claiming a daily quest on the next day", () => {
    const claims = [makeClaim({ status: "approved", resolvedAt: NOW })];
    expect(claimQuest(makeQuest(), makePlayer(), claims, NEXT_DAY).claim.status).toBe("pending");
  });

  it("allows re-claiming after a denial", () => {
    const claims = [makeClaim({ status: "denied", resolvedAt: NOW })];
    expect(claimQuest(makeQuest(), makePlayer(), claims, LATER_SAME_DAY).claim.status).toBe("pending");
  });

  it("lets two different children claim the same quest", () => {
    const claims = [makeClaim({ playerId: "player-1", status: "pending" })];
    const { claim } = claimQuest(makeQuest(), makePlayer({ id: "player-2" }), claims, NOW);
    expect(claim.playerId).toBe("player-2");
  });

  it("ignores claims on other quests", () => {
    const claims = [makeClaim({ questId: "quest-2", status: "pending" })];
    expect(() => claimQuest(makeQuest(), makePlayer(), claims, NOW)).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// isClaimCurrent / findActiveClaim — period rules
// ---------------------------------------------------------------------------

describe("isClaimCurrent", () => {
  it("daily: a pending claim from yesterday no longer blocks today's chore", () => {
    const claim = makeClaim({ status: "pending", claimedAt: NOW });
    const quest = makeQuest({ recurrence: "daily" });
    expect(isClaimCurrent(claim, quest, LATER_SAME_DAY)).toBe(true);
    expect(isClaimCurrent(claim, quest, NEXT_DAY)).toBe(false);
  });

  it("one-time: a pending claim stays current however old it is", () => {
    const claim = makeClaim({ status: "pending", claimedAt: new Date("2020-01-01T00:00:00Z") });
    expect(isClaimCurrent(claim, makeQuest({ recurrence: "one-time" }), NOW)).toBe(true);
  });

  it("daily: a chore done one day and approved the next counts for the day it was done", () => {
    const claim = makeClaim({ status: "approved", claimedAt: NOW, resolvedAt: NEXT_DAY });
    const quest = makeQuest({ recurrence: "daily" });
    expect(isClaimCurrent(claim, quest, LATER_SAME_DAY)).toBe(true);
    expect(isClaimCurrent(claim, quest, NEXT_DAY)).toBe(false); // free to do again on the approval day
  });

  it("daily: approved claim is current only on the same Eastern day", () => {
    const claim = makeClaim({ status: "approved", claimedAt: NOW, resolvedAt: NOW });
    const quest = makeQuest({ recurrence: "daily" });
    expect(isClaimCurrent(claim, quest, LATER_SAME_DAY)).toBe(true);
    expect(isClaimCurrent(claim, quest, NEXT_DAY)).toBe(false);
  });

  it("weekly: approved claim is current until the next Sunday (Eastern)", () => {
    const claim = makeClaim({ status: "approved", claimedAt: NOW, resolvedAt: NOW });
    const quest = makeQuest({ recurrence: "weekly" });
    expect(isClaimCurrent(claim, quest, SATURDAY_NIGHT)).toBe(true);
    expect(isClaimCurrent(claim, quest, NEXT_SUNDAY)).toBe(false);
  });

  it("daily: a denied claim frees the chore again the next day", () => {
    const claim = makeClaim({ status: "denied", claimedAt: NOW, resolvedAt: NOW });
    expect(isClaimCurrent(claim, makeQuest(), NEXT_DAY)).toBe(false);
  });

  it("one-time and bonus: resolved claims stay current forever", () => {
    const claim = makeClaim({ status: "approved", resolvedAt: new Date("2020-01-01T00:00:00Z") });
    expect(isClaimCurrent(claim, makeQuest({ recurrence: "one-time" }), NOW)).toBe(true);
    expect(isClaimCurrent(claim, makeQuest({ recurrence: "bonus" }), NOW)).toBe(true);
  });
});

describe("findActiveClaim", () => {
  it("returns null when the player has no claims on the quest", () => {
    const claims = [makeClaim({ playerId: "player-2" }), makeClaim({ questId: "quest-2" })];
    expect(findActiveClaim(claims, makeQuest(), "player-1", NOW)).toBeNull();
  });

  it("returns the most recent claim for the player", () => {
    const older = makeClaim({ id: "old", status: "denied", claimedAt: new Date("2026-03-19T08:00:00Z"), resolvedAt: new Date("2026-03-19T08:30:00Z") });
    const newer = makeClaim({ id: "new", status: "pending", claimedAt: new Date("2026-03-19T09:00:00Z") });
    expect(findActiveClaim([newer, older], makeQuest(), "player-1", NOW)?.id).toBe("new");
  });

  it("returns null when the most recent claim is from an earlier period", () => {
    const claims = [makeClaim({ status: "approved", claimedAt: NOW, resolvedAt: NOW })];
    expect(findActiveClaim(claims, makeQuest(), "player-1", NEXT_DAY)).toBeNull();
  });

  it("lets a child claim today's chore while yesterday's is still awaiting approval", () => {
    const yesterday = makeClaim({ id: "y", status: "pending", claimedAt: NOW });
    const quest = makeQuest({ recurrence: "daily" });
    expect(findActiveClaim([yesterday], quest, "player-1", NEXT_DAY)).toBeNull();
    const { claim } = claimQuest(quest, makePlayer(), [yesterday], NEXT_DAY);
    expect(claim.claimedAt).toBe(NEXT_DAY);
  });
});

// ---------------------------------------------------------------------------
// approveQuest
// ---------------------------------------------------------------------------

describe("approveQuest", () => {
  const quest = makeQuest({ xpReward: 50, coinReward: 10 });

  it("awards XP, lifetimeXP, coins and lifetimeCoins to the player", () => {
    const player = makePlayer({ xp: 20, lifetimeXP: 30, coins: 5, lifetimeCoins: 40 });
    const { player: p } = approveQuest(makeClaim(), quest, player, NOW);
    expect(p.xp).toBe(70);
    expect(p.lifetimeXP).toBe(80);
    expect(p.coins).toBe(15);
    expect(p.lifetimeCoins).toBe(50);
  });

  it("levels up based on lifetimeXP, across several tiers if needed", () => {
    const player = makePlayer({ xp: 0, lifetimeXP: 90, level: 1 });
    expect(approveQuest(makeClaim(), quest, player, NOW).player.level).toBe(2);
    const big = makeQuest({ xpReward: 600 });
    expect(approveQuest(makeClaim(), big, makePlayer({ xp: 0, lifetimeXP: 0, level: 1 }), NOW).player.level).toBe(4);
  });

  it("stays capped at level 10", () => {
    const player = makePlayer({ xp: 9000, lifetimeXP: 9000, level: 10 });
    expect(approveQuest(makeClaim(), quest, player, NOW).player.level).toBe(10);
  });

  it("snapshots the award on the claim and marks it approved at now", () => {
    const { claim } = approveQuest(makeClaim(), quest, makePlayer(), NOW);
    expect(claim.status).toBe("approved");
    expect(claim.xpAwarded).toBe(50);
    expect(claim.coinsAwarded).toBe(10);
    expect(claim.resolvedAt).toBe(NOW);
  });

  it("keeps daily and weekly quests active", () => {
    expect(approveQuest(makeClaim(), makeQuest({ recurrence: "daily" }), makePlayer(), NOW).quest.isActive).toBe(true);
    expect(approveQuest(makeClaim(), makeQuest({ recurrence: "weekly" }), makePlayer(), NOW).quest.isActive).toBe(true);
  });

  it("deactivates one-time and bonus quests", () => {
    expect(approveQuest(makeClaim(), makeQuest({ recurrence: "one-time" }), makePlayer(), NOW).quest.isActive).toBe(false);
    expect(approveQuest(makeClaim(), makeQuest({ recurrence: "bonus" }), makePlayer(), NOW).quest.isActive).toBe(false);
  });

  it("does not mutate its inputs", () => {
    const claim = makeClaim();
    const player = makePlayer({ xp: 0 });
    const q = makeQuest({ recurrence: "one-time" });
    approveQuest(claim, q, player, NOW);
    expect(claim.status).toBe("pending");
    expect(player.xp).toBe(0);
    expect(q.isActive).toBe(true);
  });

  it("preserves unrelated player fields", () => {
    const player = makePlayer({ name: "Zoe", streak: 4 });
    const { player: p } = approveQuest(makeClaim(), quest, player, NOW);
    expect(p.name).toBe("Zoe");
    expect(p.streak).toBe(4);
    expect(p.badges).toEqual(player.badges);
  });

  it("throws when the claim is not pending", () => {
    expect(() => approveQuest(makeClaim({ status: "approved" }), quest, makePlayer(), NOW)).toThrow(/pending/);
    expect(() => approveQuest(makeClaim({ status: "denied" }), quest, makePlayer(), NOW)).toThrow(/pending/);
  });

  it("throws when the claim belongs to another quest", () => {
    expect(() => approveQuest(makeClaim({ questId: "quest-2" }), quest, makePlayer(), NOW)).toThrow(/references quest/);
  });

  it("throws when the claim belongs to another player", () => {
    expect(() => approveQuest(makeClaim(), quest, makePlayer({ id: "player-2" }), NOW)).toThrow(/belongs to player/);
  });
});

// ---------------------------------------------------------------------------
// denyQuest
// ---------------------------------------------------------------------------

describe("denyQuest", () => {
  it("marks the claim denied at now and preserves its identity", () => {
    const original = makeClaim();
    const { claim } = denyQuest(original, NOW);
    expect(claim.status).toBe("denied");
    expect(claim.resolvedAt).toBe(NOW);
    expect(claim.id).toBe(original.id);
    expect(claim.questId).toBe(original.questId);
    expect(claim.playerId).toBe(original.playerId);
    expect(claim.claimedAt).toBe(original.claimedAt);
  });

  it("does not mutate the original claim", () => {
    const original = makeClaim();
    denyQuest(original, NOW);
    expect(original.status).toBe("pending");
  });

  it("throws when the claim is not pending", () => {
    expect(() => denyQuest(makeClaim({ status: "denied" }), NOW)).toThrow(/pending/);
    expect(() => denyQuest(makeClaim({ status: "approved" }), NOW)).toThrow(/pending/);
  });
});

// ---------------------------------------------------------------------------
// Workflow scenarios (PRD §5.1.2, §5.1.3)
// ---------------------------------------------------------------------------

describe("quest workflow scenarios", () => {
  it("claim → deny → re-claim → approve", () => {
    const quest = makeQuest();
    const player = makePlayer({ xp: 0 });
    const first = claimQuest(quest, player, [], NOW).claim;
    const denied = denyQuest(first, NOW).claim;
    const second = claimQuest(quest, player, [denied], LATER_SAME_DAY).claim;
    const result = approveQuest(second, quest, player, LATER_SAME_DAY);
    expect(result.player.xp).toBe(quest.xpReward);
    expect(result.claim.status).toBe("approved");
  });

  it("each child's approval rewards only that child", () => {
    const quest = makeQuest();
    const alice = makePlayer({ id: "player-1" });
    const bob = makePlayer({ id: "player-2" });
    const a = claimQuest(quest, alice, [], NOW).claim;
    const b = claimQuest(quest, bob, [a], NOW).claim;
    expect(approveQuest(a, quest, alice, NOW).player.id).toBe("player-1");
    expect(approveQuest(b, quest, bob, NOW).player.id).toBe("player-2");
  });
});
