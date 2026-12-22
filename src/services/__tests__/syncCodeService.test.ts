import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  generateSyncCode,
  consumeSyncCode,
  SYNC_CODE_EXPIRY_MINUTES,
  SYNC_CODE_LENGTH,
} from "../syncCodeService.js";

// ---------------------------------------------------------------------------
// Mock the Supabase client
// ---------------------------------------------------------------------------

vi.mock("../../lib/supabaseClient.js", () => ({
  getSupabaseClient: vi.fn(),
}));

import { getSupabaseClient } from "../../lib/supabaseClient.js";

const mockGetSupabaseClient = vi.mocked(getSupabaseClient);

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
  // Codes are issued server-side by the `issue_sync_code` RPC (crypto RNG,
  // 15-minute expiry, membership check). The client only relays the result.

  function makeIssueClient(result: { data: unknown; error: unknown }) {
    const rpc = vi.fn().mockResolvedValue(result);
    return { client: { rpc }, rpc };
  }

  it("returns the code the RPC issued", async () => {
    const { client } = makeIssueClient({ data: "XK4R2MP7", error: null });
    mockGetSupabaseClient.mockReturnValue(client as unknown as ReturnType<typeof getSupabaseClient>);

    expect(await generateSyncCode("family-uuid-123")).toBe("XK4R2MP7");
  });

  it("calls issue_sync_code with the family id", async () => {
    const { client, rpc } = makeIssueClient({ data: "XK4R2MP7", error: null });
    mockGetSupabaseClient.mockReturnValue(client as unknown as ReturnType<typeof getSupabaseClient>);

    await generateSyncCode("test-family-id");
    expect(rpc).toHaveBeenCalledWith("issue_sync_code", { p_family_id: "test-family-id" });
  });

  it("never writes to the sync_codes table directly", async () => {
    const from = vi.fn();
    const { client } = makeIssueClient({ data: "XK4R2MP7", error: null });
    mockGetSupabaseClient.mockReturnValue({ ...client, from } as unknown as ReturnType<typeof getSupabaseClient>);

    await generateSyncCode("fam");
    expect(from).not.toHaveBeenCalled();
  });

  it("exposes the code length and expiry the server uses", () => {
    expect(SYNC_CODE_LENGTH).toBe(8);
    expect(SYNC_CODE_EXPIRY_MINUTES).toBe(15);
  });

  it("throws when Supabase is not configured", async () => {
    mockGetSupabaseClient.mockReturnValue(null);

    await expect(generateSyncCode("fam")).rejects.toThrow("Supabase is not configured");
  });

  it("throws when the RPC returns an error", async () => {
    const { client } = makeIssueClient({ data: null, error: { message: "not a member of this family" } });
    mockGetSupabaseClient.mockReturnValue(client as unknown as ReturnType<typeof getSupabaseClient>);

    await expect(generateSyncCode("fam")).rejects.toThrow(
      "Failed to generate sync code: not a member of this family"
    );
  });

  it("throws when the RPC returns something that isn't a code", async () => {
    const { client } = makeIssueClient({ data: null, error: null });
    mockGetSupabaseClient.mockReturnValue(client as unknown as ReturnType<typeof getSupabaseClient>);

    await expect(generateSyncCode("fam")).rejects.toThrow("unexpected response");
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

    expect(await consumeSyncCode("ABCD2345")).toBe("fam-uuid");
  });

  it("calls the RPC with the code normalised to uppercase, trimmed", async () => {
    const { client, rpc } = makeRpcClient({ data: "fam-uuid", error: null });
    mockGetSupabaseClient.mockReturnValue(client as unknown as ReturnType<typeof getSupabaseClient>);

    await consumeSyncCode("  abcd2345  ");
    expect(rpc).toHaveBeenCalledWith("consume_sync_code", { p_code: "ABCD2345" });
  });

  it("returns null when the RPC resolves null data (invalid, expired, or already used)", async () => {
    const { client } = makeRpcClient({ data: null, error: null });
    mockGetSupabaseClient.mockReturnValue(client as unknown as ReturnType<typeof getSupabaseClient>);

    expect(await consumeSyncCode("XXXXXXXX")).toBeNull();
  });

  it("returns null when the RPC call errors", async () => {
    const { client } = makeRpcClient({ data: null, error: { message: "network error" } });
    mockGetSupabaseClient.mockReturnValue(client as unknown as ReturnType<typeof getSupabaseClient>);

    expect(await consumeSyncCode("ABCD2345")).toBeNull();
  });

  it("returns null when Supabase is not configured", async () => {
    mockGetSupabaseClient.mockReturnValue(null);

    expect(await consumeSyncCode("ABCD2345")).toBeNull();
  });
});
