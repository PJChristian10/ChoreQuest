import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act, cleanup } from "@testing-library/react";
import { AuthGate } from "../AuthGate.js";

// ---------------------------------------------------------------------------
// Mock authEmailService
// ---------------------------------------------------------------------------

vi.mock("../../../services/authEmailService.js", () => ({
  signInWithGoogle: vi.fn(),
  signInAnonymously: vi.fn(),
}));

import { signInWithGoogle, signInAnonymously } from "../../../services/authEmailService.js";

const mockSignInWithGoogle = vi.mocked(signInWithGoogle);
const mockSignInAnonymously = vi.mocked(signInAnonymously);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function renderAuthGate(onAuthenticated = vi.fn()) {
  return render(<AuthGate onAuthenticated={onAuthenticated} />);
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

describe("AuthGate", () => {
  it("renders the welcome heading", () => {
    renderAuthGate();
    expect(
      screen.getByRole("heading", { name: /welcome to chorequest/i })
    ).toBeInTheDocument();
  });

  it("renders the Sign in with Google button", () => {
    renderAuthGate();
    expect(
      screen.getByRole("button", { name: /sign in with google/i })
    ).toBeInTheDocument();
  });

  it("button is enabled by default", () => {
    renderAuthGate();
    expect(
      screen.getByRole("button", { name: /sign in with google/i })
    ).toBeEnabled();
  });

  it("calls signInWithGoogle when the button is clicked", async () => {
    mockSignInWithGoogle.mockResolvedValueOnce(undefined);
    renderAuthGate();
    fireEvent.click(screen.getByRole("button", { name: /sign in with google/i }));
    await waitFor(() => expect(mockSignInWithGoogle).toHaveBeenCalledOnce());
  });

  it("button shows 'Redirecting…' and is disabled while sign-in is in progress", async () => {
    // Never resolves — simulates the redirect in flight
    mockSignInWithGoogle.mockReturnValue(new Promise(() => {}));
    renderAuthGate();
    fireEvent.click(screen.getByRole("button", { name: /sign in with google/i }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /redirecting/i })).toBeDisabled()
    );
  });

  it("shows an error alert when signInWithGoogle throws", async () => {
    mockSignInWithGoogle.mockRejectedValueOnce(new Error("OAuth provider not enabled"));
    renderAuthGate();
    fireEvent.click(screen.getByRole("button", { name: /sign in with google/i }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("OAuth provider not enabled")
    );
  });

  it("shows a fallback error when a non-Error is thrown", async () => {
    mockSignInWithGoogle.mockRejectedValueOnce("bad");
    renderAuthGate();
    fireEvent.click(screen.getByRole("button", { name: /sign in with google/i }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Could not reach Google sign-in. Please try again."
      )
    );
  });

  it("re-enables the button after an error", async () => {
    mockSignInWithGoogle.mockRejectedValueOnce(new Error("failed"));
    renderAuthGate();
    fireEvent.click(screen.getByRole("button", { name: /sign in with google/i }));
    await waitFor(() => screen.getByRole("alert"));
    expect(screen.getByRole("button", { name: /sign in with google/i })).toBeEnabled();
  });

  // -------------------------------------------------------------------------
  // Join with a sync code (kid's tablet / kiosk)
  // -------------------------------------------------------------------------

  it("offers joining with a sync code only when the wizard asks for it", () => {
    renderAuthGate();
    expect(screen.queryByRole("button", { name: /join a family with a sync code/i })).toBeNull();
  });

  it("switches to the join step, then signs the device in anonymously", async () => {
    mockSignInAnonymously.mockResolvedValue(undefined);
    const onJoinWithCode = vi.fn();
    render(<AuthGate onAuthenticated={vi.fn()} onJoinWithCode={onJoinWithCode} />);

    fireEvent.click(screen.getByRole("button", { name: /join a family with a sync code/i }));

    expect(onJoinWithCode).toHaveBeenCalledOnce();
    await waitFor(() => expect(mockSignInAnonymously).toHaveBeenCalledOnce());
    expect(screen.getByRole("button", { name: /connecting/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /sign in with google/i })).toBeDisabled();
  });

  it("shows the error and re-enables both buttons if connecting fails", async () => {
    mockSignInAnonymously.mockRejectedValue(new Error("Could not connect this device: offline"));
    render(<AuthGate onAuthenticated={vi.fn()} onJoinWithCode={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: /join a family with a sync code/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("offline");
    expect(screen.getByRole("button", { name: /join a family with a sync code/i })).toBeEnabled();
  });

  it("falls back to a generic message for a non-Error failure", async () => {
    mockSignInAnonymously.mockRejectedValue("nope");
    render(<AuthGate onAuthenticated={vi.fn()} onJoinWithCode={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: /join a family with a sync code/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not connect this device");
  });
});
