import { useState, useRef, useCallback, useEffect } from "react";
import { useGameState, useGameDispatch } from "../../state/GameContext.js";
import { isPinLockedOut } from "../../services/authService.js";
import { PinDots } from "../PinDots/PinDots.js";
import { NumPad } from "../NumPad/NumPad.js";
import styles from "./ParentPinEntry.module.css";

const PIN_LENGTH = 4;
const SUCCESS_DELAY_MS = 500;
const ERROR_RESET_MS = 600;

interface ParentPinEntryProps {
  onSuccess: () => void;
  onCancel: () => void;
  /** Takes the raw 4-digit PIN string and returns whether it matches. */
  verifyPin: (pin: string) => Promise<boolean>;
  /** Injectable clock for tests; defaults to the real wall clock. */
  nowFn?: () => number;
}

type EntryStatus = "idle" | "verifying" | "error" | "success";

function formatCountdown(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function ParentPinEntry({
  onSuccess,
  onCancel,
  verifyPin,
  nowFn = Date.now,
}: ParentPinEntryProps): React.JSX.Element {
  const state = useGameState();
  const dispatch = useGameDispatch();
  const parentConfig = state.parentConfig;

  const [digits, setDigits] = useState<string[]>([]);
  const [status, setStatus] = useState<EntryStatus>("idle");
  const [countdownDisplay, setCountdownDisplay] = useState<string>("");
  // Forces a re-render each second while locked out, so `isLockedOut` below
  // (derived from parentConfig.lockedUntil, not local state) is re-evaluated
  // against the current clock and flips back to false once it elapses.
  const [, forceTick] = useState(0);

  const statusRef = useRef<EntryStatus>("idle");

  const lockedUntil = parentConfig?.lockedUntil;
  const isLockedOut =
    parentConfig !== null && isPinLockedOut(parentConfig, new Date(nowFn()));

  useEffect(() => {
    if (!isLockedOut || lockedUntil === undefined) return;

    const update = () => {
      const remaining = lockedUntil.getTime() - nowFn();
      if (remaining <= 0) {
        forceTick((t) => t + 1);
        setCountdownDisplay("");
      } else {
        setCountdownDisplay(formatCountdown(remaining));
      }
    };

    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [isLockedOut, lockedUntil, nowFn]);

  const isDisabled =
    isLockedOut ||
    statusRef.current === "verifying" ||
    statusRef.current === "success" ||
    statusRef.current === "error";

  const handleDigit = useCallback(
    (digit: string) => {
      if (statusRef.current !== "idle") return;
      if (parentConfig !== null && isPinLockedOut(parentConfig, new Date(nowFn()))) return;

      setDigits((prev) => {
        const newDigits = [...prev, digit];

        if (newDigits.length === PIN_LENGTH) {
          statusRef.current = "verifying";
          setStatus("verifying");

          const pin = newDigits.join("");
          verifyPin(pin).then((correct) => {
            dispatch({ type: "RECORD_PIN_ATTEMPT", success: correct, now: new Date(nowFn()) });

            if (correct) {
              statusRef.current = "success";
              setStatus("success");
              setTimeout(() => {
                onSuccess();
              }, SUCCESS_DELAY_MS);
            } else {
              statusRef.current = "error";
              setStatus("error");
              setTimeout(() => {
                statusRef.current = "idle";
                setStatus("idle");
                setDigits([]);
              }, ERROR_RESET_MS);
            }
          });
        }

        return newDigits;
      });
    },
    [parentConfig, verifyPin, dispatch, onSuccess, nowFn]
  );

  const handleBackspace = useCallback(() => {
    if (statusRef.current !== "idle") return;
    setDigits((prev) => prev.slice(0, -1));
  }, []);

  const statusMessage =
    status === "error" ? "Wrong PIN, try again" : "Enter parent PIN";

  const dotsStatus: "idle" | "error" | "success" =
    status === "success" ? "success" : status === "error" ? "error" : "idle";

  if (isLockedOut) {
    return (
      <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="Parent PIN locked out">
        <div className={styles.panel}>
          <h2 className={styles.heading}>Parent Access</h2>

          <p className={styles.statusMessage}>
            Too many failed attempts. Try again in{" "}
            <span data-testid="lockout-countdown">{countdownDisplay}</span>
          </p>

          <button
            aria-label="Cancel parent PIN entry"
            className={styles.cancelButton}
            onClick={onCancel}
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="Parent PIN entry">
      <div className={styles.panel}>
        <h2 className={styles.heading}>Parent Access</h2>

        <p aria-live="polite" className={styles.statusMessage}>
          {statusMessage}
        </p>

        <PinDots length={digits.length} status={dotsStatus} />

        <div className={styles.pad}>
          <NumPad
            onDigit={handleDigit}
            onBackspace={handleBackspace}
            disabled={isDisabled}
          />
        </div>

        <button
          aria-label="Cancel parent PIN entry"
          className={styles.cancelButton}
          onClick={onCancel}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
