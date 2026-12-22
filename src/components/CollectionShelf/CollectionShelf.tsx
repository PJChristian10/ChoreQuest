import { useEffect } from "react";
import {
  collectibleGoalText,
  type CollectionEntry,
} from "../../services/collectionService.js";
import styles from "./CollectionShelf.module.css";

interface CollectionShelfProps {
  readonly playerName: string;
  readonly entries: readonly CollectionEntry[];
  readonly onClose: () => void;
}

const RARITY_CLASS = ["", styles.rarity1, styles.rarity2, styles.rarity3, styles.rarity4, styles.rarity5];

/** A child's shelf of squishies and gems: earned ones shine, the rest are mystery boxes with a goal. */
export function CollectionShelf({ playerName, entries, onClose }: CollectionShelfProps): React.JSX.Element {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const earnedCount = entries.filter((e) => e.earned).length;

  return (
    <div
      className={styles.overlay}
      role="dialog"
      aria-modal="true"
      aria-label={`${playerName}'s collection`}
      onClick={onClose}
    >
      <div className={styles.panel} onClick={(e) => e.stopPropagation()}>
        <div className={styles.header}>
          <h2 className={styles.heading}>{playerName}&apos;s Collection</h2>
          <span className={styles.count}>
            {earnedCount} of {entries.length} collected
          </span>
        </div>

        <ul className={styles.shelf} aria-label="Collectibles">
          {entries.map(({ collectible, earned, progress }) => {
            const goal = collectibleGoalText(collectible);
            return (
              <li
                key={collectible.id}
                className={[styles.item, earned ? styles.earned : styles.mystery, RARITY_CLASS[collectible.rarity]]
                  .filter(Boolean)
                  .join(" ")}
                aria-label={earned ? `${collectible.name}, collected` : `Mystery prize: ${goal}`}
              >
                <span className={styles.emoji} aria-hidden="true">
                  {earned ? collectible.emoji : "❓"}
                </span>
                <span className={styles.name}>{earned ? collectible.name : goal}</span>
                {!earned && (
                  <span className={styles.progressTrack} aria-hidden="true">
                    <span
                      className={styles.progressFill}
                      style={{ width: `${(progress / collectible.goal) * 100}%` }}
                    />
                  </span>
                )}
              </li>
            );
          })}
        </ul>

        <button type="button" className={styles.closeButton} onClick={onClose}>
          Back to quests
        </button>
      </div>
    </div>
  );
}
