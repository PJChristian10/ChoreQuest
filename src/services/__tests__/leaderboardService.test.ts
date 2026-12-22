import { describe, it, expect } from "vitest";
import { rankPlayers, weeklyCoinsByPlayer } from "../leaderboardService.js";
import type { Player } from "../../models/player.js";
import type { QuestClaim } from "../../models/quest.js";
import { makePlayer as makeBasePlayer, makeClaim } from "../../test/fixtures.js";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const NOW = new Date("2026-03-19T14:00:00Z");          // Thu 10:00 ET (week of Sun 03-15)
const EARLIER_THIS_WEEK = new Date("2026-03-16T15:00:00Z"); // Mon 11:00 ET
const LAST_WEEK = new Date("2026-03-14T15:00:00Z");     // Sat 11:00 ET, previous week

function makePlayer(id: string, overrides: Partial<Player> = {}): Player {
  return makeBasePlayer({ id, name: id, ...overrides });
}

/** An approved claim this week worth `coins` to `playerId`. */
function earned(playerId: string, coins: number, overrides: Partial<QuestClaim> = {}): QuestClaim {
  return makeClaim({
    id: `${playerId}-${coins}-${Math.random()}`,
    playerId,
    status: "approved",
    claimedAt: EARLIER_THIS_WEEK,
    resolvedAt: EARLIER_THIS_WEEK,
    coinsAwarded: coins,
    ...overrides,
  });
}

// ---------------------------------------------------------------------------
// weeklyCoinsByPlayer
// ---------------------------------------------------------------------------

describe("weeklyCoinsByPlayer", () => {
  it("sums coins from this week's approved claims per player", () => {
    const totals = weeklyCoinsByPlayer([earned("a", 10), earned("a", 5), earned("b", 7)], NOW);
    expect(totals.get("a")).toBe(15);
    expect(totals.get("b")).toBe(7);
  });

  it("ignores pending and denied claims", () => {
    const totals = weeklyCoinsByPlayer(
      [earned("a", 10, { status: "pending" }), earned("a", 4, { status: "denied" })],
      NOW
    );
    expect(totals.get("a")).toBeUndefined();
  });

  it("resets by itself at Sunday midnight Eastern: last week's chores don't count", () => {
    const totals = weeklyCoinsByPlayer([earned("a", 10, { claimedAt: LAST_WEEK }), earned("a", 3)], NOW);
    expect(totals.get("a")).toBe(3);
  });

  it("counts a chore in the week it was done, even if approved the next week", () => {
    const doneSaturday = earned("a", 8, { claimedAt: LAST_WEEK, resolvedAt: EARLIER_THIS_WEEK });
    expect(weeklyCoinsByPlayer([doneSaturday], NOW).get("a")).toBeUndefined();
    expect(weeklyCoinsByPlayer([doneSaturday], LAST_WEEK).get("a")).toBe(8);
  });

  it("returns an empty map when there are no claims", () => {
    expect(weeklyCoinsByPlayer([], NOW).size).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// rankPlayers
// ---------------------------------------------------------------------------

describe("rankPlayers", () => {
  it("returns empty entries for an empty player array", () => {
    expect(rankPlayers([], [], NOW).entries).toEqual([]);
  });

  it("single player gets rank 1 and crown badge", () => {
    const { entries } = rankPlayers([makePlayer("a")], [earned("a", 10)], NOW);
    expect(entries[0]?.rank).toBe(1);
    expect(entries[0]?.rankBadge).toBe("crown");
    expect(entries[0]?.weeklyCoins).toBe(10);
  });

  it("ranks the player with more coins this week first", () => {
    const { entries } = rankPlayers(
      [makePlayer("a"), makePlayer("b")],
      [earned("a", 5), earned("b", 20)],
      NOW
    );
    expect(entries.map((e) => e.player.id)).toEqual(["b", "a"]);
  });

  it("uses this week's coins, not the spendable balance", () => {
    const { entries } = rankPlayers(
      [makePlayer("rich", { coins: 999 }), makePlayer("busy", { coins: 0 })],
      [earned("busy", 12)],
      NOW
    );
    expect(entries[0]?.player.id).toBe("busy");
    expect(entries[1]?.weeklyCoins).toBe(0);
  });

  it("assigns crown/silver/bronze to ranks 1/2/3 and null to rank 4", () => {
    const players = ["a", "b", "c", "d"].map((id) => makePlayer(id));
    const claims = [earned("a", 40), earned("b", 30), earned("c", 20), earned("d", 10)];
    const { entries } = rankPlayers(players, claims, NOW);
    expect(entries.map((e) => e.rankBadge)).toEqual(["crown", "silver", "bronze", null]);
  });

  it("uses competition ranking for ties (1, 1, 3)", () => {
    const players = ["a", "b", "c"].map((id) => makePlayer(id));
    const { entries } = rankPlayers(players, [earned("a", 10), earned("b", 10), earned("c", 5)], NOW);
    expect(entries.map((e) => e.rank)).toEqual([1, 1, 3]);
    expect(entries[2]?.rankBadge).toBe("bronze");
  });

  it("a two-way tie for 2nd pushes the next player to rank 4", () => {
    const players = ["a", "b", "c", "d"].map((id) => makePlayer(id));
    const claims = [earned("a", 30), earned("b", 20), earned("c", 20), earned("d", 10)];
    expect(rankPlayers(players, claims, NOW).entries.map((e) => e.rank)).toEqual([1, 2, 2, 4]);
  });

  it("everyone at 0 this week is tied at rank 1", () => {
    const { entries } = rankPlayers([makePlayer("a"), makePlayer("b")], [], NOW);
    expect(entries.every((e) => e.rank === 1 && e.weeklyCoins === 0)).toBe(true);
  });

  it("does not mutate the input arrays", () => {
    const players = [makePlayer("a"), makePlayer("b")];
    const claims = [earned("b", 5)];
    const before = [...players];
    rankPlayers(players, claims, NOW);
    expect(players).toEqual(before);
    expect(claims).toHaveLength(1);
  });
});
