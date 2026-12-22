/**
 * syncCodeService.ts
 *
 * Issues and consumes 8-character family sync codes via Supabase RPCs
 * (`issue_sync_code`, `consume_sync_code`). Used to link a second device to an existing
 * family without sharing session tokens.
 */

import { getSupabaseClient } from "../lib/supabaseClient.js";

// ---------------------------------------------------------------------------
// Constants (must match supabase/migrations/20261221000000_harden_sync_codes.sql)
// ---------------------------------------------------------------------------

export const SYNC_CODE_LENGTH = 8;
export const SYNC_CODE_EXPIRY_MINUTES = 15;

// ---------------------------------------------------------------------------
// generateSyncCode
// ---------------------------------------------------------------------------

/**
 * Asks the server to issue a new sync code for the given family and returns it.
 *
 * The `issue_sync_code` RPC (SECURITY DEFINER) checks that the caller belongs
 * to the family, draws the code from a cryptographic RNG, sets a 15-minute
 * expiry and cancels the family's previous unused code. Clients cannot write
 * to `sync_codes` directly.
 *
 * Throws if Supabase is not configured or the RPC fails.
 */
export async function generateSyncCode(familyId: string): Promise<string> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Supabase is not configured");

  const { data, error } = await client.rpc("issue_sync_code", {
    p_family_id: familyId,
  });

  if (error) throw new Error(`Failed to generate sync code: ${error.message}`);
  if (typeof data !== "string" || data.length !== SYNC_CODE_LENGTH) {
    throw new Error("Failed to generate sync code: unexpected response");
  }

  return data;
}

// ---------------------------------------------------------------------------
// consumeSyncCode
// ---------------------------------------------------------------------------

/**
 * Atomically validates and consumes a sync code via the `consume_sync_code`
 * Postgres RPC (SECURITY DEFINER), and returns the associated `family_id`.
 *
 * The RPC does the validate-then-mark-used step as a single UPDATE, so two
 * devices redeeming the same code concurrently cannot both succeed — the
 * loser's UPDATE matches zero rows. It also inserts the caller into
 * `family_members` for that family_id.
 *
 * Returns `null` if the code is invalid, expired, already used by someone
 * else, the caller has made too many failed attempts (5 per 10 minutes), the
 * caller isn't signed in, or Supabase is not configured.
 */
export async function consumeSyncCode(code: string): Promise<string | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  const normalized = code.trim().toUpperCase();

  const { data, error } = await client.rpc("consume_sync_code", {
    p_code: normalized,
  });

  if (error) return null;

  return (data as string | null) ?? null;
}
