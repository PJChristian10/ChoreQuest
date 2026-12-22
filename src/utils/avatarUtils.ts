export const AVATAR_OPTIONS = [
  { key: "cat",       emoji: "🐱" },
  { key: "dog",       emoji: "🐶" },
  { key: "lion",      emoji: "🦁" },
  { key: "frog",      emoji: "🐸" },
  { key: "panda",     emoji: "🐼" },
  { key: "fox",       emoji: "🦊" },
  { key: "bear",      emoji: "🐻" },
  { key: "tiger",     emoji: "🐯" },
  { key: "butterfly", emoji: "🦋" },
  { key: "unicorn",   emoji: "🦄" },
  { key: "dragon",    emoji: "🐲" },
  { key: "eagle",     emoji: "🦅" },
] as const;

export type AvatarKey = typeof AVATAR_OPTIONS[number]["key"];

/** Heroes a child unlocks by levelling up — one new hero per level. */
export const LEGENDARY_AVATARS = [
  { key: "trex",         emoji: "🦖", name: "T-Rex",        level: 2 },
  { key: "shark",        emoji: "🦈", name: "Shark",        level: 3 },
  { key: "ninja",        emoji: "🥷", name: "Ninja",        level: 4 },
  { key: "wizard",       emoji: "🧙", name: "Wizard",       level: 5 },
  { key: "superhero",    emoji: "🦸", name: "Superhero",    level: 6 },
  { key: "robot",        emoji: "🤖", name: "Robot",        level: 7 },
  { key: "mermaid",      emoji: "🧜", name: "Mermaid",      level: 8 },
  { key: "alien",        emoji: "👽", name: "Alien",        level: 9 },
  { key: "grand_dragon", emoji: "🐉", name: "Grand Dragon", level: 10 },
] as const;

export type LegendaryAvatarKey = typeof LEGENDARY_AVATARS[number]["key"];

/** Returns the emoji for a given avatar key, or "👤" if key is not recognised. */
export function getAvatarEmoji(key: string): string {
  return (
    AVATAR_OPTIONS.find((a) => a.key === key)?.emoji ??
    LEGENDARY_AVATARS.find((a) => a.key === key)?.emoji ??
    "👤"
  );
}

/** True if a player at `level` may use this avatar (any basic one, or a legendary one they've unlocked). */
export function canUseAvatar(key: string, level: number): boolean {
  if (AVATAR_OPTIONS.some((a) => a.key === key)) return true;
  const legendary = LEGENDARY_AVATARS.find((a) => a.key === key);
  return legendary !== undefined && level >= legendary.level;
}
