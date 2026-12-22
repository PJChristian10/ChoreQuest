// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useFamilyNow } from "../useFamilyNow.js";
import { familyDay } from "../../utils/familyTime.js";

describe("useFamilyNow", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps the same value while the Eastern day hasn't changed", () => {
    vi.setSystemTime(new Date("2026-03-19T14:00:00Z")); // Thu 10:00 ET
    const { result } = renderHook(() => useFamilyNow());
    const first = result.current;
    act(() => { vi.advanceTimersByTime(60 * 60_000); }); // an hour later, same day
    expect(result.current).toBe(first);
  });

  it("updates after midnight Eastern so daily chores come back", () => {
    vi.setSystemTime(new Date("2026-03-20T03:58:00Z")); // Thu 23:58 ET
    const { result } = renderHook(() => useFamilyNow());
    expect(familyDay(result.current)).toBe("2026-03-19");
    act(() => { vi.advanceTimersByTime(3 * 60_000); }); // Fri 00:01 ET
    expect(familyDay(result.current)).toBe("2026-03-20");
  });
});
