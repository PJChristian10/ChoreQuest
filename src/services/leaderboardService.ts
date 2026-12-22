import type { Player } from "../models/player.js";
import type { QuestClaim } from "../models/quest.js";
import { familyWeekStart } from "../utils/familyTime.js";

// ---------------------------------------------------------------------------
// Public result types
// ---------------------------------------------------------------------------

export interface LeaderboardEntry {
  readonly player: Player;
  readonly rank: number;
  readonly rankBadge: "crown" | "silver" | "bronze" | null;
  readonly weeklyCoins: number;
}

export interface RankPlayersResult {
  readonly entries: readonly LeaderboardEntry[];
}


// ---------------------------------------------------------------------------
// weeklyCoinsByPlayer
// ---------------------------------------------------------------------------

/**
 * Coins each player earned from chores done this week (Sunday-based, US
 * Eastern), keyed by player id. Derived from approved claims rather than
 * stored, so it "resets" by itself at midnight on Sunday and every device
 * agrees on it. A claim counts in the week the chore was done (claimedAt).
 */
export function weeklyCoinsByPlayer(
  claims: readonly QuestClaim[],
  now: Date
): ReadonlyMap<string, number> {
  const thisWeek = familyWeekStart(now);
  const totals = new Map<string, number>();
  for (const c of claims) {
    if (c.status !== "approved" || familyWeekStart(c.claimedAt) !== thisWeek) continue;
    totals.set(c.playerId, (totals.get(c.playerId) ?? 0) + c.coinsAwarded);
  }
  return totals;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function rankBadgeForRank(rank: number): "crown" | "silver" | "bronze" | null {
  if (rank === 1) return "crown";
  if (rank === 2) return "silver";
  if (rank === 3) return "bronze";
  return null;
}

/**
 * Assigns standard competition ranks (1, 2, 2, 4 — not dense 1, 2, 2, 3)
 * to a list of players sorted by weekly coins descending.
 *
 * Tied players receive the same rank. The next distinct rank is the position
 * after all tied players (i.e. skip ranks equal to the size of each tie group).
 */
function assignRanks(
  sorted: readonly { player: Player; weeklyCoins: number }[]
): readonly { player: Player; rank: number; weeklyCoins: number }[] {
  const result: { player: Player; rank: number; weeklyCoins: number }[] = [];
  let currentRank = 1;

  for (let i = 0; i < sorted.length; i++) {
    const entry = sorted[i]!;
    // On the first element of a new group, set currentRank to position (i + 1)
    if (i > 0 && sorted[i - 1]!.weeklyCoins !== entry.weeklyCoins) {
      currentRank = i + 1;
    }
    result.push({ ...entry, rank: currentRank });
  }

  return result;
}

// ---------------------------------------------------------------------------
// rankPlayers
// ---------------------------------------------------------------------------

export function rankPlayers(
  players: readonly Player[],
  claims: readonly QuestClaim[],
  now: Date
): RankPlayersResult {
  const weekly = weeklyCoinsByPlayer(claims, now);
  const sorted = players
    .map((player) => ({ player, weeklyCoins: weekly.get(player.id) ?? 0 }))
    .sort((a, b) => b.weeklyCoins - a.weeklyCoins);
  const ranked = assignRanks(sorted);

  const entries: LeaderboardEntry[] = ranked.map(({ player, rank, weeklyCoins }) => ({
    player,
    rank,
    rankBadge: rankBadgeForRank(rank),
    weeklyCoins,
  }));

  return { entries };
}
