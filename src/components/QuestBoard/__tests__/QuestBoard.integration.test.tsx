import { render, screen, within, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GameProvider } from "../../../state/GameContext.js";
import { QuestBoard } from "../QuestBoard.js";
import { makePlayer, makePlayerLevel10, makeQuest, makeClaim, makeGameState } from "../../../test/fixtures.js";
import type { GameState } from "../../../state/types.js";

afterEach(cleanup);

function renderBoard(
  activePlayerId: string | null,
  state: GameState,
  onPlayerSelect = vi.fn(),
  onExit = vi.fn()
) {
  render(
    <GameProvider skipSync={true} initialState={state}>
      <QuestBoard activePlayerId={activePlayerId} onPlayerSelect={onPlayerSelect} onExit={onExit} />
    </GameProvider>
  );
  return { onPlayerSelect, onExit };
}

describe("QuestBoard — integration tests", () => {
  it("full claim workflow: available quest becomes Awaiting Approval after clicking Claim Quest", async () => {
    const user = userEvent.setup();
    const state = makeGameState({
      players: [makePlayer({ id: "player-1" })],
      quests: [makeQuest({ id: "quest-1" })],
    });

    renderBoard("player-1", state);

    const claimButton = screen.getByRole("button", { name: /claim quest/i });
    expect(claimButton).toBeDefined();

    await user.click(claimButton);

    expect(screen.getByText("Awaiting Approval")).toBeDefined();
    expect(screen.queryByRole("button", { name: /claim quest/i })).toBeNull();
  });

  it("lets the child pick their own avatar from the board", async () => {
    const user = userEvent.setup();
    const state = makeGameState({
      players: [makePlayer({ id: "player-1", name: "Cooper", avatar: "cat" })],
      parentSession: null,
    });

    renderBoard("player-1", state);

    await user.click(screen.getByRole("button", { name: "Change Cooper's avatar" }));
    await user.click(screen.getByRole("radio", { name: /dragon/ }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Change Cooper's avatar" }).textContent).toContain("🐲");
  });

  it("opens the child's collection, with their rarest piece shown by their name", async () => {
    const user = userEvent.setup();
    renderBoard("player-1", makeGameState({
      players: [makePlayer({ id: "player-1", name: "Cooper", lifetimeXP: 120 })],
      claims: [makeClaim({ id: "c1", playerId: "player-1", status: "approved" })],
    }));

    // donut (first chore) + pearl shell (100 XP), both rarity 1 — pearl comes later
    expect(screen.getByRole("img", { name: "Showing off: Pearl Shell" })).toBeDefined();

    await user.click(screen.getByRole("button", { name: /open my collection, 2 of 16 collected/i }));
    expect(screen.getByRole("dialog", { name: "Cooper's collection" })).toBeDefined();

    await user.click(screen.getByRole("button", { name: "Back to quests" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("tells the child to ask a parent when there are no quests yet", () => {
    renderBoard("player-1", makeGameState({ players: [makePlayer({ id: "player-1" })], quests: [] }));
    expect(screen.getByText("No quests yet. Ask a parent to add some!")).toBeDefined();
  });

  it("says when the filters hide every quest", async () => {
    const user = userEvent.setup();
    renderBoard("player-1", makeGameState({
      players: [makePlayer({ id: "player-1" })],
      quests: [makeQuest({ id: "q1", difficulty: 1 })],
    }));
    await user.selectOptions(screen.getByLabelText("Difficulty"), "3");
    expect(screen.getByText("No quests match these filters.")).toBeDefined();
  });

  it("displays available, awaiting_approval, and approved quests simultaneously", () => {
    const state = makeGameState({
      players: [makePlayer({ id: "player-1" })],
      quests: [
        makeQuest({ id: "q1", title: "Quest A" }),
        makeQuest({ id: "q2", title: "Quest B" }),
        makeQuest({ id: "q3", title: "Quest C" }),
      ],
      claims: [
        // pending claim → shows "Awaiting Approval"
        { ...makeClaim(), id: "claim-b", questId: "q2", playerId: "player-1", status: "pending" as const, claimedAt: new Date() },
        // approved claim → shows "Complete"
        { ...makeClaim(), id: "claim-c", questId: "q3", playerId: "player-1", status: "approved" as const, claimedAt: new Date(), resolvedAt: new Date() },
      ],
    });

    renderBoard("player-1", state);

    expect(screen.getByRole("button", { name: /claim quest/i })).toBeDefined();
    expect(screen.getByText("Awaiting Approval")).toBeDefined();
    expect(screen.getByText(/complete/i)).toBeDefined();
  });

  it("moves chores finished today below the ones still to do, but leaves waiting ones in place", () => {
    const state = makeGameState({
      players: [makePlayer({ id: "player-1" })],
      quests: [
        makeQuest({ id: "q1", title: "Quest A" }),
        makeQuest({ id: "q2", title: "Quest B" }),
        makeQuest({ id: "q3", title: "Quest C" }),
      ],
      claims: [
        { ...makeClaim(), id: "done-a", questId: "q1", playerId: "player-1", status: "approved" as const, claimedAt: new Date(), resolvedAt: new Date() },
        { ...makeClaim(), id: "wait-b", questId: "q2", playerId: "player-1", status: "pending" as const, claimedAt: new Date() },
      ],
    });

    renderBoard("player-1", state);

    const titles = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(titles.indexOf("Quest A")).toBe(titles.length - 1);
    expect(titles.indexOf("Quest B")).toBeLessThan(titles.indexOf("Quest A"));
  });

  it("brings back a daily chore that was finished yesterday", () => {
    const yesterday = new Date(Date.now() - 86_400_000);
    const state = makeGameState({
      players: [makePlayer({ id: "player-1" })],
      quests: [makeQuest({ id: "q1", title: "Quest A", recurrence: "daily" })],
      claims: [
        { ...makeClaim(), id: "y", questId: "q1", playerId: "player-1", status: "approved" as const, claimedAt: yesterday, resolvedAt: yesterday },
      ],
    });

    renderBoard("player-1", state);

    expect(screen.getByRole("button", { name: /claim quest: Quest A/i })).toBeDefined();
  });

  it("excludes isActive:false quests from the quest list", () => {
    const state = makeGameState({
      players: [makePlayer({ id: "player-1" })],
      quests: [
        makeQuest({ id: "q1", title: "Active Quest", isActive: true }),
        makeQuest({ id: "q2", title: "Hidden Quest", isActive: false }),
      ],
    });

    renderBoard("player-1", state);

    expect(screen.getByText("Active Quest")).toBeDefined();
    expect(screen.queryByText("Hidden Quest")).toBeNull();
  });

  it("filters quests by category — only matching category visible", async () => {
    const user = userEvent.setup();
    const state = makeGameState({
      players: [makePlayer({ id: "player-1" })],
      quests: [
        makeQuest({ id: "q-k", title: "Kitchen Quest", category: "kitchen" }),
        makeQuest({ id: "q-p", title: "Pets Quest", category: "pets" }),
      ],
    });

    renderBoard("player-1", state);

    const categorySelect = screen.getByLabelText("Category");
    await user.selectOptions(categorySelect, "kitchen");

    expect(screen.getByText("Kitchen Quest")).toBeDefined();
    expect(screen.queryByText("Pets Quest")).toBeNull();
  });

  it("sorts quests by xp-desc — highest XP quest first in the list", async () => {
    const user = userEvent.setup();
    const state = makeGameState({
      players: [makePlayer({ id: "player-1" })],
      quests: [
        makeQuest({ id: "q1", title: "Low XP Quest", xpReward: 15 }),
        makeQuest({ id: "q2", title: "High XP Quest", xpReward: 40 }),
        makeQuest({ id: "q3", title: "Mid XP Quest", xpReward: 25 }),
      ],
    });

    renderBoard("player-1", state);

    const sortSelect = screen.getByLabelText("Sort by");
    await user.selectOptions(sortSelect, "xp-desc");

    const listItems = screen.getAllByRole("listitem");
    // First item should have the highest XP (40 XP)
    expect(listItems[0]?.textContent).toContain("40 XP");
    // Last item should have the lowest XP (15 XP)
    expect(listItems[listItems.length - 1]?.textContent).toContain("15 XP");
  });

  it("filter and sort combined: Kitchen category sorted by xp-desc", async () => {
    const user = userEvent.setup();
    const state = makeGameState({
      players: [makePlayer({ id: "player-1" })],
      quests: [
        makeQuest({ id: "q1", title: "Kitchen Low", category: "kitchen", xpReward: 15 }),
        makeQuest({ id: "q2", title: "Kitchen High", category: "kitchen", xpReward: 40 }),
        makeQuest({ id: "q3", title: "Pets Quest", category: "pets", xpReward: 25 }),
      ],
    });

    renderBoard("player-1", state);

    const categorySelect = screen.getByLabelText("Category");
    await user.selectOptions(categorySelect, "kitchen");

    const sortSelect = screen.getByLabelText("Sort by");
    await user.selectOptions(sortSelect, "xp-desc");

    // Pets quest should not be visible
    expect(screen.queryByText("Pets Quest")).toBeNull();

    // Both Kitchen quests should be visible
    expect(screen.getByText("Kitchen High")).toBeDefined();
    expect(screen.getByText("Kitchen Low")).toBeDefined();

    // Kitchen High (40 XP) should come before Kitchen Low (15 XP)
    const listItems = screen.getAllByRole("listitem");
    expect(listItems[0]?.textContent).toContain("40 XP");
    expect(listItems[1]?.textContent).toContain("15 XP");
  });

  it("switching active player updates the PlayerHero to show new player's name", () => {
    const state = makeGameState({
      players: [
        makePlayer({ id: "p1", name: "Alex" }),
        makePlayer({ id: "p2", name: "Maya" }),
      ],
      quests: [makeQuest()],
    });

    renderBoard("p1", state);
    expect(screen.getByRole("heading", { name: "Alex" })).toBeDefined();

    cleanup();

    renderBoard("p2", state);
    expect(screen.getByRole("heading", { name: "Maya" })).toBeDefined();
  });

  it("shows MAX LEVEL in XP bar when player is level 10", () => {
    const state = makeGameState({
      players: [makePlayerLevel10({ id: "p1" })],
      quests: [makeQuest()],
    });

    renderBoard("p1", state);

    expect(screen.getByText("MAX LEVEL")).toBeDefined();
  });

  it("shows 'On a Roll!' badge when active player has streak >= 3", () => {
    const state = makeGameState({
      players: [makePlayer({ id: "p1", streak: 5 })],
      quests: [makeQuest()],
    });

    renderBoard("p1", state);

    expect(screen.getByRole("status")).toBeDefined();
    expect(screen.getByText("On a Roll!")).toBeDefined();
  });

  it("renders null when activePlayerId does not match any player in state", () => {
    const state = makeGameState({
      players: [makePlayer({ id: "p1" })],
      quests: [makeQuest()],
    });

    renderBoard("nonexistent-id", state);

    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.queryByRole("list", { name: /quest board/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /claim quest/i })).toBeNull();
  });
});
