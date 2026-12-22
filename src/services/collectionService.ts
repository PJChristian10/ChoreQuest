/**
 * services/collectionService.ts
 *
 * Works out which collectibles a child has earned from their progress.
 * Pure: everything is derived from the player, claims and redemptions, so
 * the collection is always in step across devices and can't be lost.
 */

import type { Player } from "../models/player.js";
import type { QuestClaim } from "../models/quest.js";
import type { RewardRedemption } from "../models/reward.js";
import { COLLECTIBLES, type Collectible, type CollectibleMetric } from "../data/collectibles.js";

export type CollectionStats = Readonly<Record<CollectibleMetric, number>>;

export interface CollectionEntry {
  readonly collectible: Collectible;
  readonly earned: boolean;
  /** Progress towards the goal, capped at the goal. */
  readonly progress: number;
}

export function collectionStats(
  player: Player,
  claims: readonly QuestClaim[],
  redemptions: readonly RewardRedemption[]
): CollectionStats {
  return {
    chores: claims.filter((c) => c.playerId === player.id && c.status === "approved").length,
    streak: Math.max(player.streak, player.longestStreak ?? 0),
    xp: player.lifetimeXP,
    coins: player.lifetimeCoins,
    rewards: redemptions.filter((r) => r.playerId === player.id && r.status !== "cancelled").length,
  };
}

export function playerCollection(stats: CollectionStats): readonly CollectionEntry[] {
  return COLLECTIBLES.map((collectible) => {
    const value = stats[collectible.metric];
    return {
      collectible,
      earned: value >= collectible.goal,
      progress: Math.min(value, collectible.goal),
    };
  });
}

/** The rarest collectible earned (the later one wins a tie), or null if none yet. */
export function showcaseCollectible(stats: CollectionStats): Collectible | null {
  let best: Collectible | null = null;
  for (const entry of playerCollection(stats)) {
    if (entry.earned && (best === null || entry.collectible.rarity >= best.rarity)) {
      best = entry.collectible;
    }
  }
  return best;
}

const GOAL_TEXT: Readonly<Record<CollectibleMetric, (goal: number) => string>> = {
  chores: (n) => (n === 1 ? "Finish your first chore" : `Finish ${n} chores`),
  streak: (n) => `Do chores ${n} days in a row`,
  xp: (n) => `Earn ${n} XP`,
  coins: (n) => `Earn ${n} coins`,
  rewards: (n) => (n === 1 ? "Get your first reward" : `Get ${n} rewards`),
};

/** How to earn it, e.g. "Finish 10 chores". */
export function collectibleGoalText(collectible: Collectible): string {
  return GOAL_TEXT[collectible.metric](collectible.goal);
}
