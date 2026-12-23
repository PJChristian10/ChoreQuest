/**
 * authEmailService.ts
 *
 * Supabase authentication for family identity.
 * All Supabase auth calls are centralised here — no other file imports
 * from @supabase/supabase-js directly.
 *
 * Primary flow:
 *  1. signInWithGoogle()      → Redirects to Google OAuth, returns to app
 *
 * Fallback / migration flows:
 *  2. sendOtp(email)          → Supabase sends 6-digit code to email
 *  3. verifyOtp(email, token) → Validates code, returns SessionUser
 *  4. getSessionUser()        → Returns current session user (or null)
 *  5. linkEmailToAnonymous()  → Promotes anonymous user to email identity
 *  6. signOut()               → Clears local session
 */

import { getSupabaseClient } from "../lib/supabaseClient.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface SessionUser {
  /** Supabase user UUID — used as family_id */
  readonly uid: string;
  /** Email address, or null for anonymous users */
  readonly email: string | null;
  /** True for anonymous users who have not yet linked an email */
  readonly isAnonymous: boolean;
}

// ---------------------------------------------------------------------------
// signInWithGoogle
// ---------------------------------------------------------------------------

/**
 * Initiates Google OAuth sign-in via Supabase.
 * Redirects the browser to Google's consent screen; on completion Supabase
 * redirects back to the app's origin, which triggers onAuthStateChange with
 * a SIGNED_IN event — no additional handling needed in the component.
 * Throws if Supabase is not configured or the request fails.
 */
export async function signInWithGoogle(): Promise<void> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Supabase is not configured");

  const options =
    typeof window !== "undefined" ? { redirectTo: window.location.origin } : {};

  const { error } = await client.auth.signInWithOAuth({
    provider: "google",
    options,
  });

  if (error) throw new Error(`Failed to sign in with Google: ${error.message}`);
}

// ---------------------------------------------------------------------------
// signInAnonymously
// ---------------------------------------------------------------------------

/**
 * Signs this device in without any account, so it can join an existing
 * family with a sync code (a kid's tablet or the kiosk). The device only
 * ever sees the family it joins: RLS checks its family_members row.
 * Throws if Supabase is not configured or the request fails.
 */
export async function signInAnonymously(): Promise<void> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Supabase is not configured");

  const { error } = await client.auth.signInAnonymously();
  if (error) throw new Error(`Could not connect this device: ${error.message}`);
}

// ---------------------------------------------------------------------------
// sendOtp
// ---------------------------------------------------------------------------

/**
 * Sends a 6-digit OTP to the given email address.
 * Creates a new user account if none exists for that email.
 * Throws if Supabase is not configured or the request fails.
 */
export async function sendOtp(email: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Supabase is not configured");

  const { error } = await client.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: true },
  });

  if (error) throw new Error(`Failed to send OTP: ${error.message}`);
}

// ---------------------------------------------------------------------------
// verifyOtp
// ---------------------------------------------------------------------------

/**
 * Verifies the 6-digit OTP entered by the user.
 * Returns the authenticated SessionUser on success.
 * Throws if verification fails or Supabase is not configured.
 */
export async function verifyOtp(
  email: string,
  token: string
): Promise<SessionUser> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Supabase is not configured");

  const { data, error } = await client.auth.verifyOtp({
    email,
    token,
    type: "email",
  });

  if (error || !data.user) {
    throw new Error(error?.message ?? "OTP verification failed");
  }

  return {
    uid: data.user.id,
    email: data.user.email ?? null,
    isAnonymous: false,
  };
}

// ---------------------------------------------------------------------------
// getSessionUser
// ---------------------------------------------------------------------------

/**
 * Returns the current session user, or null if no active session exists.
 * Distinguishes email-authenticated users from anonymous users via the
 * `is_anonymous` field on the Supabase user object.
 */
export async function getSessionUser(): Promise<SessionUser | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  const {
    data: { session },
    error,
  } = await client.auth.getSession();

  if (error || !session?.user) return null;

  const user = session.user;
  // `is_anonymous` is present in Supabase JS v2 but not in all type definitions
  const isAnonymous =
    (user as unknown as { is_anonymous?: boolean }).is_anonymous ?? false;

  return {
    uid: user.id,
    email: user.email ?? null,
    isAnonymous,
  };
}

// ---------------------------------------------------------------------------
// linkEmailToAnonymous
// ---------------------------------------------------------------------------

/**
 * Links an email address to the currently signed-in anonymous user.
 * Supabase sends a confirmation email; the user must click it to complete
 * the link. Crucially, the user's UID (and therefore family_id) is preserved —
 * no data migration is needed after confirmation.
 * Throws if Supabase is not configured or the update request fails.
 */
export async function linkEmailToAnonymous(email: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Supabase is not configured");

  const { error } = await client.auth.updateUser({ email });
  if (error) throw new Error(`Failed to link email: ${error.message}`);
}

// ---------------------------------------------------------------------------
// signOut
// ---------------------------------------------------------------------------

/**
 * Signs out the current user and clears the local session.
 * Throws if Supabase is not configured or sign-out fails.
 */
export async function signOut(): Promise<void> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Supabase is not configured");

  const { error } = await client.auth.signOut();
  if (error) throw new Error(`Failed to sign out: ${error.message}`);
}
