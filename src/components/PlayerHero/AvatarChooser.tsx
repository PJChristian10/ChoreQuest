import { useEffect } from "react";
import { AvatarPicker } from "../AvatarPicker/AvatarPicker.js";
import { AVATAR_OPTIONS, type AvatarKey } from "../../utils/avatarUtils.js";
import styles from "./AvatarChooser.module.css";

interface AvatarChooserProps {
  readonly playerName: string;
  readonly current: string | undefined;
  readonly onChoose: (key: AvatarKey) => void;
  readonly onClose: () => void;
}

function asAvatarKey(value: string | undefined): AvatarKey | null {
  const match = AVATAR_OPTIONS.find((o) => o.key === value);
  return match === undefined ? null : match.key;
}

/** Full-screen overlay where a child taps a new avatar. Choosing closes it. */
export function AvatarChooser({ playerName, current, onChoose, onClose }: AvatarChooserProps): React.JSX.Element {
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
          <AvatarPicker
            selected={asAvatarKey(current)}
            onSelect={(key) => {
              onChoose(key);
              onClose();
            }}
          />
        </div>
        <button type="button" className={styles.closeButton} onClick={onClose}>
          Keep this one
        </button>
      </div>
    </div>
  );
}
