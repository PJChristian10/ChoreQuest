import { describe, it, expect } from "vitest";
import {
  collectionStats,
  playerCollection,
  showcaseCollectible,
  collectibleGoalText,
  type CollectionStats,
} from "../collectionService.js";
import { COLLECTIBLES } from "../../data/collectibles.js";
import { makePlayer, makeClaim, makeRedemption } from "../../test/fixtures.js";

const ZERO: CollectionStats = { chores: 0, streak: 0, xp: 0, coins: 0, rewards: 0 };

describe("COLLECTIBLES", () => {
  it("has 16 collectibles with unique ids", () => {
    expect(COLLECTIBLES).toHaveLength(16);
    expect(new Set(COLLECTIBLES.map((c) => c.id)).size).toBe(16);
  });
});

describe("collectionStats", () => {
  it("counts only this player's approved chores and non-cancelled rewards", () => {
    const player = makePlayer({ id: "p1", lifetimeXP: 300, lifetimeCoins: 120, streak: 2, longestStreak: 5 });
    const claims = [
      makeClaim({ id: "c1", playerId: "p1", status: "approved" }),
      makeClaim({ id: "c2", playerId: "p1", status: "approved" }),
      makeClaim({ id: "c3", playerId: "p1", status: "pending" }),
      makeClaim({ id: "c4", playerId: "p1", status: "denied" }),
      makeClaim({ id: "c5", playerId: "p2", status: "approved" }),
    ];
    const redemptions = [
      makeRedemption({ id: "r1", playerId: "p1", status: "fulfilled" }),
      makeRedemption({ id: "r2", playerId: "p1", status: "cancelled" }),
      makeRedemption({ id: "r3", playerId: "p2", status: "pending" }),
    ];

    expect(collectionStats(player, claims, redemptions)).toEqual({
      chores: 2,
      streak: 5,
      xp: 300,
      coins: 120,
      rewards: 1,
    });
  });

  it("uses the current streak when it beats the recorded best", () => {
    const { longestStreak: _drop, ...player } = makePlayer({ streak: 4 });
    expect(collectionStats(player, [], []).streak).toBe(4);
  });
});

describe("playerCollection", () => {
  it("marks nothing earned for a brand-new player, with zero progress", () => {
    const entries = playerCollection(ZERO);
    expect(entries).toHaveLength(16);
    expect(entries.every((e) => !e.earned && e.progress === 0)).toBe(true);
  });

  it("earns a collectible exactly at its goal and caps progress there", () => {
    const entries = playerCollection({ ...ZERO, chores: 10, xp: 99 });
    const byId = new Map(entries.map((e) => [e.collectible.id, e]));
    expect(byId.get("donut")).toMatchObject({ earned: true, progress: 1 });
    expect(byId.get("cupcake")).toMatchObject({ earned: true, progress: 10 });
    expect(byId.get("strawberry")).toMatchObject({ earned: false, progress: 10 });
    expect(byId.get("pearl")).toMatchObject({ earned: false, progress: 99 });
  });
});

describe("showcaseCollectible", () => {
  it("is null until something is earned", () => {
    expect(showcaseCollectible(ZERO)).toBeNull();
  });

  it("picks the rarest earned collectible", () => {
    // donut (1), clover (1), rainbow (2), diamond (3)
    expect(showcaseCollectible({ ...ZERO, chores: 1, streak: 7, xp: 1000 })?.id).toBe("diamond");
  });

  it("breaks a rarity tie in favour of the later one in the list", () => {
    // donut and clover are both rarity 1; clover comes later
    expect(showcaseCollectible({ ...ZERO, chores: 1, streak: 3 })?.id).toBe("clover");
  });
});

describe("collectibleGoalText", () => {
  const find = (id: string) => COLLECTIBLES.find((c) => c.id === id)!;

  it("describes each kind of goal", () => {
    expect(collectibleGoalText(find("donut"))).toBe("Finish your first chore");
    expect(collectibleGoalText(find("cupcake"))).toBe("Finish 10 chores");
    expect(collectibleGoalText(find("rainbow"))).toBe("Do chores 7 days in a row");
    expect(collectibleGoalText(find("diamond"))).toBe("Earn 1000 XP");
    expect(collectibleGoalText(find("piggy"))).toBe("Earn 100 coins");
    expect(collectibleGoalText(find("gift"))).toBe("Get your first reward");
  });

  it("handles a rewards goal above one", () => {
    expect(collectibleGoalText({ ...find("gift"), goal: 3 })).toBe("Get 3 rewards");
  });
});
