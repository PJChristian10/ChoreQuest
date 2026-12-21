import { describe, it, expect } from "vitest";
import { QUEST_CATEGORY_LABELS, getQuestCategoryLabel } from "../questCategoryUtils.js";

describe("getQuestCategoryLabel", () => {
  it("returns the display label for every known category", () => {
    for (const [value, label] of Object.entries(QUEST_CATEGORY_LABELS)) {
      expect(getQuestCategoryLabel(value)).toBe(label);
    }
    expect(getQuestCategoryLabel("kitchen")).toBe("Kitchen");
  });

  it("capitalises unknown values", () => {
    expect(getQuestCategoryLabel("laundry")).toBe("Laundry");
  });

  it("leaves already-capitalised legacy values alone", () => {
    expect(getQuestCategoryLabel("Kitchen")).toBe("Kitchen");
  });

  it("returns an empty string for an empty value", () => {
    expect(getQuestCategoryLabel("")).toBe("");
  });
});
