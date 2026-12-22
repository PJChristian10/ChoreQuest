import type { Player } from "../models/player.js";
import type { Quest, QuestClaim } from "../models/quest.js";
import type { Reward, RewardRedemption } from "../models/reward.js";
import type { ParentConfig, ParentSession } from "../models/auth.js";

// ---------------------------------------------------------------------------
// GameState
// ---------------------------------------------------------------------------

export interface GameState {
  readonly players: readonly Player[];
  readonly quests: readonly Quest[];
  readonly claims: readonly QuestClaim[];
  readonly rewards: readonly Reward[];
  readonly redemptions: readonly RewardRedemption[];
  readonly parentConfig: ParentConfig | null;
  readonly parentSession: ParentSession | null;
}

// ---------------------------------------------------------------------------
// GameAction — discriminated union
// ---------------------------------------------------------------------------

export type GameAction =
  | { readonly type: "LOAD_STATE"; readonly payload: GameState }
  | { readonly type: "CLAIM_QUEST"; readonly questId: string; readonly playerId: string; readonly now: Date }
  | { readonly type: "APPROVE_QUEST"; readonly claimId: string; readonly now: Date }
  | { readonly type: "DENY_QUEST"; readonly claimId: string; readonly now: Date }
  | { readonly type: "REDEEM_REWARD"; readonly rewardId: string; readonly playerId: string; readonly now: Date }
  | { readonly type: "FULFILL_REDEMPTION"; readonly redemptionId: string; readonly now: Date }
  // Parent's manual coin adjustment. Carries a delta, not a total, so it
  // syncs as an atomic increment and can't overwrite another device's change.
  | { readonly type: "ADJUST_COINS"; readonly playerId: string; readonly delta: number; readonly now: Date }
  | { readonly type: "SET_PARENT_SESSION"; readonly session: ParentSession | null }
  | { readonly type: "TOUCH_SESSION"; readonly now: Date }
  | { readonly type: "END_SESSION" }
  | { readonly type: "SET_PARENT_CONFIG"; readonly config: ParentConfig; readonly now: Date }
  | { readonly type: "ADD_PLAYER"; readonly player: Player }
  | { readonly type: "ADD_QUEST"; readonly quest: Quest }
  | { readonly type: "UPDATE_QUEST"; readonly quest: Quest }
  | { readonly type: "DELETE_QUEST"; readonly questId: string }
  | { readonly type: "ADD_REWARD"; readonly reward: Reward }
  | { readonly type: "DELETE_REWARD"; readonly rewardId: string }
  | { readonly type: "UPDATE_PLAYER"; readonly player: Player }
  /** A child picks their own avatar. Unguarded, and touches nothing but the avatar. */
  | { readonly type: "SET_PLAYER_AVATAR"; readonly playerId: string; readonly avatar: string }
  | { readonly type: "DELETE_PLAYER"; readonly playerId: string; readonly now: Date }
  | { readonly type: "ADD_QUESTS_BATCH"; readonly payload: { readonly quests: readonly Quest[] } }
  | { readonly type: "ADD_REWARDS_BATCH"; readonly payload: { readonly rewards: readonly Reward[] } }
  // Deliberately unguarded (there is no session yet — verifying the PIN is
  // what creates one) and deliberately carries only these two primitives,
  // never a whole ParentConfig — that would let an unguarded action overwrite
  // hashedPin. success/now come from the caller, which has already awaited
  // the async bcrypt.compare (reducers must stay synchronous).
  | { readonly type: "RECORD_PIN_ATTEMPT"; readonly success: boolean; readonly now: Date };
