"use server";

import { isRedirectError } from "next/dist/client/components/redirect-error";
import { z } from "zod";
import { signIn } from "@/lib/auth";
import { getDb } from "@/db";
import { createUserWithPassword } from "@/lib/users";
import { mapAuthError } from "@/lib/auth/errors";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "@/lib/passwords";
import { checkThrottle, recordFailure } from "@/lib/auth/throttle";
import { clientIpFromHeaders } from "@/lib/auth/clientIp";
import { headers } from "next/headers";

async function clientIp(): Promise<string | null> {
  return clientIpFromHeaders(await headers());
}

/**
 * Shown whenever a throttle trips. Deliberately identical for "this account is
 * locked" and "this IP is locked" so the response cannot be used to probe which
 * dimension was hit, or whether the account exists at all.
 */
const THROTTLED_MESSAGE = "Too many attempts. Wait a few minutes and try again.";

// Bounds matter here, not just minimums: scrypt hashes the whole input, so an
// unbounded password on a public endpoint is a CPU/memory amplifier (audit
// F-005). Email and name are capped for the same reason.
const inputSchema = z.object({
  email: z.string().email().max(320),
  password: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH),
  name: z.string().max(200).optional()
});

export type AuthActionResult = { ok: true } | { ok: false; error: string };



/**
 * The sign-in cookie is set by `signIn`; the NAVIGATION is left to the client.
 *
 * Audit 2026-08-23. Both actions used to pass `redirectTo`, which makes Auth.js
 * throw NEXT_REDIRECT and lets Next perform the navigation. That navigation is
 * CLIENT-side: the React tree survives it, so `SessionProvider` keeps the
 * unauthenticated session it fetched on first mount and `useSession()` in the
 * topbar stays stale.
 *
 * The result was the worst kind of failure. Authentication SUCCEEDED, the
 * protected route rendered, and the one piece of chrome a user checks to
 * confirm it still offered them a "Sign in" button. Most people read that as
 * "it did not work" and try again.
 *
 * It also made the form's success branch unreachable -- its own comment said
 * "we never observe ok=true" -- so any fix applied there was dead code, which
 * is how two attempts at this were measured to change nothing.
 *
 * With `redirect: false` the action returns normally, the client gets `ok:
 * true`, and it performs a full document navigation that remounts the provider
 * against the new cookie. Throttle checks, failure recording and clearing now
 * happen in the Credentials provider (authorizeCredentials), which covers the
 * direct Auth.js endpoint too.
 */
export async function signInWithCredentials(formData: FormData): Promise<AuthActionResult> {
  const parsed = inputSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password")
  });
  if (!parsed.success) return { ok: false, error: "Enter a valid email and an 8+ character password." };

  // Checked here only to show a clear "too many attempts" message. The
  // Credentials provider (authorizeCredentials) enforces the same throttle and
  // records failures and successes itself, because Auth.js also exposes it
  // directly over HTTP. Recording here as well would count each failure twice.
  const ip = await clientIp();
  const gate = await checkThrottle({ account: parsed.data.email, ip });
  if (!gate.allowed) return { ok: false, error: THROTTLED_MESSAGE };

  try {
    await signIn("credentials", {
      email: parsed.data.email,
      password: parsed.data.password,
      redirect: false
    });
    return { ok: true };
  } catch (error) {
    // A successful sign-in throws a redirect; that is NOT a failed attempt.
    if (isRedirectError(error)) throw error;
    return { ok: false, error: mapAuthError(error) };
  }
}

export async function registerWithCredentials(formData: FormData): Promise<AuthActionResult> {
  const parsed = inputSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
    name: formData.get("name") ?? undefined
  });
  if (!parsed.success) return { ok: false, error: "Enter a valid email and an 8+ character password." };

  const ip = await clientIp();
  const identifiers = { account: parsed.data.email, ip };
  const gate = await checkThrottle(identifiers);
  if (!gate.allowed) return { ok: false, error: THROTTLED_MESSAGE };

  try {
    await createUserWithPassword(getDb(), parsed.data);
  } catch (error) {
    // Registration failures are throttled too, otherwise the endpoint below is
    // an unlimited account-existence probe.
    await recordFailure(identifiers);
    return { ok: false, error: mapAuthError(error) };
  }
  try {
    await signIn("credentials", {
      email: parsed.data.email,
      password: parsed.data.password,
      redirect: false
    });
    return { ok: true };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    return { ok: false, error: mapAuthError(error) };
  }
}
