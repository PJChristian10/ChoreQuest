import { useGameState, useGameDispatch } from "../../../../state/GameContext.js";
import { isSessionActive } from "../../../../services/authService.js";
import type { GameAction } from "../../../../state/types.js";
import { getAvatarEmoji } from "../../../../utils/avatarUtils.js";
import { familyDayLabel } from "../../../../utils/familyTime.js";
import styles from "./PendingApprovalsTab.module.css";

interface PendingApprovalsTabProps {
  onSessionExpired: () => void;
}

export function PendingApprovalsTab({ onSessionExpired }: PendingApprovalsTabProps): React.JSX.Element {
  const state = useGameState();
  const dispatch = useGameDispatch();

  function guardedDispatch(action: GameAction) {
    if (!state.parentSession || !isSessionActive(state.parentSession, new Date())) {
      onSessionExpired();
      return;
    }
    dispatch(action);
  }

  const now = new Date();

  // Oldest first, so children who asked first are approved first. Each shows
  // the day the chore was done: approving yesterday's claim credits yesterday.
  const pendingItems = state.claims
    .filter((c) => c.status === "pending")
    .slice()
    .sort((a, b) => a.claimedAt.getTime() - b.claimedAt.getTime())
    .flatMap((claim) => {
      const quest = state.quests.find((q) => q.id === claim.questId);
      const player = state.players.find((p) => p.id === claim.playerId);
      return quest !== undefined && player !== undefined ? [{ quest, claim, player }] : [];
    });

  if (pendingItems.length === 0) {
    return (
      <div className={styles.container}>
        <h2 className={styles.heading}>Pending Approvals</h2>
        <p data-testid="empty-approvals" className={styles.emptyState}>
          No pending approvals
        </p>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <h2 className={styles.heading}>Pending Approvals</h2>
      <ul className={styles.approvalList}>
        {pendingItems.map(({ quest, claim, player }) => (
          <li
            key={claim.id}
            data-testid="pending-approval-item"
            className={styles.approvalItem}
          >
            <div className={styles.itemHeader}>
              <span>{getAvatarEmoji(player.avatar ?? "")}</span>
              <span className={styles.playerName}>{player.name}</span>
            </div>

            <span className={styles.questTitle}>{quest.title}</span>
            <span className={styles.claimDay} data-testid="claim-day">
              {familyDayLabel(claim.claimedAt, now)}
            </span>

            <div className={styles.rewards}>
              <span className={styles.rewardBadge}>{quest.xpReward} XP</span>
              <span className={styles.rewardBadge}>{quest.coinReward} coins</span>
            </div>

            <div className={styles.actions}>
              <button
                aria-label={`Approve ${quest.title} for ${player.name}`}
                className={styles.approveButton}
                onClick={() =>
                  guardedDispatch({
                    type: "APPROVE_QUEST",
                    claimId: claim.id,
                    now: new Date(),
                  })
                }
              >
                Approve
              </button>

              <button
                aria-label={`Deny ${quest.title} for ${player.name}`}
                className={styles.denyButton}
                onClick={() =>
                  guardedDispatch({
                    type: "DENY_QUEST",
                    claimId: claim.id,
                    now: new Date(),
                  })
                }
              >
                Deny
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
