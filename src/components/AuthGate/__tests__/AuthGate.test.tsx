import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act, cleanup } from "@testing-library/react";
import { AuthGate } from "../AuthGate.js";

// ---------------------------------------------------------------------------
// Mock authEmailService
// ---------------------------------------------------------------------------

vi.mock("../../../services/authEmailService.js", () => ({
  signInWithGoogle: vi.fn(),
}));

import { signInWithGoogle } from "../../../services/authEmailService.js";

const mockSignInWithGoogle = vi.mocked(signInWithGoogle);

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
});
