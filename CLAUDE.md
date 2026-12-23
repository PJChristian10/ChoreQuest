# ChoreQuest — AI Session Context

## Project Identity
Gamified chore-tracking PWA for families. Children (ages 5–14) complete quests to earn XP and coins; parents approve completions and manage the system. Kiosk-style tablet app locked to landscape orientation.

**Stack:** React 19 · TypeScript 5 · Vite 8 · Vitest 2 · CSS Modules · bcryptjs · lucide-react · Supabase (`@supabase/supabase-js`)
**Backend:** Supabase (Postgres + RLS + Auth + Realtime) is the source of truth when configured; `localStorage` is the offline fallback and is written on every state change. With no `VITE_SUPABASE_*` env vars the app runs fully offline. No router (manual screen switching via `useState`).

---

## File Structure

```
src/
├── App.tsx                    # Root: screen routing via useState<AppScreen>
├── main.tsx                   # Entry point
├── vite-env.d.ts              # Vite client types + ImportMetaEnv (VITE_SUPABASE_*)
├── lib/
│   └── supabaseClient.ts      # getSupabaseClient() singleton — null when env vars unset
├── data/
│   ├── templates.ts           # Quest / reward templates for the setup wizard and dashboard
│   └── collectibles.ts        # Squishies & gems earned at milestones (pure data)
├── models/                    # TypeScript interfaces only — no executable code
│   ├── player.ts
│   ├── quest.ts
│   ├── reward.ts
│   └── auth.ts
├── state/
│   ├── types.ts               # GameState + GameAction discriminated union
│   ├── reducer.ts             # Pure gameReducer + INITIAL_STATE
│   ├── GameContext.tsx        # GameProvider, useGameState, useGameDispatch
│   ├── localStorage.ts        # saveState / loadState with Date revival, family_id override
│   ├── mappers.ts             # Model ↔ Supabase row (snake_case) conversion
│   ├── syncService.ts         # All Supabase table I/O: load, per-action sync, migration, realtime
│   └── seed.ts                # Static default data
├── services/                  # Pure business logic functions
│   ├── authService.ts
│   ├── questService.ts
│   ├── rewardService.ts
│   ├── streakService.ts
│   ├── leaderboardService.ts
│   ├── templateService.ts     # Instantiate quests/rewards from templates
│   ├── collectionService.ts   # Which collectibles a child has earned (derived, never stored)
│   ├── authEmailService.ts    # Supabase Auth: Google OAuth, email OTP, sign-out
│   └── syncCodeService.ts     # 8-char server-issued codes (15 min) to link another device to a family
├── components/
│   └── ComponentName/
│       ├── ComponentName.tsx
│       ├── ComponentName.module.css
│       ├── index.ts           # barrel re-export (optional)
│       └── __tests__/
│           └── ComponentName.test.tsx
├── hooks/
│   ├── useInactivityTimer.ts  # 60s idle → return to kiosk
│   └── useFamilyNow.ts        # current time, refreshed at Eastern midnight
├── utils/
│   ├── avatarUtils.ts         # AVATAR_OPTIONS, LEGENDARY_AVATARS, getAvatarEmoji, canUseAvatar
│   ├── playerUtils.ts
│   ├── familyTime.ts          # FAMILY_TIME_ZONE (America/New_York), familyDay, familyWeekStart
│   ├── questArtUtils.ts       # ART_DEFINITIONS, getQuestArtByKey
│   └── questFilters.ts        # filterQuests, sortQuests, applyFiltersAndSort
├── styles/
│   ├── global.css             # :root tokens + reset + landscape lock
│   └── tokens.module.css      # Same tokens for typed CSS Module imports
└── test/
    ├── setup.ts               # @testing-library/jest-dom/vitest import
    └── fixtures.ts            # make*() factory functions for all models

supabase/
├── schema.sql                 # Full schema + RLS policies (all tables keyed by family_id)
└── migrations/                # Incremental migrations (sync_codes, family_members, sync-code hardening, atomic balances)
```

---

## State Architecture

### GameState (single source of truth)
```ts
interface GameState {
  readonly players: readonly Player[];
  readonly quests: readonly Quest[];
  readonly claims: readonly QuestClaim[];
  readonly rewards: readonly Reward[];
  readonly redemptions: readonly RewardRedemption[];
  readonly parentConfig: ParentConfig | null;
  readonly parentSession: ParentSession | null;
}
```

### State flow
1. `GameProvider` wraps the entire app with `useReducer(gameReducer, startingState)`
2. `useGameState()` / `useGameDispatch()` — the only hooks components use to read/write state
3. Every `dispatch()` call hits `gameReducer` → returns a new `GameState` → auto-saved to `localStorage`
4. `localStorage.ts` handles serialization including Date revival (ISO strings → `Date` objects)
5. `GameProvider`'s wrapped `dispatch` also calls `syncAction(action, nextState, familyId)`, which writes only the rows that action touched. Sync failures are logged and non-fatal.
6. **Balances (XP, coins, streak, stock) are never written from a device's local copy.** `APPROVE_QUEST`, `REDEEM_REWARD` and `ADJUST_COINS` sync through the atomic RPCs `approve_claim`, `redeem_reward` and `adjust_player_coins` (SECURITY INVOKER, so RLS applies). `UPDATE_PLAYER` writes profile columns only. The reducer's result is an optimistic preview; the realtime reload brings in the server's truth.

### Supabase sync
- **Auth → family:** `onAuthStateChange` in `GameProvider` sets `familyId` = the signed-in user's `auth.uid()`, unless a device joined another family via sync code (`loadFamilyId()` override).
- **Initial load:** `loadFromSupabase(familyId)`. Remote data wins (dispatched as `LOAD_STATE`). If the family is empty and local data exists, `pushMigration` uploads it once.
- **Realtime:** `subscribeToFamily` reloads remote state on changes from other devices. Remote `LOAD_STATE` is never echoed back.
- **Auth status:** `useAuthStatus()` → `"loading" | "authenticated" | "anonymous" | "unauthenticated"`. `AuthGate` is the first step of `SetupWizard` when there is no local data. It offers Google sign-in for parents and **Join a family with a sync code** for kids' devices and the kiosk: that signs the device in anonymously (`signInAnonymously`) and opens the join step, so no one's Google account has to be signed in on a child's device.
- Only `lib/supabaseClient.ts`, `state/syncService.ts` and `services/authEmailService.ts` import `@supabase/supabase-js`. Everything else goes through `getSupabaseClient()` or those services.
- Every table has a `family_id` column and RLS policies in `supabase/schema.sql`. Add new tables the same way.

### Screens (AppContent local state)
```
"loading" | "setup" | "reauth-setup" | "kiosk" | "quest-board" | "parent-dashboard"
```
Initial screen determined by: no players + no parentConfig → `"setup"`, no players + parentConfig → `"reauth-setup"`, otherwise → `"kiosk"`.

---

## Key Domain Models

### Player
- `xp` / `lifetimeXP` — `xp` can decrease via future mechanics; `lifetimeXP` never decreases; drives `level`
- `coins` / `lifetimeCoins` — there is no stored weekly total: "coins this week" is derived by `weeklyCoinsByPlayer(claims, now)` from approved claims whose `claimedAt` is in the current Eastern week, so it resets itself at Sunday midnight
- `streak` / `longestStreak` — daily consecutive quest completions; "On a Roll" at streak ≥ 3
- `lastActivityDate` — `"YYYY-MM-DD"` string in the family's time zone (US Eastern), used for streak arithmetic
- `playerPin` — bcrypt hash (optional); absent = no PIN required for that player
- `avatar` — key from `AVATAR_OPTIONS` (e.g. `"cat"`, `"dragon"`)
- `level` — 1–10, calculated from `lifetimeXP` via `calculateLevel()` in `questService.ts`

### Level thresholds (lifetimeXP)
| Level | XP | Title |
|---|---|---|
| 1 | 0 | Apprentice |
| 2 | 100 | Squire |
| 3 | 250 | Scout |
| 4 | 500 | Ranger |
| 5 | 900 | Knight |
| 6 | 1400 | Champion |
| 7 | 2000 | Guardian |
| 8 | 2800 | Warlord |
| 9 | 3800 | Legend |
| 10 | 5000 | Grand Master |

### Quest lifecycle (per player, tracked on `QuestClaim`)
A `Quest` has **no status field**. Progress lives on each child's `QuestClaim.status`, so several children can do the same quest.
```
(no current claim) → claim: pending → approved
                                    → denied  (child may claim again)
```
- `findActiveClaim(claims, quest, playerId, now)` / `isClaimCurrent` in `questService.ts` decide what counts "this period":
  - A claim belongs to the period of its `claimedAt` (when the child did the chore), whatever its status, never `resolvedAt`
  - `daily` → counts for the same **Eastern-time day**, so every daily chore comes back at midnight, even if yesterday's claim is still pending (the parent can still approve it)
  - `weekly` → same **Sunday-based Eastern-time week**
  - `one-time` / `bonus` → forever (and the quest is deactivated on approval)
- Approving credits the streak to `familyDay(claim.claimedAt)`; `updateStreak` ignores days older than `lastActivityDate`
- `useFamilyNow()` (hooks/) re-renders the Quest Board at Eastern midnight; finished chores sort below unfinished ones
- `claimQuest` rejects if the player's current claim is pending or approved; a denied claim can be re-claimed
- `approveQuest` / `denyQuest` require `claim.status === "pending"`
- `isActive: false` hides quest from children
- `difficulty`: `1 | 2 | 3`
- `recurrence`: `"daily" | "weekly" | "one-time" | "bonus"`

### Auth
- Parent PIN: 4 digits, bcrypt-hashed (saltRounds=10 prod, 1 in tests)
- `ParentSession` timeout: **10 minutes** (`SESSION_TIMEOUT_MS`)
- PIN lockout: `MAX_PIN_ATTEMPTS` (5) failures → `ParentConfig.lockedUntil` = now + `PIN_LOCKOUT_DURATION_MS` (5 min). This is persisted, so a reload or a second device can't bypass it. `RECORD_PIN_ATTEMPT` is deliberately unguarded (no session exists yet). `SET_PLAYER_AVATAR` is also unguarded, so a child can pick their own avatar from the Quest Board; it changes only `avatar`, only to a key `canUseAvatar(key, player.level)` allows (any basic avatar, or a legendary one the child has reached the level for), and syncs just that column.
- Family identity: Supabase Auth (Google OAuth primary, email OTP fallback). `auth.uid()` is the `family_id`
- The parent session is per-device and never synced: `LOAD_STATE` keeps the local session when the payload has none, so a realtime reload doesn't log the parent out
- Privileged actions (`APPROVE_QUEST`, `DENY_QUEST`, `DELETE_PLAYER`, etc.) check `isSessionActive(session, new Date())` inside the reducer
- Inactivity timer in UI: **60 seconds** → force return to kiosk screen

### Reward
- `stock: -1` = unlimited
- `isActive: false` hides from shop
- Redemption status: `"pending" | "fulfilled" | "cancelled"`

---

## Services (Pure Functions)

Domain services (`auth`, `quest`, `reward`, `streak`, `leaderboard`, `template`) are pure: they take immutable inputs, plus `now: Date` where time matters, and return new objects. They never mutate arguments or touch global state. `authEmailService` and `syncCodeService` are the exception: they are async I/O wrappers around Supabase.

| Service | Key exports |
|---|---|
| `authService` | `hashPin`, `verifyPin`, `verifyPlayerPin`, `createSession`, `isSessionActive`, `verifyAndRecord`, `recordPinAttempt`, `isPinLockedOut`, `changePin` |
| `questService` | `claimQuest`, `approveQuest`, `denyQuest`, `findActiveClaim`, `isClaimCurrent`, `calculateLevel` |
| `rewardService` | `redeemReward`, `fulfillRedemption` |
| `streakService` | `updateStreak`, `daysBetween`, `isOnARoll` |
| `leaderboardService` | `rankPlayers(players, claims, now)`, `weeklyCoinsByPlayer(claims, now)` |
| `templateService` | `getQuestTemplates`, `getRewardTemplates`, `instantiateSelectedQuests`, `instantiateSelectedRewards` |
| `collectionService` | `collectionStats(player, claims, redemptions)`, `playerCollection`, `showcaseCollectible`, `collectibleGoalText` |
| `authEmailService` | `signInWithGoogle`, `signInAnonymously`, `sendOtp`, `verifyOtp`, `getSessionUser`, `linkEmailToAnonymous`, `signOut` (async, Supabase) |
| `syncCodeService` | `generateSyncCode`, `consumeSyncCode` (async, Supabase) |

Services throw descriptive `Error` objects on invalid input. The reducer catches all service throws silently and returns `state` unchanged.

---

## Design Tokens

Reference via CSS custom properties (available globally from `:root`):

| Token | Value | Usage |
|---|---|---|
| `--color-bg` | `#1B2A4A` | Navy — page background |
| `--color-surface` | `#243558` | Card/panel surface |
| `--color-gold` | `#F0C040` | Accent, titles, badges |
| `--color-amber` | `#E8734A` | Primary action buttons |
| `--color-green` | `#7EC84A` | Success / complete |
| `--color-text` | `#F5F0E8` | Body text |
| `--color-muted` | `#8A9BB5` | Metadata, labels |
| `--color-rare` | `#5AA9F0` | Rare collectibles (blue) |
| `--color-epic` | `#B57CF0` | Epic collectibles (purple) |
| `--font-display` | Cinzel Decorative, serif | Titles, ranks, quest names |
| `--font-body` | Nunito, sans-serif | Body, labels, buttons |
| `--touch-min` | `60px` | Min button size (WCAG + children) |
| `--radius-sm/md/lg` | 6/10/16px | Border radius |
| `--shadow-card` | 0 4px 16px rgba(0,0,0,.35) | Card elevation |
| `--shadow-raised` | 0 8px 24px rgba(0,0,0,.5) | Elevated surfaces |
| `--space-1..10` | 0.25–2.5rem | 4px increments |
| `--text-xs..3xl` | 0.75–1.875rem | Type scale |

**Do not** use raw hex values or pixel numbers in component CSS — always reference tokens.

---

## Component Conventions

- Each component lives in its own folder: `ComponentName/ComponentName.tsx` + `ComponentName.module.css`
- Sub-components co-located in the same folder (e.g. `QuestCard/QuestCardHeader.tsx`)
- Barrel `index.ts` files are pure re-exports — no logic
- Props interfaces are local to the file, named `ComponentNameProps`, use `readonly` fields
- Components consume state via `useGameState()` and dispatch via `useGameDispatch()`
- No component manages global state with local `useState` — route through dispatch
- All buttons/interactive elements must meet `min-height: var(--touch-min)` (60px)
- App is landscape-only — no portrait layout support needed

---

## Testing

### Environments
- **Service / util / reducer tests** → `node` environment (default)
- **Component tests** (`src/components/**/*.test.tsx`) → `jsdom` (auto via `vitest.config.ts` `environmentMatchGlobs`)

### Imports
```ts
import { describe, it, expect, vi, afterEach } from "vitest"; // globals: false
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import "@testing-library/jest-dom/vitest"; // loaded in setup.ts
```

### Test fixtures
Use factory functions from `src/test/fixtures.ts` for shared tests, or define local `make*()` functions inline for component-scoped tests:
```ts
makePlayer(overrides?)      makeQuest(overrides?)
makeReward(overrides?)      makeClaim(overrides?)
makeRedemption(overrides?)  makeGameState(overrides?)
makeParentSession(overrides?)  makeParentConfig(overrides?)
makeActiveSession()         makeExpiredSession()
makePlayerWithPin(pin?, overrides?)
makePlayerWithAvatar(key?, overrides?)
```

### Component test pattern
```tsx
function renderComponent(state: GameState) {
  return render(
    <GameProvider initialState={state} skipSync>
      <MyComponent {...props} />
    </GameProvider>
  );
}
```
`initialState` skips the localStorage **load**. `skipSync` skips localStorage **writes** and all Supabase I/O, and reports auth status `"authenticated"`.
Fixtures model the real types exactly: never add fields that aren't on the interface (tests passing on fake fields once hid a production bug).

### Coverage thresholds (enforced)
80% branches / functions / lines / statements. Models, types, seed, test files, barrel index files, `App.tsx`, `main.tsx`, and `GameContext.tsx` are excluded from coverage measurement.

### Commands
```bash
npm test              # vitest run (CI)
npm run test:watch    # vitest (watch)
npm run test:coverage # with coverage report → coverage/
npm run dev           # Vite dev server
npm run build         # Production build
npx tsc --noEmit      # Typecheck — Vitest does NOT typecheck, so run this too
```

### Environment
Copy `.env.example` → `.env.local` and set `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`. `.env*`, `node_modules/`, `dist/` and `coverage/` are git-ignored. Never commit them.

---

## Import Conventions

Use `.js` extensions on all relative imports (ESM):
```ts
import { gameReducer } from "../state/reducer.js";  // ✓
import { gameReducer } from "../state/reducer";      // ✗ — will fail at runtime
```
This applies even when the actual file is `.ts` or `.tsx`.

---

## Immutability Rules

All models use `readonly` — never mutate in place:
```ts
// CORRECT
const updated = { ...player, coins: player.coins + reward };
// WRONG
player.coins += reward;  // TypeScript will reject this too
```
Reducer `switch` cases always return `{ ...state, field: newValue }`.

---

## Avatar System

12 fixed avatar options (`src/utils/avatarUtils.ts`):
```
cat · dog · lion · frog · panda · fox · bear · tiger · butterfly · unicorn · dragon · eagle
```
Plus 9 **legendary heroes** (`LEGENDARY_AVATARS`), one unlocking at each level 2–10: trex · shark · ninja · wizard · superhero · robot · mermaid · alien · grand_dragon. Children pick their avatar by tapping it on the Quest Board; locked heroes show the level needed. `canUseAvatar(key, level)` is the rule the reducer enforces.

Use `getAvatarEmoji(key)` to render (covers both lists); falls back to `"👤"` for unknown keys. `AvatarKey` is a string union derived from `AVATAR_OPTIONS` only.

## Collection

16 squishies, charms and gems (`data/collectibles.ts`) earned at milestones: chores approved, best streak, lifetime XP, lifetime coins, rewards redeemed. They are **derived** by `collectionService` from the player, claims and redemptions, never stored, so they need no sync and can't drift. The rarest one earned (`showcaseCollectible`) is shown beside the child's name on the Quest Board and on their kiosk card; the Collection button opens the shelf, with mystery boxes and progress for the rest.

---

## Security Invariants

- **Never store plaintext PINs** — always `hashPin()` before persisting
- Parent PIN: bcrypt saltRounds=10 in production, saltRounds=1 in tests
- `ParentConfig.hashedPin` is the only PIN field in `GameState`
- `Player.playerPin` is a bcrypt hash or `undefined`
- Privileged reducer cases guard with `isSessionActive()` — don't remove these guards
- `failedAttempts` increments on each wrong PIN via `verifyAndRecord()`

---

## What to Avoid

- **No external state libraries** (Redux, Zustand, etc.) — the Context + useReducer pattern is intentional
- **No React Router** — screen routing is a local `useState<AppScreen>` in `AppContent`
- **No portrait layouts** — app is landscape-locked via CSS `@media (orientation: portrait)`
- **No hardcoded colors/sizes** in CSS — always use `var(--token-name)`
- **No `localStorage` access outside `state/localStorage.ts`**
- **No `new Date()` in reducers or the services they call** — actions carry `now: Date` (`CLAIM_QUEST`, `APPROVE_QUEST`, `DENY_QUEST`, `REDEEM_REWARD`, `FULFILL_REDEMPTION`, `SET_PARENT_CONFIG`, `DELETE_PLAYER`, `RECORD_PIN_ATTEMPT`, …)
- **No status field on `Quest`** — derive it from claims via `findActiveClaim`
- **No UTC day math** (`toISOString().slice(0, 10)`, `getUTCDay`) for calendar days — days and weeks roll over at midnight US Eastern via `familyDay` / `familyWeekStart` in `utils/familyTime.ts`
- **No direct `@supabase/supabase-js` imports** outside `lib/supabaseClient.ts`, `state/syncService.ts`, `services/authEmailService.ts`
- **No mutation of GameState arrays** — always spread and replace
- **No upserting whole `players` rows** to change balances, and no new balance-changing action without an atomic RPC: carry a delta, not a total
- **No non-UUID ids**: every Supabase id column is `uuid`, so use `crypto.randomUUID()`
- **No skipping the `isSessionActive` guard** on parent-privileged actions
- **No `vitest` globals** — import `describe`, `it`, `expect`, `vi` explicitly
- **No `cleanup()` omission** in component tests — call `afterEach(() => cleanup())`
- **No raw pixel values** for touch targets — use `var(--touch-min)`

---

## Parent Dashboard Tabs

`src/components/ParentDashboard/tabs/`

| Tab | Purpose |
|---|---|
| `ActivityLogTab` | History of all quest claims and reward redemptions |
| `PendingApprovalsTab` | Claims awaiting parent approval/denial |
| `PlayerManagementTab` | Add/edit/delete players, set PINs and avatars |
| `QuestManagementTab` | Create/edit/delete quests, toggle active |
| `RewardManagementTab` | Create/delete rewards, fulfill redemptions |
| `SystemTab` | Change parent PIN, device sync codes, export/import, seed data |

Each tab folder follows the same structure: `TabName.tsx` + `TabName.module.css` + `__tests__/TabName.test.tsx`.
