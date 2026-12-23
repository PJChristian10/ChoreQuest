import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  signInWithGoogle,
  signInAnonymously,
  sendOtp,
  verifyOtp,
  getSessionUser,
  linkEmailToAnonymous,
  signOut,
} from "../authEmailService.js";

// ---------------------------------------------------------------------------
// Mock the Supabase client
// ---------------------------------------------------------------------------

vi.mock("../../lib/supabaseClient.js", () => ({
  getSupabaseClient: vi.fn(),
}));

import { getSupabaseClient } from "../../lib/supabaseClient.js";

const mockGetSupabaseClient = vi.mocked(getSupabaseClient);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeMockAuth(overrides: Record<string, unknown> = {}) {
  return {
    signInWithOAuth: vi.fn().mockResolvedValue({ error: null }),
    signInAnonymously: vi.fn().mockResolvedValue({ error: null }),
    signInWithOtp: vi.fn().mockResolvedValue({ error: null }),
    verifyOtp: vi.fn().mockResolvedValue({
      data: { user: null, session: null },
      error: null,
    }),
    getSession: vi.fn().mockResolvedValue({
      data: { session: null },
      error: null,
    }),
    updateUser: vi.fn().mockResolvedValue({ data: {}, error: null }),
    signOut: vi.fn().mockResolvedValue({ error: null }),
    ...overrides,
  };
}

function makeMockClient(authOverrides: Record<string, unknown> = {}) {
  return { auth: makeMockAuth(authOverrides) };
}

function makeUser(overrides: Record<string, unknown> = {}) {
  return {
    id: "user-uuid-123",
    email: "parent@example.com",
    is_anonymous: false,
    ...overrides,
  };
}

function makeSession(userOverrides: Record<string, unknown> = {}) {
  return { user: makeUser(userOverrides) };
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// signInWithGoogle
// ---------------------------------------------------------------------------

describe("signInWithGoogle", () => {
  it("calls signInWithOAuth with provider 'google'", async () => {
    const signInFn = vi.fn().mockResolvedValue({ error: null });
    mockGetSupabaseClient.mockReturnValue(
      { auth: makeMockAuth({ signInWithOAuth: signInFn }) } as unknown as ReturnType<typeof getSupabaseClient>
    );

    await signInWithGoogle();

    expect(signInFn).toHaveBeenCalledOnce();
    const call = signInFn.mock.calls[0]![0] as { provider: string };
    expect(call.provider).toBe("google");
  });

  it("resolves without error on success", async () => {
    mockGetSupabaseClient.mockReturnValue(
      makeMockClient() as unknown as ReturnType<typeof getSupabaseClient>
    );

    await expect(signInWithGoogle()).resolves.toBeUndefined();
  });

  it("throws with Supabase error message when sign-in fails", async () => {
    mockGetSupabaseClient.mockReturnValue(
      {
        auth: makeMockAuth({
          signInWithOAuth: vi.fn().mockResolvedValue({
            error: { message: "OAuth provider not enabled" },
          }),
        }),
      } as unknown as ReturnType<typeof getSupabaseClient>
    );

    await expect(signInWithGoogle()).rejects.toThrow(
      "Failed to sign in with Google: OAuth provider not enabled"
    );
  });

  it("throws when Supabase is not configured", async () => {
    mockGetSupabaseClient.mockReturnValue(null);

    await expect(signInWithGoogle()).rejects.toThrow("Supabase is not configured");
  });
});

// ---------------------------------------------------------------------------
// sendOtp
// ---------------------------------------------------------------------------

describe("sendOtp", () => {
  it("calls signInWithOtp with the email and shouldCreateUser: true", async () => {
    const mockAuth = makeMockAuth();
    mockGetSupabaseClient.mockReturnValue(
      makeMockClient() as unknown as ReturnType<typeof getSupabaseClient>
    );
    // Re-get after mock is set
    const client = makeMockClient({ signInWithOtp: mockAuth.signInWithOtp });
    mockGetSupabaseClient.mockReturnValue(
      client as unknown as ReturnType<typeof getSupabaseClient>
    );

    await sendOtp("parent@example.com");

    expect(mockAuth.signInWithOtp).toHaveBeenCalledWith({
      email: "parent@example.com",
      options: { shouldCreateUser: true },
    });
  });

  it("resolves without error on success", async () => {
    mockGetSupabaseClient.mockReturnValue(
      makeMockClient() as unknown as ReturnType<typeof getSupabaseClient>
    );

    await expect(sendOtp("parent@example.com")).resolves.toBeUndefined();
  });

  it("throws with Supabase error message when request fails", async () => {
    const mockAuth = makeMockAuth({
      signInWithOtp: vi
        .fn()
        .mockResolvedValue({ error: { message: "Email rate limit exceeded" } }),
    });
    mockGetSupabaseClient.mockReturnValue(
      { auth: mockAuth } as unknown as ReturnType<typeof getSupabaseClient>
    );

    await expect(sendOtp("parent@example.com")).rejects.toThrow(
      "Failed to send OTP: Email rate limit exceeded"
    );
  });

  it("throws when Supabase is not configured", async () => {
    mockGetSupabaseClient.mockReturnValue(null);

    await expect(sendOtp("parent@example.com")).rejects.toThrow(
      "Supabase is not configured"
    );
  });
});

// ---------------------------------------------------------------------------
// verifyOtp
// ---------------------------------------------------------------------------

describe("verifyOtp", () => {
  it("calls verifyOtp with email, token, and type 'email'", async () => {
    const verifyFn = vi.fn().mockResolvedValue({
      data: { user: makeUser(), session: {} },
      error: null,
    });
    mockGetSupabaseClient.mockReturnValue(
      { auth: makeMockAuth({ verifyOtp: verifyFn }) } as unknown as ReturnType<
        typeof getSupabaseClient
      >
    );

    await verifyOtp("parent@example.com", "123456");

    expect(verifyFn).toHaveBeenCalledWith({
      email: "parent@example.com",
      token: "123456",
      type: "email",
    });
  });

  it("returns a SessionUser with uid, email, and isAnonymous: false on success", async () => {
    mockGetSupabaseClient.mockReturnValue(
      {
        auth: makeMockAuth({
          verifyOtp: vi.fn().mockResolvedValue({
            data: { user: makeUser(), session: {} },
            error: null,
          }),
        }),
      } as unknown as ReturnType<typeof getSupabaseClient>
    );

    const result = await verifyOtp("parent@example.com", "123456");

    expect(result).toEqual({
      uid: "user-uuid-123",
      email: "parent@example.com",
      isAnonymous: false,
    });
  });

  it("returns null email when user.email is undefined", async () => {
    const user = makeUser({ email: undefined });
    mockGetSupabaseClient.mockReturnValue(
      {
        auth: makeMockAuth({
          verifyOtp: vi
            .fn()
            .mockResolvedValue({ data: { user, session: {} }, error: null }),
        }),
      } as unknown as ReturnType<typeof getSupabaseClient>
    );

    const result = await verifyOtp("parent@example.com", "123456");

    expect(result.email).toBeNull();
  });

  it("throws with Supabase error message when verification fails", async () => {
    mockGetSupabaseClient.mockReturnValue(
      {
        auth: makeMockAuth({
          verifyOtp: vi.fn().mockResolvedValue({
            data: { user: null, session: null },
            error: { message: "Token has expired or is invalid" },
          }),
        }),
      } as unknown as ReturnType<typeof getSupabaseClient>
    );

    await expect(verifyOtp("parent@example.com", "000000")).rejects.toThrow(
      "Token has expired or is invalid"
    );
  });

  it("throws a fallback message when error is null but user is missing", async () => {
    mockGetSupabaseClient.mockReturnValue(
      {
        auth: makeMockAuth({
          verifyOtp: vi.fn().mockResolvedValue({
            data: { user: null, session: null },
            error: null,
          }),
        }),
      } as unknown as ReturnType<typeof getSupabaseClient>
    );

    await expect(verifyOtp("parent@example.com", "123456")).rejects.toThrow(
      "OTP verification failed"
    );
  });

  it("throws when Supabase is not configured", async () => {
    mockGetSupabaseClient.mockReturnValue(null);

    await expect(verifyOtp("parent@example.com", "123456")).rejects.toThrow(
      "Supabase is not configured"
    );
  });
});

// ---------------------------------------------------------------------------
// getSessionUser
// ---------------------------------------------------------------------------

describe("getSessionUser", () => {
  it("returns a SessionUser for an email-authenticated user", async () => {
    mockGetSupabaseClient.mockReturnValue(
      {
        auth: makeMockAuth({
          getSession: vi.fn().mockResolvedValue({
            data: { session: makeSession() },
            error: null,
          }),
        }),
      } as unknown as ReturnType<typeof getSupabaseClient>
    );

    const result = await getSessionUser();

    expect(result).toEqual({
      uid: "user-uuid-123",
      email: "parent@example.com",
      isAnonymous: false,
    });
  });

  it("returns isAnonymous: true for an anonymous user", async () => {
    const anonUser = makeUser({
      email: undefined,
      is_anonymous: true,
    });
    mockGetSupabaseClient.mockReturnValue(
      {
        auth: makeMockAuth({
          getSession: vi.fn().mockResolvedValue({
            data: { session: { user: anonUser } },
            error: null,
          }),
        }),
      } as unknown as ReturnType<typeof getSupabaseClient>
    );

    const result = await getSessionUser();

    expect(result).toEqual({
      uid: "user-uuid-123",
      email: null,
      isAnonymous: true,
    });
  });

  it("defaults isAnonymous to false when is_anonymous field is absent", async () => {
    const userWithoutField = { id: "uid-no-flag", email: "x@x.com" };
    mockGetSupabaseClient.mockReturnValue(
      {
        auth: makeMockAuth({
          getSession: vi.fn().mockResolvedValue({
            data: { session: { user: userWithoutField } },
            error: null,
          }),
        }),
      } as unknown as ReturnType<typeof getSupabaseClient>
    );

    const result = await getSessionUser();

    expect(result?.isAnonymous).toBe(false);
  });

  it("returns null when there is no session", async () => {
    mockGetSupabaseClient.mockReturnValue(
      {
        auth: makeMockAuth({
          getSession: vi.fn().mockResolvedValue({
            data: { session: null },
            error: null,
          }),
        }),
      } as unknown as ReturnType<typeof getSupabaseClient>
    );

    expect(await getSessionUser()).toBeNull();
  });

  it("returns null when getSession returns an error", async () => {
    mockGetSupabaseClient.mockReturnValue(
      {
        auth: makeMockAuth({
          getSession: vi.fn().mockResolvedValue({
            data: { session: null },
            error: { message: "network error" },
          }),
        }),
      } as unknown as ReturnType<typeof getSupabaseClient>
    );

    expect(await getSessionUser()).toBeNull();
  });

  it("returns null when Supabase is not configured", async () => {
    mockGetSupabaseClient.mockReturnValue(null);

    expect(await getSessionUser()).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// linkEmailToAnonymous
// ---------------------------------------------------------------------------

describe("linkEmailToAnonymous", () => {
  it("calls auth.updateUser with the given email", async () => {
    const updateFn = vi.fn().mockResolvedValue({ data: {}, error: null });
    mockGetSupabaseClient.mockReturnValue(
      { auth: makeMockAuth({ updateUser: updateFn }) } as unknown as ReturnType<
        typeof getSupabaseClient
      >
    );

    await linkEmailToAnonymous("parent@example.com");

    expect(updateFn).toHaveBeenCalledWith({ email: "parent@example.com" });
  });

  it("resolves without error on success", async () => {
    mockGetSupabaseClient.mockReturnValue(
      makeMockClient() as unknown as ReturnType<typeof getSupabaseClient>
    );

    await expect(
      linkEmailToAnonymous("parent@example.com")
    ).resolves.toBeUndefined();
  });

  it("throws with Supabase error message when update fails", async () => {
    mockGetSupabaseClient.mockReturnValue(
      {
        auth: makeMockAuth({
          updateUser: vi
            .fn()
            .mockResolvedValue({ error: { message: "User not found" } }),
        }),
      } as unknown as ReturnType<typeof getSupabaseClient>
    );

    await expect(
      linkEmailToAnonymous("parent@example.com")
    ).rejects.toThrow("Failed to link email: User not found");
  });

  it("throws when Supabase is not configured", async () => {
    mockGetSupabaseClient.mockReturnValue(null);

    await expect(
      linkEmailToAnonymous("parent@example.com")
    ).rejects.toThrow("Supabase is not configured");
  });
});

// ---------------------------------------------------------------------------
// signOut
// ---------------------------------------------------------------------------

describe("signOut", () => {
  it("calls auth.signOut()", async () => {
    const signOutFn = vi.fn().mockResolvedValue({ error: null });
    mockGetSupabaseClient.mockReturnValue(
      {
        auth: makeMockAuth({ signOut: signOutFn }),
      } as unknown as ReturnType<typeof getSupabaseClient>
    );

    await signOut();

    expect(signOutFn).toHaveBeenCalledOnce();
  });

  it("resolves without error on success", async () => {
    mockGetSupabaseClient.mockReturnValue(
      makeMockClient() as unknown as ReturnType<typeof getSupabaseClient>
    );

    await expect(signOut()).resolves.toBeUndefined();
  });

  it("throws with Supabase error message when sign-out fails", async () => {
    mockGetSupabaseClient.mockReturnValue(
      {
        auth: makeMockAuth({
          signOut: vi
            .fn()
            .mockResolvedValue({ error: { message: "Session not found" } }),
        }),
      } as unknown as ReturnType<typeof getSupabaseClient>
    );

    await expect(signOut()).rejects.toThrow(
      "Failed to sign out: Session not found"
    );
  });

  it("throws when Supabase is not configured", async () => {
    mockGetSupabaseClient.mockReturnValue(null);

    await expect(signOut()).rejects.toThrow("Supabase is not configured");
  });
});

// ---------------------------------------------------------------------------
// signInAnonymously
// ---------------------------------------------------------------------------

describe("signInAnonymously", () => {
  it("signs the device in without an account", async () => {
    const fn = vi.fn().mockResolvedValue({ error: null });
    mockGetSupabaseClient.mockReturnValue(
      { auth: makeMockAuth({ signInAnonymously: fn }) } as unknown as ReturnType<typeof getSupabaseClient>
    );

    await expect(signInAnonymously()).resolves.toBeUndefined();
    expect(fn).toHaveBeenCalledOnce();
  });

  it("throws a readable error when Supabase refuses", async () => {
    mockGetSupabaseClient.mockReturnValue(
      { auth: makeMockAuth({ signInAnonymously: vi.fn().mockResolvedValue({ error: { message: "disabled" } }) }) } as unknown as ReturnType<typeof getSupabaseClient>
    );

    await expect(signInAnonymously()).rejects.toThrow("Could not connect this device: disabled");
  });

  it("throws when Supabase is not configured", async () => {
    mockGetSupabaseClient.mockReturnValue(null);
    await expect(signInAnonymously()).rejects.toThrow("Supabase is not configured");
  });
});
