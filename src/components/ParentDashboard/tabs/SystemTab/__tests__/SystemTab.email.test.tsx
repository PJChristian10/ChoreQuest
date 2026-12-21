import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { SystemTab } from "../SystemTab.js";
import { GameProvider } from "../../../../../state/GameContext.js";
import { SEED_STATE } from "../../../../../state/seed.js";

// ---------------------------------------------------------------------------
// Mock authEmailService
// ---------------------------------------------------------------------------

vi.mock("../../../../../services/authEmailService.js", () => ({
  linkEmailToAnonymous: vi.fn(),
}));

import { linkEmailToAnonymous } from "../../../../../services/authEmailService.js";

const mockLinkEmail = vi.mocked(linkEmailToAnonymous);

// ---------------------------------------------------------------------------
// Mock useAuthStatus so we can control auth state per test
// ---------------------------------------------------------------------------

vi.mock("../../../../../state/GameContext.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../../../state/GameContext.js")>();
  return {
    ...actual,
    useAuthStatus: vi.fn().mockReturnValue("anonymous"),
  };
});

import { useAuthStatus } from "../../../../../state/GameContext.js";

const mockUseAuthStatus = vi.mocked(useAuthStatus);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function renderSystemTab() {
  return render(
    <GameProvider skipSync={true} initialState={SEED_STATE}>
      <SystemTab />
    </GameProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockUseAuthStatus.mockReturnValue("anonymous");
});

afterEach(() => {
  cleanup();
});

// ---------------------------------------------------------------------------
// Visibility
// ---------------------------------------------------------------------------

describe("SystemTab — Link Family Email section visibility", () => {
  it("shows the section when authStatus is 'anonymous'", () => {
    mockUseAuthStatus.mockReturnValue("anonymous");
    renderSystemTab();
    expect(screen.getByRole("heading", { name: /family email/i })).toBeInTheDocument();
  });

  it("shows the section when authStatus is 'authenticated'", () => {
    mockUseAuthStatus.mockReturnValue("authenticated");
    renderSystemTab();
    expect(screen.getByRole("heading", { name: /family email/i })).toBeInTheDocument();
  });

  it("hides the section when authStatus is 'loading'", () => {
    mockUseAuthStatus.mockReturnValue("loading");
    renderSystemTab();
    expect(screen.queryByRole("heading", { name: /family email/i })).not.toBeInTheDocument();
  });

  it("hides the section when authStatus is 'unauthenticated'", () => {
    mockUseAuthStatus.mockReturnValue("unauthenticated");
    renderSystemTab();
    expect(screen.queryByRole("heading", { name: /family email/i })).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Authenticated state
// ---------------------------------------------------------------------------

describe("SystemTab — Link Family Email — authenticated", () => {
  it("shows a confirmation message instead of the email form", () => {
    mockUseAuthStatus.mockReturnValue("authenticated");
    renderSystemTab();
    expect(
      screen.queryByLabelText("Family email address to link")
    ).not.toBeInTheDocument();
    expect(screen.getByText(/linked to an email address/i)).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Anonymous state — form interactions
// ---------------------------------------------------------------------------

describe("SystemTab — Link Family Email — anonymous", () => {
  it("renders the email input and Link Email button", () => {
    renderSystemTab();
    expect(screen.getByLabelText("Family email address to link")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /link email/i })).toBeInTheDocument();
  });

  it("'Link Email' button is disabled when the email field is empty", () => {
    renderSystemTab();
    expect(screen.getByRole("button", { name: /link email/i })).toBeDisabled();
  });

  it("'Link Email' button is disabled for an invalid email", () => {
    renderSystemTab();
    fireEvent.change(screen.getByLabelText("Family email address to link"), {
      target: { value: "not-valid" },
    });
    expect(screen.getByRole("button", { name: /link email/i })).toBeDisabled();
  });

  it("'Link Email' button is enabled for a valid email", () => {
    renderSystemTab();
    fireEvent.change(screen.getByLabelText("Family email address to link"), {
      target: { value: "family@example.com" },
    });
    expect(screen.getByRole("button", { name: /link email/i })).toBeEnabled();
  });

  it("calls linkEmailToAnonymous with the trimmed email on click", async () => {
    mockLinkEmail.mockResolvedValueOnce(undefined);
    renderSystemTab();
    fireEvent.change(screen.getByLabelText("Family email address to link"), {
      target: { value: "  family@example.com  " },
    });
    fireEvent.click(screen.getByRole("button", { name: /link email/i }));
    await waitFor(() =>
      expect(mockLinkEmail).toHaveBeenCalledWith("family@example.com")
    );
  });

  it("shows the success message after linkEmailToAnonymous resolves", async () => {
    mockLinkEmail.mockResolvedValueOnce(undefined);
    renderSystemTab();
    fireEvent.change(screen.getByLabelText("Family email address to link"), {
      target: { value: "family@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: /link email/i }));
    await waitFor(() =>
      expect(screen.getByText(/check your email for a confirmation link/i)).toBeInTheDocument()
    );
  });

  it("hides the form after a successful send", async () => {
    mockLinkEmail.mockResolvedValueOnce(undefined);
    renderSystemTab();
    fireEvent.change(screen.getByLabelText("Family email address to link"), {
      target: { value: "family@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: /link email/i }));
    await waitFor(() =>
      expect(
        screen.queryByLabelText("Family email address to link")
      ).not.toBeInTheDocument()
    );
  });

  it("shows an error alert when linkEmailToAnonymous throws", async () => {
    mockLinkEmail.mockRejectedValueOnce(new Error("User not found"));
    renderSystemTab();
    fireEvent.change(screen.getByLabelText("Family email address to link"), {
      target: { value: "family@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: /link email/i }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("User not found")
    );
  });

  it("shows a fallback error message when a non-Error is thrown", async () => {
    mockLinkEmail.mockRejectedValueOnce("oops");
    renderSystemTab();
    fireEvent.change(screen.getByLabelText("Family email address to link"), {
      target: { value: "family@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: /link email/i }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Failed to send confirmation email. Please try again."
      )
    );
  });
});
