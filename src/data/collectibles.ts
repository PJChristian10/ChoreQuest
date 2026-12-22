/**
 * data/collectibles.ts
 *
 * Squishies and gems a child collects by reaching milestones. Pure data:
 * whether one is earned is worked out from the player's progress by
 * services/collectionService.ts, so nothing extra is stored or synced.
 */

/** What a collectible's goal counts. */
export type CollectibleMetric = "chores" | "streak" | "xp" | "coins" | "rewards";

export interface Collectible {
  readonly id: string;
  readonly name: string;
  readonly emoji: string;
  readonly metric: CollectibleMetric;
  /** Reach this number on `metric` to earn it. */
  readonly goal: number;
  /** 1 (common) – 5 (legendary). The rarest one earned is shown off by the name. */
  readonly rarity: 1 | 2 | 3 | 4 | 5;
}

export const COLLECTIBLES: readonly Collectible[] = [
  // Squishies — chores finished
  { id: "donut", name: "Donut Squishy", emoji: "🍩", metric: "chores", goal: 1, rarity: 1 },
  { id: "cupcake", name: "Cupcake Squishy", emoji: "🧁", metric: "chores", goal: 10, rarity: 2 },
  { id: "strawberry", name: "Strawberry Squishy", emoji: "🍓", metric: "chores", goal: 25, rarity: 3 },
  { id: "octopus", name: "Octopus Squishy", emoji: "🐙", metric: "chores", goal: 50, rarity: 4 },
  { id: "whale", name: "Whale Squishy", emoji: "🐳", metric: "chores", goal: 100, rarity: 5 },
  // Charms — days in a row
  { id: "clover", name: "Lucky Clover", emoji: "🍀", metric: "streak", goal: 3, rarity: 1 },
  { id: "rainbow", name: "Rainbow", emoji: "🌈", metric: "streak", goal: 7, rarity: 2 },
  { id: "lightning", name: "Lightning Bolt", emoji: "⚡", metric: "streak", goal: 14, rarity: 3 },
  { id: "superstar", name: "Superstar", emoji: "🌟", metric: "streak", goal: 30, rarity: 4 },
  // Gems and treasures — XP earned
  { id: "pearl", name: "Pearl Shell", emoji: "🐚", metric: "xp", goal: 100, rarity: 1 },
  { id: "crystal", name: "Crystal Ball", emoji: "🔮", metric: "xp", goal: 500, rarity: 2 },
  { id: "diamond", name: "Diamond", emoji: "💎", metric: "xp", goal: 1000, rarity: 3 },
  { id: "crown", name: "Royal Crown", emoji: "👑", metric: "xp", goal: 2500, rarity: 4 },
  { id: "trophy", name: "Golden Trophy", emoji: "🏆", metric: "xp", goal: 5000, rarity: 5 },
  // Coins and rewards
  { id: "gift", name: "Gift Box", emoji: "🎁", metric: "rewards", goal: 1, rarity: 1 },
  { id: "piggy", name: "Piggy Bank", emoji: "🐷", metric: "coins", goal: 100, rarity: 2 },
];
