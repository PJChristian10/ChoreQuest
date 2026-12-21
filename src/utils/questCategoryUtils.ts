import type { QuestCategory } from "../models/quest.js";

/** Display labels for quest categories (stored values are lowercase). */
export const QUEST_CATEGORY_LABELS: Readonly<Record<QuestCategory, string>> = {
  kitchen: "Kitchen",
  cleaning: "Cleaning",
  pets: "Pets",
  school: "School",
  garden: "Garden",
  home: "Home",
  bonus: "Bonus",
};

/**
 * Human-readable label for a category value. Unknown values (e.g. older data)
 * fall back to the value with its first letter capitalised.
 */
export function getQuestCategoryLabel(category: string): string {
  const known = (QUEST_CATEGORY_LABELS as Readonly<Record<string, string>>)[category];
  if (known !== undefined) return known;
  return category.charAt(0).toUpperCase() + category.slice(1);
}
