import { useState, useCallback } from "react";
import { signInWithGoogle, signInAnonymously } from "../../services/authEmailService.js";
import styles from "./AuthGate.module.css";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface AuthGateProps {
  /** No-op for Google OAuth — onAuthStateChange drives the flow. Kept for API
   *  compatibility with SetupWizard. */
  readonly onAuthenticated: () => void;
  /** Called just before this device signs in anonymously to join a family by code. */
  readonly onJoinWithCode?: () => void;
}

// ---------------------------------------------------------------------------
// AuthGate
// ---------------------------------------------------------------------------

export function AuthGate({ onAuthenticated: _, onJoinWithCode }: AuthGateProps): React.JSX.Element {
  const [status, setStatus] = useState<"idle" | "redirecting" | "joining" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleGoogleSignIn = useCallback(async () => {
    setStatus("redirecting");
    setErrorMessage(null);
    try {
      await signInWithGoogle();
      // Browser will redirect to Google — execution stops here on success.
    } catch (err) {
      setStatus("error");
      setErrorMessage(
        err instanceof Error ? err.message : "Could not reach Google sign-in. Please try again."
      );
    }
  }, []);

  // A kid's tablet or the kiosk joins with a code from a parent's device, so
  // nobody's Google account has to be signed in on it.
  const handleJoinWithCode = useCallback(async () => {
    setStatus("joining");
    setErrorMessage(null);
    onJoinWithCode?.();
    try {
      await signInAnonymously();
      // onAuthStateChange lifts this gate; the wizard is already on the join step.
    } catch (err) {
      setStatus("error");
      setErrorMessage(
        err instanceof Error ? err.message : "Could not connect this device. Please try again."
      );
    }
  }, [onJoinWithCode]);

  const busy = status === "redirecting" || status === "joining";

  return (
    <div className={styles.screen} role="main">
      <div className={styles.card}>
        <h1 className={styles.heading}>Welcome to ChoreQuest</h1>
        <p className={styles.subheading}>
          Parents: sign in with your Google account to set up or restore your family.
        </p>

        {errorMessage && (
          <p role="alert" className={styles.errorMessage}>
            {errorMessage}
          </p>
        )}

        <button
          className={styles.googleButton}
          onClick={handleGoogleSignIn}
          disabled={busy}
          aria-busy={status === "redirecting"}
          aria-label={status === "redirecting" ? "Redirecting…" : "Sign in with Google"}
        >
          <GoogleIcon />
          {status === "redirecting" ? "Redirecting…" : "Sign in with Google"}
        </button>

        {onJoinWithCode !== undefined && (
          <>
            <div className={styles.divider} aria-hidden="true">
              <span>or</span>
            </div>
            <button
              className={styles.joinButton}
              onClick={handleJoinWithCode}
              disabled={busy}
              aria-busy={status === "joining"}
            >
              {status === "joining" ? "Connecting…" : "Join a family with a sync code"}
            </button>
            <p className={styles.joinHint}>
              For a kid&apos;s tablet or the kiosk. No account needed: get a code from{" "}
              <strong>Parent → Settings</strong> on a signed-in device.
            </p>
          </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Google icon (inline SVG — no external dependency)
// ---------------------------------------------------------------------------

function GoogleIcon(): React.JSX.Element {
  return (
    <svg
      className={styles.googleIcon}
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 48 48"
      aria-hidden="true"
      focusable="false"
    >
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
    </svg>
  );
}
