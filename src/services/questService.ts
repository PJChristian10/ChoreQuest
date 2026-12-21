import type { Quest, QuestClaim } from "../models/quest.js";
import type { Player } from "../models/player.js";

// ---------------------------------------------------------------------------
// Level thresholds — index N corresponds to level N+1
// ---------------------------------------------------------------------------

const LEVEL_XP_THRESHOLDS: readonly number[] = [
  0,    // Level 1  — Apprentice
  100,  // Level 2  — Squire
  250,  // Level 3  — Scout
  500,  // Level 4  — Ranger
  900,  // Level 5  — Knight
  1400, // Level 6  — Champion
  2000, // Level 7  — Guardian
  2800, // Level 8  — Warlord
  3800, // Level 9  — Legend
  5000, // Level 10 — Grand Master
] as const;

const MAX_LEVEL = LEVEL_XP_THRESHOLDS.length;

// ---------------------------------------------------------------------------
// Public result types
// ---------------------------------------------------------------------------

export interface ClaimQuestResult {
  readonly claim: QuestClaim;
}

export interface ApproveQuestResult {
  readonly player: Player;
  /** One-time and bonus quests come back with isActive: false. */
  readonly quest: Quest;
  /** Updated claim with xpAwarded, coinsAwarded, and resolvedAt snapshots. (PRD §7.1) */
  readonly claim: QuestClaim;
}

export interface DenyQuestResult {
  readonly claim: QuestClaim;
}

// ---------------------------------------------------------------------------
// calculateLevel — pure function, no side effects
// ---------------------------------------------------------------------------

export function calculateLevel(xp: number): number {
  if (xp < 0) return 1;

  let level = 1;
  for (let i = 1; i < LEVEL_XP_THRESHOLDS.length; i++) {
    const threshold = LEVEL_XP_THRESHOLDS[i];
    if (threshold !== undefined && xp >= threshold) {
      level = i + 1;
    } else {
      break;
    }
  }
  return Math.min(level, MAX_LEVEL);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** UTC "YYYY-MM-DD" — matches streakService / lastActivityDate. */
function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** UTC midnight of the Sunday that starts `date`'s week (matches RESET_WEEKLY). */
function utcWeekStart(date: Date): number {
  const midnight = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  return midnight - date.getUTCDay() * MS_PER_DAY;
}

// ---------------------------------------------------------------------------
// Claim period rules
//
// Quest progress is tracked per player through QuestClaim.status — a Quest has
// no status of its own, so several children can work on the same quest.
// ---------------------------------------------------------------------------

/**
 * Whether `claim` still counts for `quest` at `now`:
 * - pending claims always count (waiting on a parent)
 * - daily quests: approved/denied claims count on the same UTC day
 * - weekly quests: approved/denied claims count in the same Sunday-based week
 * - one-time / bonus quests: approved/denied claims count forever
 */
export function isClaimCurrent(claim: QuestClaim, quest: Quest, now: Date): boolean {
  if (claim.status === "pending") return true;
  const at = claim.resolvedAt ?? claim.claimedAt;
  switch (quest.recurrence) {
    case "daily":
      return utcDay(at) === utcDay(now);
    case "weekly":
      return utcWeekStart(at) === utcWeekStart(now);
    default:
      return true;
  }
}

/**
 * The most recent claim by `playerId` on `quest` that is still current at
 * `now`, or null. Drives the card status on the Quest Board.
 */
export function findActiveClaim(
  claims: readonly QuestClaim[],
  quest: Quest,
  playerId: string,
  now: Date
): QuestClaim | null {
  let latest: QuestClaim | null = null;
  for (const c of claims) {
    if (c.questId !== quest.id || c.playerId !== playerId) continue;
    if (latest === null || c.claimedAt.getTime() > latest.claimedAt.getTime()) latest = c;
  }
  return latest !== null && isClaimCurrent(latest, quest, now) ? latest : null;
}

// ---------------------------------------------------------------------------
// claimQuest
// ---------------------------------------------------------------------------

export function claimQuest(
  quest: Quest,
  player: Player,
  claims: readonly QuestClaim[],
  now: Date
): ClaimQuestResult {
  if (quest.isActive === false) {
    throw new Error(
      `Quest "${quest.id}" cannot be claimed: quest is not active.`
    );
  }

  const active = findActiveClaim(claims, quest, player.id, now);
  if (active !== null && active.status !== "denied") {
    throw new Error(
      `Quest "${quest.id}" cannot be claimed by player "${player.id}": existing claim "${active.id}" is ${active.status}.`
    );
  }

  const claim: QuestClaim = {
    id: generateId(),
    questId: quest.id,
    playerId: player.id,
    status: "pending",
    claimedAt: now,
    resolvedAt: null,
    resolvedBy: null,
    xpAwarded: 0,
    coinsAwarded: 0,
  };

  return { claim };
}

// ---------------------------------------------------------------------------
// approveQuest
// ---------------------------------------------------------------------------

export function approveQuest(
  claim: QuestClaim,
  quest: Quest,
  player: Player,
  now: Date
): ApproveQuestResult {
  if (claim.status !== "pending") {
    throw new Error(
      `Claim "${claim.id}" cannot be approved: current status is "${claim.status}". Only "pending" claims can be approved.`
    );
  }

  if (claim.questId !== quest.id) {
    throw new Error(
      `Claim "${claim.id}" references quest "${claim.questId}" but the provided quest id is "${quest.id}".`
    );
  }

  if (claim.playerId !== player.id) {
    throw new Error(
      `Claim "${claim.id}" belongs to player "${claim.playerId}" but the provided player id is "${player.id}". Rewards must go to the claiming player.`
    );
  }

  const newXp = player.xp + quest.xpReward;
  const newLifetimeXP = player.lifetimeXP + quest.xpReward;

  const updatedPlayer: Player = {
    ...player,
    xp: newXp,
    lifetimeXP: newLifetimeXP,
    coins: player.coins + quest.coinReward,
    lifetimeCoins: player.lifetimeCoins + quest.coinReward,
    // Level is driven by lifetimeXP, which never decreases.
    level: calculateLevel(newLifetimeXP),
  };

  const isRecurring = quest.recurrence === "daily" || quest.recurrence === "weekly";
  const updatedQuest: Quest = isRecurring ? quest : { ...quest, isActive: false };

  const updatedClaim: QuestClaim = {
    ...claim,
    status: "approved",
    xpAwarded: quest.xpReward,
    coinsAwarded: quest.coinReward,
    resolvedAt: now,
  };

  return { player: updatedPlayer, quest: updatedQuest, claim: updatedClaim };
}

// ---------------------------------------------------------------------------
// denyQuest
// ---------------------------------------------------------------------------

export function denyQuest(claim: QuestClaim, now: Date): DenyQuestResult {
  if (claim.status !== "pending") {
    throw new Error(
      `Claim "${claim.id}" cannot be denied: current status is "${claim.status}". Only "pending" claims can be denied.`
    );
  }

  return { claim: { ...claim, status: "denied", resolvedAt: now } };
}
