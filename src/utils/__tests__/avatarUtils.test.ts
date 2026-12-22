import { describe, it, expect } from "vitest";
import { AVATAR_OPTIONS, LEGENDARY_AVATARS, getAvatarEmoji, canUseAvatar } from "../avatarUtils.js";

describe("AVATAR_OPTIONS", () => {
  it("has exactly 12 entries", () => {
    expect(AVATAR_OPTIONS).toHaveLength(12);
  });

  it("all avatar keys in AVATAR_OPTIONS are unique", () => {
    const keys = AVATAR_OPTIONS.map((a) => a.key);
    const uniqueKeys = new Set(keys);
    expect(uniqueKeys.size).toBe(keys.length);
  });
});

describe("getAvatarEmoji", () => {
  it('returns correct emoji for a known key ("dragon" → "🐲")', () => {
    expect(getAvatarEmoji("dragon")).toBe("🐲");
  });

  it('returns "👤" for an unknown key', () => {
    expect(getAvatarEmoji("unknown-key")).toBe("👤");
  });
});

describe("LEGENDARY_AVATARS", () => {
  it("unlocks one new hero at each level from 2 to 10, with keys unlike the basic ones", () => {
    expect(LEGENDARY_AVATARS.map((a) => a.level)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const basic = new Set<string>(AVATAR_OPTIONS.map((a) => a.key));
    expect(LEGENDARY_AVATARS.some((a) => basic.has(a.key))).toBe(false);
  });

  it("renders legendary heroes through getAvatarEmoji", () => {
    expect(getAvatarEmoji("wizard")).toBe("🧙");
    expect(getAvatarEmoji("grand_dragon")).toBe("🐉");
  });
});

describe("canUseAvatar", () => {
  it("allows every basic avatar at level 1", () => {
    expect(canUseAvatar("cat", 1)).toBe(true);
  });

  it("allows a legendary hero only from its level", () => {
    expect(canUseAvatar("wizard", 4)).toBe(false);
    expect(canUseAvatar("wizard", 5)).toBe(true);
  });

  it("rejects unknown keys", () => {
    expect(canUseAvatar("skull", 10)).toBe(false);
  });
});
