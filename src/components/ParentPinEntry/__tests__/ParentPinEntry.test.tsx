import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act, cleanup } from "@testing-library/react";
import { ParentPinEntry } from "../ParentPinEntry.js";
import { GameProvider } from "../../../state/GameContext.js";
import { makeGameState, makeParentConfig } from "../../../test/fixtures.js";
import type { ParentConfig } from "../../../models/auth.js";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function renderParentPinEntry(
  verifyPin = vi.fn().mockResolvedValue(false),
  onSuccess = vi.fn(),
  onCancel = vi.fn(),
  parentConfig: ParentConfig = makeParentConfig(),
  nowFn?: () => number
) {
  return render(
    <GameProvider initialState={makeGameState({ parentConfig })} skipSync>
      <ParentPinEntry
        onSuccess={onSuccess}
        onCancel={onCancel}
        verifyPin={verifyPin}
        {...(nowFn ? { nowFn } : {})}
      />
    </GameProvider>
  );
}

/** Enter 4 wrong digits once, then advance fake timers past ERROR_RESET_MS (600ms). */
async function enterWrongPinOnce() {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Digit 9" }));
    fireEvent.click(screen.getByRole("button", { name: "Digit 9" }));
    fireEvent.click(screen.getByRole("button", { name: "Digit 9" }));
    fireEvent.click(screen.getByRole("button", { name: "Digit 9" }));
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(700);
  });
}

async function enterWrongPin(times: number) {
  for (let i = 0; i < times; i++) {
    await enterWrongPinOnce();
  }
}

describe("ParentPinEntry", () => {
  it("renders 'Parent Access' heading", () => {
    renderParentPinEntry();
    expect(screen.getByText("Parent Access")).toBeInTheDocument();
  });

  it("renders a NumPad", () => {
    renderParentPinEntry();
    expect(screen.getByRole("button", { name: "Digit 1" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Digit 0" })).toBeInTheDocument();
  });

  it("renders PinDots (at least the PIN display area)", () => {
    renderParentPinEntry();
    // PinDots renders with data-testid="pin-dots"
    expect(screen.getByTestId("pin-dots")).toBeInTheDocument();
  });

  it("renders Cancel button", () => {
    renderParentPinEntry();
    expect(screen.getByRole("button", { name: "Cancel parent PIN entry" })).toBeInTheDocument();
  });

  it("calls onCancel when Cancel is clicked", () => {
    const onCancel = vi.fn();
    renderParentPinEntry(undefined, undefined, onCancel);
    fireEvent.click(screen.getByRole("button", { name: "Cancel parent PIN entry" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("calls onSuccess when correct PIN entered", async () => {
    const verifyPin = vi.fn().mockResolvedValue(true);
    const onSuccess = vi.fn();
    renderParentPinEntry(verifyPin, onSuccess);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Digit 1" }));
      fireEvent.click(screen.getByRole("button", { name: "Digit 2" }));
      fireEvent.click(screen.getByRole("button", { name: "Digit 3" }));
      fireEvent.click(screen.getByRole("button", { name: "Digit 4" }));
    });

    await waitFor(() => {
      expect(onSuccess).toHaveBeenCalledTimes(1);
    }, { timeout: 1500 });
  });

  it("does not call onSuccess when incorrect PIN entered", async () => {
    const verifyPin = vi.fn().mockResolvedValue(false);
    const onSuccess = vi.fn();
    renderParentPinEntry(verifyPin, onSuccess);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Digit 1" }));
      fireEvent.click(screen.getByRole("button", { name: "Digit 2" }));
      fireEvent.click(screen.getByRole("button", { name: "Digit 3" }));
      fireEvent.click(screen.getByRole("button", { name: "Digit 4" }));
    });

    await waitFor(() => {
      expect(verifyPin).toHaveBeenCalledWith("1234");
    });

    expect(onSuccess).not.toHaveBeenCalled();
  });

  // -------------------------------------------------------------------------
  // Parent PIN brute-force lockout (persisted via ParentConfig, mirrors the
  // player-PIN lockout in PlayerPinOverlay)
  // -------------------------------------------------------------------------

  it("after 5 wrong PINs, shows lockout message instead of numpad", async () => {
    vi.useFakeTimers();
    const nowFn = vi.fn().mockReturnValue(Date.now());
    renderParentPinEntry(
      vi.fn().mockResolvedValue(false),
      vi.fn(),
      vi.fn(),
      makeParentConfig(),
      nowFn
    );

    await enterWrongPin(5);

    expect(screen.getByRole("dialog")).toHaveAttribute("aria-label", "Parent PIN locked out");
  });

  it("lockout message includes a countdown", async () => {
    vi.useFakeTimers();
    const nowFn = vi.fn().mockReturnValue(Date.now());
    renderParentPinEntry(
      vi.fn().mockResolvedValue(false),
      vi.fn(),
      vi.fn(),
      makeParentConfig(),
      nowFn
    );

    await enterWrongPin(5);

    const countdown = screen.getByTestId("lockout-countdown");
    expect(countdown.textContent).toMatch(/^\d:\d{2}$|^\d{2}:\d{2}$/);
  });

  it("numpad is hidden (not rendered) during lockout", async () => {
    vi.useFakeTimers();
    renderParentPinEntry(
      vi.fn().mockResolvedValue(false),
      vi.fn(),
      vi.fn(),
      makeParentConfig(),
      () => Date.now()
    );

    await enterWrongPin(5);

    expect(screen.queryByRole("button", { name: "Digit 1" })).not.toBeInTheDocument();
  });

  it("lockout does NOT trigger after 4 failed attempts (only at 5)", async () => {
    vi.useFakeTimers();
    renderParentPinEntry(
      vi.fn().mockResolvedValue(false),
      vi.fn(),
      vi.fn(),
      makeParentConfig(),
      () => Date.now()
    );

    await enterWrongPin(4);

    expect(screen.getByRole("button", { name: "Digit 1" })).toBeInTheDocument();
    expect(screen.queryByTestId("lockout-countdown")).not.toBeInTheDocument();
  });

  it("a lockout already recorded on parentConfig (e.g. from a reload) locks out immediately", () => {
    const lockedUntil = new Date(Date.now() + 60_000);
    renderParentPinEntry(
      vi.fn().mockResolvedValue(false),
      vi.fn(),
      vi.fn(),
      makeParentConfig({ failedAttempts: 5, lockedUntil })
    );

    expect(screen.getByRole("dialog")).toHaveAttribute("aria-label", "Parent PIN locked out");
  });

  it("failed attempt counter resets on correct PIN", async () => {
    vi.useFakeTimers();
    let callCount = 0;
    const verifyPin = vi.fn().mockImplementation(() => {
      callCount++;
      return Promise.resolve(callCount === 5); // first 4 wrong, 5th correct
    });
    const onSuccess = vi.fn();
    renderParentPinEntry(verifyPin, onSuccess, vi.fn(), makeParentConfig(), () => Date.now());

    await enterWrongPin(4);

    fireEvent.click(screen.getByRole("button", { name: "Digit 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Digit 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Digit 3" }));
    fireEvent.click(screen.getByRole("button", { name: "Digit 4" }));

    await act(async () => {
      await vi.runAllTimersAsync();
    });

    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it("after lockout expires, numpad reappears", async () => {
    vi.useFakeTimers();
    const timeRef = { value: Date.now() };
    const nowFn = () => timeRef.value;

    renderParentPinEntry(
      vi.fn().mockResolvedValue(false),
      vi.fn(),
      vi.fn(),
      makeParentConfig(),
      nowFn
    );

    await enterWrongPin(5);
    expect(screen.queryByRole("button", { name: "Digit 1" })).not.toBeInTheDocument();

    // Advance time by 5 minutes + 1 second so the interval sees remaining <= 0
    timeRef.value += 5 * 60 * 1000 + 1000;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });

    expect(screen.getByRole("button", { name: "Digit 1" })).toBeInTheDocument();
  }, 15_000);
});
