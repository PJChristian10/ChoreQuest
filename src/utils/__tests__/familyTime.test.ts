import { describe, it, expect } from "vitest";
import { familyDay, familyDayLabel, familyWeekStart, FAMILY_TIME_ZONE } from "../familyTime.js";

describe("FAMILY_TIME_ZONE", () => {
  it("is US Eastern", () => {
    expect(FAMILY_TIME_ZONE).toBe("America/New_York");
  });
});

describe("familyDay", () => {
  it("winter (EST, UTC-5): rolls over at 05:00 UTC", () => {
    expect(familyDay(new Date("2026-01-15T04:59:00Z"))).toBe("2026-01-14");
    expect(familyDay(new Date("2026-01-15T05:00:00Z"))).toBe("2026-01-15");
  });

  it("summer (EDT, UTC-4): rolls over at 04:00 UTC", () => {
    expect(familyDay(new Date("2026-07-15T03:59:00Z"))).toBe("2026-07-14");
    expect(familyDay(new Date("2026-07-15T04:00:00Z"))).toBe("2026-07-15");
  });

  it("8pm Eastern is still the same day (would be tomorrow in UTC)", () => {
    // 2026-03-19 20:00 EDT
    expect(familyDay(new Date("2026-03-20T00:00:00Z"))).toBe("2026-03-19");
  });

  it("handles the DST switch day", () => {
    // 2026-03-08: clocks jump 02:00 → 03:00 EST→EDT
    expect(familyDay(new Date("2026-03-08T06:59:00Z"))).toBe("2026-03-08");
    expect(familyDay(new Date("2026-03-09T03:59:00Z"))).toBe("2026-03-08");
    expect(familyDay(new Date("2026-03-09T04:00:00Z"))).toBe("2026-03-09");
  });
});

describe("familyWeekStart", () => {
  it("returns the local Sunday for any day of the week", () => {
    expect(familyWeekStart(new Date("2026-03-19T15:00:00Z"))).toBe("2026-03-15"); // Thu
    expect(familyWeekStart(new Date("2026-03-15T15:00:00Z"))).toBe("2026-03-15"); // Sun
    expect(familyWeekStart(new Date("2026-03-21T15:00:00Z"))).toBe("2026-03-15"); // Sat
  });

  it("Saturday evening Eastern is still the previous week", () => {
    // 2026-03-21 20:30 EDT (already Sunday in UTC)
    expect(familyWeekStart(new Date("2026-03-22T00:30:00Z"))).toBe("2026-03-15");
  });

  it("crosses month and year boundaries", () => {
    expect(familyWeekStart(new Date("2026-01-01T15:00:00Z"))).toBe("2025-12-28");
  });
});

describe("familyDayLabel", () => {
  const now = new Date("2026-03-19T14:00:00Z"); // Thu 10:00 ET

  it("says Today for the same Eastern day, even when UTC has moved on", () => {
    expect(familyDayLabel(new Date("2026-03-20T02:00:00Z"), new Date("2026-03-20T03:00:00Z"))).toBe("Today");
    expect(familyDayLabel(now, now)).toBe("Today");
  });

  it("says Yesterday for the previous Eastern day", () => {
    expect(familyDayLabel(new Date("2026-03-18T23:00:00Z"), now)).toBe("Yesterday");
  });

  it("gives a short date for anything older", () => {
    expect(familyDayLabel(new Date("2026-03-16T15:00:00Z"), now)).toBe("Mon, Mar 16");
  });
});
