import {
  createContext,
  useContext,
  useReducer,
  useEffect,
  useState,
  useRef,
  useCallback,
  type ReactNode,
  type Dispatch,
} from "react";
import type { GameState, GameAction } from "./types.js";
import { gameReducer } from "./reducer.js";
import { saveState, loadState, loadFamilyId, clearFamilyId } from "./localStorage.js";
import { SEED_STATE } from "./seed.js";
import {
  loadFromSupabase,
  syncAction,
  pushMigration,
  subscribeToFamily,
} from "./syncService.js";
import { getSupabaseClient } from "../lib/supabaseClient.js";

// ---------------------------------------------------------------------------
// Contexts + Auth status
// ---------------------------------------------------------------------------

/**
 * Reflects the state of the Supabase session after the auth init effect runs.
 *
 * - "loading"         — init effect has not yet completed
 * - "authenticated"   — email-verified user session active
 * - "anonymous"       — legacy anonymous session active (backward compat)
 * - "unauthenticated" — no session; AuthGate should be shown if no local data
 */
export type AuthStatus =
  | "loading"
  | "authenticated"
  | "anonymous"
  | "unauthenticated";

const GameStateContext = createContext<GameState | null>(null);
const GameDispatchContext = createContext<Dispatch<GameAction> | null>(null);
const SaveStatusContext = createContext<boolean>(false);
const AuthStatusContext = createContext<AuthStatus>("loading");

// ---------------------------------------------------------------------------
// GameProvider
// ---------------------------------------------------------------------------

interface GameProviderProps {
  readonly children: ReactNode;
  /** Inject a starting state — used in tests to bypass localStorage. */
  readonly initialState?: GameState;
  /** Skip all Supabase and localStorage I/O — used in tests. Default false. */
  readonly skipSync?: boolean;
}

export function GameProvider({ children, initialState, skipSync: skipSyncProp = false }: GameProviderProps): React.JSX.Element {
  const skipSync = skipSyncProp;

  const startingState: GameState = (() => {
    if (initialState !== undefined) return initialState;
    const persisted = loadState();
    return persisted ?? SEED_STATE;
  })();

  const [state, baseDispatch] = useReducer(gameReducer, startingState);
  const [saveFailed, setSaveFailed] = useState(false);
  const [authStatus, setAuthStatus] = useState<AuthStatus>("loading");

  // familyId drives the realtime subscription effect; set once after auth.
  const [familyId, setFamilyId] = useState<string | null>(null);

  // Refs used inside the stable `dispatch` callback so it never needs to be
  // recreated when familyId or state change.
  const stateRef = useRef<GameState>(startingState);
  const familyIdRef = useRef<string | null>(null);
  // Prevents echoing remote LOAD_STATE actions back to Supabase.
  const isRemoteRef = useRef(false);

  // Keep refs in sync with the latest values on every render.
  stateRef.current = state;
  familyIdRef.current = familyId;

  // ── Wrapped dispatch ────────────────────────────────────────────────────
  // Stable reference (no deps) — safe to pass through context without
  // triggering extra re-renders in consumers.
  const dispatch = useCallback(
    (action: GameAction) => {
      // Compute next state synchronously (pure reducer — cheap).
      const nextState = gameReducer(stateRef.current, action);
      baseDispatch(action);

      // Skip Supabase sync in test mode or for remote-triggered LOAD_STATE.
      if (!skipSync && familyIdRef.current !== null && !isRemoteRef.current) {
        void syncAction(action, nextState, familyIdRef.current).catch(() => {});
      }
    },
    [skipSync] // skipSync is constant after mount
  );

  // ── localStorage — write on every state change (offline fallback) ────────
  useEffect(() => {
    if (skipSync) return;
    const ok = saveState(state);
    setSaveFailed(!ok);
  }, [state, skipSync]);

  // ── Supabase auth subscription + initial state load ─────────────────────
  // onAuthStateChange fires on mount (INITIAL_SESSION) and whenever the
  // session changes — including after OTP verification (SIGNED_IN). This
  // lets the SetupWizard flow directly into the app without a page reload.
  useEffect(() => {
    if (skipSync) {
      setAuthStatus("authenticated"); // test mode — treat as authenticated
      return;
    }
    const client = getSupabaseClient();
    if (!client) {
      setAuthStatus("unauthenticated"); // offline mode — no Supabase
      return;
    }

    const { data: { subscription } } = client.auth.onAuthStateChange(
      (event, session) => {
        // Session ended or no session on initial load.
        if (!session?.user || event === "SIGNED_OUT") {
          setAuthStatus("unauthenticated");
          setFamilyId(null);
          familyIdRef.current = null;
          return;
        }

        // Token refresh keeps the same session — no data reload needed.
        if (event === "TOKEN_REFRESHED") return;

        // INITIAL_SESSION (with user) or SIGNED_IN (OTP verified / new login).
        void (async () => {
          try {
            const sessionUser = session.user;
            const isAnon =
              (sessionUser as unknown as { is_anonymous?: boolean }).is_anonymous ??
              false;
            setAuthStatus(isAnon ? "anonymous" : "authenticated");
            const uid = sessionUser.id;

            // If a family_id override is stored (device 2 joined via sync code),
            // use that instead of auth.uid() so all queries target the right family.
            const overrideId = loadFamilyId();
            const effectiveFamilyId = overrideId ?? uid;

            // Surface the familyId to the realtime subscription effect.
            setFamilyId(effectiveFamilyId);
            familyIdRef.current = effectiveFamilyId;

            // Try to load canonical state from Supabase.
            const { state: remoteState, hadError } = await loadFromSupabase(effectiveFamilyId);

            if (remoteState !== null) {
              // Supabase has data — it is the source of truth.
              isRemoteRef.current = true;
              baseDispatch({ type: "LOAD_STATE", payload: remoteState });
              isRemoteRef.current = false;
              saveState(remoteState); // keep localStorage in sync
            } else if (hadError && overrideId) {
              // A real fetch error (not "family is legitimately empty") on a
              // device using a joined-family override suggests membership was
              // revoked or the code was bad. Clear it so the device falls back
              // to its own family instead of looping on an empty app.
              clearFamilyId();
            } else {
              // No Supabase data yet. If localStorage has data, migrate it up.
              // Skip migration on device 2 (override set) — data lives in the
              // original family's rows and loads via loadFromSupabase above.
              const local = stateRef.current;
              const hasData =
                local.players.length > 0 ||
                local.quests.length > 0 ||
                local.parentConfig !== null;
              if (hasData && !overrideId) {
                await pushMigration(local, effectiveFamilyId);
              }
            }
          } catch (err) {
            // Supabase unreachable — the app continues on localStorage alone.
            console.error("[ChoreQuest:GameContext] Supabase init/migration failed:", err);
          }
        })();
      }
    );

    return () => subscription.unsubscribe();
  }, [skipSync]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Realtime subscription ────────────────────────────────────────────────
  useEffect(() => {
    if (!familyId || skipSync) return;

    const channel = subscribeToFamily(familyId, () => {
      void loadFromSupabase(familyId)
        .then(({ state: remoteState }) => {
          if (!remoteState) return;
          isRemoteRef.current = true;
          baseDispatch({ type: "LOAD_STATE", payload: remoteState });
          isRemoteRef.current = false;
        })
        .catch(() => {});
    });

    return () => {
      void getSupabaseClient()?.removeChannel(channel);
    };
  }, [familyId, skipSync]);

  return (
    <AuthStatusContext.Provider value={authStatus}>
      <GameStateContext.Provider value={state}>
        <GameDispatchContext.Provider value={dispatch}>
          <SaveStatusContext.Provider value={saveFailed}>
            {children}
          </SaveStatusContext.Provider>
        </GameDispatchContext.Provider>
      </GameStateContext.Provider>
    </AuthStatusContext.Provider>
  );
}

// ---------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------

export function useGameState(): GameState {
  const ctx = useContext(GameStateContext);
  if (ctx === null) {
    throw new Error(
      "useGameState must be used within a <GameProvider>. " +
        "Ensure the component tree is wrapped with <GameProvider>."
    );
  }
  return ctx;
}

export function useGameDispatch(): Dispatch<GameAction> {
  const ctx = useContext(GameDispatchContext);
  if (ctx === null) {
    throw new Error(
      "useGameDispatch must be used within a <GameProvider>. " +
        "Ensure the component tree is wrapped with <GameProvider>."
    );
  }
  return ctx;
}

/** Returns true when the most recent localStorage write failed (e.g. storage full). */
export function useSaveFailed(): boolean {
  return useContext(SaveStatusContext);
}

/** Returns the current Supabase auth status. */
export function useAuthStatus(): AuthStatus {
  return useContext(AuthStatusContext);
}
