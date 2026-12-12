import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetDbForTests } from "@/db";
import { changeUserPassword, createUserWithPassword, deleteUserWithPassword } from "@/lib/users";
import { revokeAllSessions } from "@/lib/auth/session";

/**
 * BEHAVIOURAL regression test for the session-revocation bypass (audit F-004,
 * fixed in 5081c74).
 *
 * `sessionRevocationCoverage.test.ts` proves structurally that no file reads a
 * user off the JWT without `requireUser()`. That is a lint, not a behaviour: it
 * cannot tell you what the loader actually DOES with a stale token. This test
 * drives the real `loadEnvelope()` — the function `(app)/layout.tsx` and all
 * eight app routes call — with a real user row and a token whose generation
 * the database has since moved past, and asserts the loader never touches that
 * user's leagues.
 *
 * The probe is `listLeagues`: it is the first per-user read in the signed-in
 * branch, so if it is called with the victim's id, the loader trusted the
 * token. Against the pre-fix `load.ts` (bare `auth()` + `session.user.id`)
 * every "revoked" case below fails with listLeagues called and a "no-league"
 * resolution instead of the anonymous demo envelope.
 */

const authMock = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: () => authMock() }));

const listLeaguesSpy = vi.fn(async () => [] as unknown[]);
vi.mock("@/lib/leagues", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/leagues")>();
  return { ...actual, listLeagues: (...args: unknown[]) => listLeaguesSpy(...(args as [])) };
});

// The anonymous branch enriches the demo fixture from cached snapshots. Keep it
// offline and deterministic: no snapshot cached means the plain labeled fixture.
vi.mock("@/lib/fantasypros/snapshot", () => ({ getLatestRankingsSnapshot: async () => null }));
vi.mock("@/lib/sleeper/snapshot", () => ({ getLatestPlayersSnapshot: async () => null }));

const { loadEnvelope } = await import("./load");

const PASSWORD = "correct-horse-battery";

describe("loadEnvelope honours session revocation", () => {
  let db: ReturnType<typeof resetDbForTests>;
  let userId: string;
  let issuedVersion: number;

  // The loader catches everything and falls back to the demo envelope, so a
  // crash would look exactly like a rejected token. Fail on any logged error.
  let errorSpy: ReturnType<typeof vi.spyOn>;
  afterEach(() => {
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  beforeEach(async () => {
    errorSpy = vi.spyOn(console, "error");
    authMock.mockReset();
    listLeaguesSpy.mockClear();
    delete process.env.RAE_ENABLE_LIVE_HOMEPAGE;
    db = resetDbForTests();
    const user = await createUserWithPassword(db, { email: "victim@example.com", password: PASSWORD });
    userId = user.id;
    issuedVersion = user.sessionVersion;
    // The token as Auth.js would hand it back: id + the generation stamped at sign-in.
    authMock.mockResolvedValue({ user: { id: userId, sessionVersion: issuedVersion } });
  });

  it("control: a current token reaches the signed-in branch", async () => {
    const res = await loadEnvelope();
    expect(listLeaguesSpy).toHaveBeenCalledWith(expect.anything(), userId);
    expect(res.kind).toBe("no-league");
  });

  it("a token issued before a PASSWORD CHANGE no longer reads the user's leagues", async () => {
    const changed = await changeUserPassword(db, userId, PASSWORD, "a-brand-new-password");
    expect(changed.ok).toBe(true);

    const res = await loadEnvelope();
    expect(listLeaguesSpy).not.toHaveBeenCalled();
    expect(res.kind).toBe("envelope"); // the anonymous demo surface, not the user's shell
  });

  it("a token for a DELETED account no longer reads anything", async () => {
    const deleted = await deleteUserWithPassword(db, userId, PASSWORD);
    expect(deleted.ok).toBe(true);

    const res = await loadEnvelope();
    expect(listLeaguesSpy).not.toHaveBeenCalled();
    expect(res.kind).toBe("envelope");
  });

  it("an explicit revoke-all (sign out everywhere) kills an outstanding token", async () => {
    await revokeAllSessions(userId, db);

    const res = await loadEnvelope();
    expect(listLeaguesSpy).not.toHaveBeenCalled();
    expect(res.kind).toBe("envelope");
  });

  it("a token minted before session versions existed (no claim) is rejected", async () => {
    authMock.mockResolvedValue({ user: { id: userId } });

    await loadEnvelope();
    expect(listLeaguesSpy).not.toHaveBeenCalled();
  });

  it("a token re-issued after the password change works again", async () => {
    await changeUserPassword(db, userId, PASSWORD, "a-brand-new-password");
    authMock.mockResolvedValue({ user: { id: userId, sessionVersion: issuedVersion + 1 } });

    const res = await loadEnvelope();
    expect(listLeaguesSpy).toHaveBeenCalledWith(expect.anything(), userId);
    expect(res.kind).toBe("no-league");
  });
});
