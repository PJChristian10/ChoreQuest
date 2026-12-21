import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { generateSyncCode, consumeSyncCode } from "../syncCodeService.js";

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

function makeMockClient(overrides: Record<string, unknown> = {}) {
  return {
    from: vi.fn().mockReturnValue({
      insert: vi.fn().mockResolvedValue({ error: null }),
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
      update: vi.fn().mockReturnThis(),
    }),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// generateSyncCode
// ---------------------------------------------------------------------------

describe("generateSyncCode", () => {
  it("returns a 6-character uppercase code on success", async () => {
    const mockInsert = vi.fn().mockResolvedValue({ error: null });
    const mockClient = {
      from: vi.fn().mockReturnValue({ insert: mockInsert }),
    };
    mockGetSupabaseClient.mockReturnValue(mockClient as unknown as ReturnType<typeof getSupabaseClient>);

    const code = await generateSyncCode("family-uuid-123");

    expect(code).toHaveLength(6);
    expect(code).toMatch(/^[A-Z2-9]{6}$/);
  });

  it("inserts the correct row shape into sync_codes", async () => {
    const mockInsert = vi.fn().mockResolvedValue({ error: null });
    const mockClient = {
      from: vi.fn().mockReturnValue({ insert: mockInsert }),
    };
    mockGetSupabaseClient.mockReturnValue(mockClient as unknown as ReturnType<typeof getSupabaseClient>);

    const familyId = "test-family-id";
    await generateSyncCode(familyId);

    expect(mockClient.from).toHaveBeenCalledWith("sync_codes");
    const inserted = mockInsert.mock.calls[0]![0] as Record<string, unknown>;
    expect(inserted.family_id).toBe(familyId);
    expect(typeof inserted.code).toBe("string");
    expect((inserted.code as string).length).toBe(6);
    expect(inserted.used).toBe(false);
    expect(typeof inserted.expires_at).toBe("string");
  });

  it("sets expires_at approximately 24 hours in the future", async () => {
    const mockInsert = vi.fn().mockResolvedValue({ error: null });
    const mockClient = {
      from: vi.fn().mockReturnValue({ insert: mockInsert }),
    };
    mockGetSupabaseClient.mockReturnValue(mockClient as unknown as ReturnType<typeof getSupabaseClient>);

    const before = Date.now();
    await generateSyncCode("fam");
    const after = Date.now();

    const inserted = mockInsert.mock.calls[0]![0] as Record<string, unknown>;
    const expiresMs = new Date(inserted.expires_at as string).getTime();
    const expectedMs = before + 24 * 60 * 60 * 1000;
    // Allow 1 second of drift
    expect(expiresMs).toBeGreaterThanOrEqual(expectedMs - 1000);
    expect(expiresMs).toBeLessThanOrEqual(after + 24 * 60 * 60 * 1000 + 1000);
  });

  it("throws when Supabase is not configured", async () => {
    mockGetSupabaseClient.mockReturnValue(null);

    await expect(generateSyncCode("fam")).rejects.toThrow("Supabase is not configured");
  });

  it("throws when the insert returns an error", async () => {
    const mockInsert = vi.fn().mockResolvedValue({ error: { message: "RLS denied" } });
    const mockClient = {
      from: vi.fn().mockReturnValue({ insert: mockInsert }),
    };
    mockGetSupabaseClient.mockReturnValue(mockClient as unknown as ReturnType<typeof getSupabaseClient>);

    await expect(generateSyncCode("fam")).rejects.toThrow("Failed to generate sync code: RLS denied");
  });

  it("generates different codes on successive calls", async () => {
    const mockInsert = vi.fn().mockResolvedValue({ error: null });
    const mockClient = {
      from: vi.fn().mockReturnValue({ insert: mockInsert }),
    };
    mockGetSupabaseClient.mockReturnValue(mockClient as unknown as ReturnType<typeof getSupabaseClient>);

    const codes = await Promise.all([
      generateSyncCode("fam"),
      generateSyncCode("fam"),
      generateSyncCode("fam"),
    ]);

    // Not guaranteed, but the probability of all three being identical is ~(1/34^6)^2
    const unique = new Set(codes);
    expect(unique.size).toBeGreaterThan(1);
  });
});

// ---------------------------------------------------------------------------
// consumeSyncCode
// ---------------------------------------------------------------------------

describe("consumeSyncCode", () => {
  // consumeSyncCode is now a thin wrapper around the `consume_sync_code`
  // Postgres RPC (SECURITY DEFINER, atomic). Validation of not-found/used/
  // expired all happens server-side and is exercised by the SQL migration,
  // not here — the client only has to handle the RPC's data/error shape.

  function makeRpcClient(result: { data: unknown; error: unknown }) {
    const rpc = vi.fn().mockResolvedValue(result);
    return { client: { rpc }, rpc };
  }

  it("returns the family_id when the RPC resolves one", async () => {
    const { client } = makeRpcClient({ data: "fam-uuid", error: null });
    mockGetSupabaseClient.mockReturnValue(client as unknown as ReturnType<typeof getSupabaseClient>);

    expect(await consumeSyncCode("ABC123")).toBe("fam-uuid");
  });

  it("calls the RPC with the code normalised to uppercase, trimmed", async () => {
    const { client, rpc } = makeRpcClient({ data: "fam-uuid", error: null });
    mockGetSupabaseClient.mockReturnValue(client as unknown as ReturnType<typeof getSupabaseClient>);

    await consumeSyncCode("  abc123  ");
    expect(rpc).toHaveBeenCalledWith("consume_sync_code", { p_code: "ABC123" });
  });

  it("returns null when the RPC resolves null data (invalid, expired, or already used)", async () => {
    const { client } = makeRpcClient({ data: null, error: null });
    mockGetSupabaseClient.mockReturnValue(client as unknown as ReturnType<typeof getSupabaseClient>);

    expect(await consumeSyncCode("XXXXXX")).toBeNull();
  });

  it("returns null when the RPC call errors", async () => {
    const { client } = makeRpcClient({ data: null, error: { message: "network error" } });
    mockGetSupabaseClient.mockReturnValue(client as unknown as ReturnType<typeof getSupabaseClient>);

    expect(await consumeSyncCode("ABC123")).toBeNull();
  });

  it("returns null when Supabase is not configured", async () => {
    mockGetSupabaseClient.mockReturnValue(null);

    expect(await consumeSyncCode("ABC123")).toBeNull();
  });
});
