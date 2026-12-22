import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { CollectionShelf } from "../CollectionShelf.js";
import { playerCollection } from "../../../services/collectionService.js";

afterEach(() => cleanup());

const ENTRIES = playerCollection({ chores: 12, streak: 0, xp: 0, coins: 0, rewards: 0 });

describe("CollectionShelf", () => {
  it("shows the count, earned items by name and the rest as mystery prizes with their goal", () => {
    render(<CollectionShelf playerName="Cooper" entries={ENTRIES} onClose={vi.fn()} />);

    expect(screen.getByRole("dialog", { name: "Cooper's collection" })).toBeInTheDocument();
    expect(screen.getByText("2 of 16 collected")).toBeInTheDocument();
    expect(screen.getByLabelText("Donut Squishy, collected")).toHaveTextContent("🍩");
    expect(screen.getByLabelText("Cupcake Squishy, collected")).toBeInTheDocument();

    const mystery = screen.getByLabelText("Mystery prize: Finish 25 chores");
    expect(mystery).toHaveTextContent("❓");
    expect(mystery).not.toHaveTextContent("Strawberry");
  });

  it("closes from the button, Escape and the backdrop, but not from a click inside", () => {
    const onClose = vi.fn();
    render(<CollectionShelf playerName="Cooper" entries={ENTRIES} onClose={onClose} />);

    fireEvent.click(screen.getByText("2 of 16 collected"));
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Back to quests" }));
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.click(screen.getByRole("dialog"));
    expect(onClose).toHaveBeenCalledTimes(3);
  });
});
