import { useState } from "react";
import { Pencil } from "lucide-react";
import type { Player } from "../../models/player.js";
import { getLevelTitle, getXpProgress } from "../../utils/playerUtils.js";
import { AVATAR_OPTIONS, LEGENDARY_AVATARS, getAvatarEmoji } from "../../utils/avatarUtils.js";
import type { Collectible } from "../../data/collectibles.js";
import { AvatarChooser } from "./AvatarChooser.js";
import styles from "./PlayerHero.module.css";

interface PlayerHeroProps {
  readonly player: Player;
  readonly onExit?: () => void;
  /** When given, the avatar becomes a button that lets the child pick a new one. */
  readonly onAvatarChange?: (key: string) => void;
  /** The rarest collectible the child has earned, shown beside their name. */
  readonly showcase?: Collectible | null;
}

export function PlayerHero({ player, onExit, onAvatarChange, showcase }: PlayerHeroProps): React.JSX.Element {
  const progress = getXpProgress(player);
  const levelTitle = getLevelTitle(player.level);
  const [choosing, setChoosing] = useState(false);
  const hasAvatar = [...AVATAR_OPTIONS, ...LEGENDARY_AVATARS].some((o) => o.key === player.avatar);
  const avatarFace = hasAvatar
    ? <span className={styles.avatarEmoji}>{getAvatarEmoji(player.avatar ?? "")}</span>
    : (player.name[0]?.toUpperCase() ?? "?");

  return (
    <div className={styles.hero}>
      {onAvatarChange === undefined ? (
        <div className={styles.avatar} aria-label={`${player.name}'s avatar`}>
          {avatarFace}
        </div>
      ) : (
        <button
          type="button"
          className={`${styles.avatar} ${styles.avatarButton}`}
          aria-label={`Change ${player.name}'s avatar`}
          onClick={() => setChoosing(true)}
        >
          {avatarFace}
          <span className={styles.editBadge} aria-hidden="true">
            <Pencil size={12} />
          </span>
        </button>
      )}

      <div className={styles.info}>
        <div className={styles.nameRow}>
          <h2 className={styles.name}>{player.name}</h2>
          {showcase != null && (
            <span className={styles.showcase} title={showcase.name} aria-label={`Showing off: ${showcase.name}`} role="img">
              {showcase.emoji}
            </span>
          )}
        </div>
        <span className={styles.levelTitle}>{levelTitle}</span>

        <div
          role="progressbar"
          aria-label="XP progress"
          aria-valuenow={progress.percent}
          aria-valuemin={0}
          aria-valuemax={100}
          className={styles.xpTrack}
        >
          <div
            className={styles.xpFill}
            style={{ width: `${progress.percent}%` }}
          />
        </div>

        <span className={styles.xpLabel}>
          {progress.isMaxLevel
            ? "MAX LEVEL"
            : `${player.xp} / ${progress.levelEnd} XP`}
        </span>
      </div>

      <div className={styles.stats}>
        <span aria-label={`${player.coins} coins`}>
          {player.coins} 🪙
        </span>
        <span aria-label={`${player.streak} day streak`}>
          {player.streak} 🔥
        </span>
        {player.streak >= 3 && (
          <span role="status" className={styles.onARoll}>
            On a Roll!
          </span>
        )}
      </div>

      {onExit !== undefined && (
        <button
          type="button"
          className={styles.exitButton}
          onClick={onExit}
          aria-label="Exit to home"
        >
          Exit
        </button>
      )}

      {choosing && onAvatarChange !== undefined && (
        <AvatarChooser
          playerName={player.name}
          current={player.avatar}
          level={player.level}
          onChoose={onAvatarChange}
          onClose={() => setChoosing(false)}
        />
      )}
    </div>
  );
}
