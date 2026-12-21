/**
 * syncCodeService.ts
 *
 * Generates and consumes 6-character family sync codes backed by the
 * `sync_codes` Supabase table. Used to link a second device to an existing
 * family without sharing session tokens.
 */

import { getSupabaseClient } from "../lib/supabaseClient.js";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // exclude I, O, 0, 1 (confusable)
const CODE_LENGTH = 6;
const EXPIRY_HOURS = 24;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function generateRandomCode(): string {
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i++) {
    code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return code;
}

// ---------------------------------------------------------------------------
// generateSyncCode
// ---------------------------------------------------------------------------

/**
 * Inserts a new sync code row for the given family and returns the 6-character
 * code string. The code expires after 24 hours.
 *
 * Throws if Supabase is not configured or if the insert fails.
 */
export async function generateSyncCode(familyId: string): Promise<string> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Supabase is not configured");

  const code = generateRandomCode();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + EXPIRY_HOURS * 60 * 60 * 1000);

  const { error } = await client.from("sync_codes").insert({
    family_id: familyId,
    code,
    expires_at: expiresAt.toISOString(),
    used: false,
  });

  if (error) throw new Error(`Failed to generate sync code: ${error.message}`);

  return code;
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
 * else, the caller isn't signed in, or Supabase is not configured.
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
