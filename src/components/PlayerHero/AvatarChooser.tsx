import { useEffect } from "react";
import { Lock } from "lucide-react";
import { AvatarPicker } from "../AvatarPicker/AvatarPicker.js";
import { AVATAR_OPTIONS, LEGENDARY_AVATARS, type AvatarKey } from "../../utils/avatarUtils.js";
import styles from "./AvatarChooser.module.css";

interface AvatarChooserProps {
  readonly playerName: string;
  readonly current: string | undefined;
  /** The child's level: legendary heroes at or below it are unlocked. */
  readonly level: number;
  readonly onChoose: (key: string) => void;
  readonly onClose: () => void;
}

function asAvatarKey(value: string | undefined): AvatarKey | null {
  const match = AVATAR_OPTIONS.find((o) => o.key === value);
  return match === undefined ? null : match.key;
}

/** Full-screen overlay where a child taps a new avatar. Choosing closes it. */
export function AvatarChooser({ playerName, current, level, onChoose, onClose }: AvatarChooserProps): React.JSX.Element {
  const choose = (key: string) => {
    onChoose(key);
    onClose();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className={styles.overlay}
      role="dialog"
      aria-modal="true"
      aria-label={`Pick ${playerName}'s avatar`}
      onClick={onClose}
    >
      <div className={styles.panel} onClick={(e) => e.stopPropagation()}>
        <h2 className={styles.heading}>Pick your hero!</h2>
        <div className={styles.grid}>
          <AvatarPicker selected={asAvatarKey(current)} onSelect={(key: AvatarKey) => choose(key)} />
        </div>

        <h3 className={styles.subheading}>Legendary heroes · unlock one every level</h3>
        <div className={styles.legendaryGrid} role="radiogroup" aria-label="Legendary heroes">
          {LEGENDARY_AVATARS.map((hero) => {
            const unlocked = level >= hero.level;
            const selected = current === hero.key;
            return (
              <button
                key={hero.key}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={unlocked ? `${hero.emoji} ${hero.name}` : `${hero.name}, unlocks at level ${hero.level}`}
                disabled={!unlocked}
                className={[
                  styles.legendaryButton,
                  unlocked ? styles.unlocked : styles.locked,
                  selected ? styles.selected : "",
                ].filter(Boolean).join(" ")}
                onClick={() => choose(hero.key)}
              >
                <span className={styles.legendaryEmoji} aria-hidden="true">{hero.emoji}</span>
                {!unlocked && (
                  <span className={styles.lockTag} aria-hidden="true">
                    <Lock size={10} /> Lv {hero.level}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <button type="button" className={styles.closeButton} onClick={onClose}>
          Keep this one
        </button>
      </div>
    </div>
  );
}
