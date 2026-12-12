// Fails the build when package-lock.json resolves a package version that a known
// security advisory covers. Pure, stdlib-only, and unit-tested; the CLI lives in
// scripts/check-lockfile-advisories.ts.
//
// Why this exists (audit 2026-08-06 F-001/F-006): `dependency-review` only runs on
// pull requests and only sees the PR *diff*, so a lockfile that was clean when it
// merged silently becomes vulnerable the moment a new advisory is published against
// an already-resolved version. That is exactly what happened here — a PR passed on
// 2026-07-09 and nine Next.js advisories landed on 2026-07-22 against the very
// version it had just locked in. This guard pins the *floor* so the regression
// cannot recur unnoticed, independent of any GitHub-side feature being enabled.

/** A package's minimum non-vulnerable version, with the advisories that set it. */
export interface AdvisoryFloor {
  /** Lowest version that is NOT covered by the listed advisories. */
  minVersion: string;
  /** GHSA identifiers that this floor remediates. */
  advisories: readonly string[];
  /** Why the floor sits here, for the next reader. */
  note: string;
}

/**
 * Floors are deliberately hand-maintained rather than fetched at test time: the
 * guard has to work offline and in CI without network or GitHub token access, and
 * a floor that silently moves is not a regression test. Raise a floor only with the
 * advisory IDs that justify it.
 */
export const ADVISORY_FLOORS: Readonly<Record<string, AdvisoryFloor>> = {
  next: {
    minVersion: "16.4.5",
    advisories: [
      // Raised 2026-12-12 from 16.2.11. These landed while the daily audit was
      // masked by a lapsed exception (see security.yml); production resolved
      // 16.3.1. The highest is "<=16.4.4", so 16.4.5 is the first clean release.
      "GHSA-2464-fhr4-w9xw", // Unauthenticated RCE in Image Optimization API, SVG (critical)
      "GHSA-2xp9-vwfh-vxw4", // Unauthenticated RCE in Image Optimization API, AVIF (critical)
      "GHSA-673q-mjm6-r5xr", // Unauthenticated RCE in `use cache` returning typed arrays (critical)
      "GHSA-vcvr-r3jv-pc5j", // RCE in next/og ImageResponse (critical)
      "GHSA-p293-qw3h-jr36", // Unauthenticated RCE on Windows-hosted servers (critical)
      "GHSA-cjq9-62q9-8jv4", // SSRF in Image Optimization (high)
      "GHSA-p3m5-59mp-jv5r", // DoS in App Router using Server Actions (high)
      "GHSA-f3mh-rxg3-f5g2", // HttpOnly cookie exposure via internal header on Edge routes
      "GHSA-pc58-hwjq-p385", // Cross-client response injection when forwarding fetched responses
      "GHSA-rhh4-g77r-r9qj", // Cross-user `use cache` disclosure with binary arguments
      "GHSA-7qx7-33qx-rqx2", // SVG rejection bypass in image optimization
      "GHSA-mcj8-r9mp-w47p", // SSG/ISR cache poisoning, cross-user content substitution
      "GHSA-4jqv-mc3x-m676", // SSG/ISR cache poisoning, self-hosted
      "GHSA-f87g-xv8r-7p7x", // Metadata image routes disclosure via dynamicParams bypass
      "GHSA-3w37-wq28-93x7", // `use cache` fill leaks Draft Mode content
      "GHSA-h694-7cp9-m8p3", // `use cache` leak across root params
      "GHSA-vc7v-qv4w-wrv8", // `use cache` leak via delayed inner stream metadata
      "GHSA-mfr8-8qww-v76h", // `use cache` disclosure through unstable_cache()
      "GHSA-39w2-rjm5-chcv", // Dev-server MCP endpoint disclosure (low)
      // Original floor (16.2.11), 2026-07-22:
      "GHSA-m99w-x7hq-7vfj", // DoS in App Router using Server Actions (high)
      "GHSA-6gpp-xcg3-4w24", // Middleware/Proxy bypass, Turbopack + single locale (high)
      "GHSA-89xv-2m56-2m9x", // SSRF in Server Actions on custom servers (high)
      "GHSA-p9j2-gv94-2wf4", // SSRF in rewrites via attacker-controlled host (high)
      "GHSA-955p-x3mx-jcvp", // Unauthenticated disclosure of Server Function endpoints
      "GHSA-4633-3j49-mh5q", // Cache confusion, invalid UTF-8 request bodies
      "GHSA-68g3-v927-f742", // Cache confusion of response bodies
      "GHSA-4c39-4ccg-62r3", // Unbounded Server Action payload (Edge)
      "GHSA-q8wf-6r8g-63ch" // DoS in Image Optimization via SVG
    ],
    note:
      "Floor 16.4.5 (2026-12-12): first release clear of every advisory above. The original " +
      "nine were published 2026-07-22 against >=16.0.0 <16.2.11. We shipped >=16.3.0 " +
      "because only 16.3.x pins a patched sharp (^0.35.3) and bundles a patched " +
      "postcss (8.5.23); 16.2.12 still carries the vulnerable versions of both."
  },
  "next-auth": {
    minVersion: "5.0.0-beta.32",
    advisories: [
      "GHSA-8fpg-xm3f-6cx3", // config errors can make existence-based auth checks FAIL OPEN (critical)
      "GHSA-7rqj-j65f-68wh", // homoglyph '@' bypass in email normalizer (critical)
      "GHSA-xmf8-cvqr-rfgj", // getToken() throws on malformed Bearer header (high)
      "GHSA-x445-f3h2-j279" // OAuth state/nonce/PKCE cookies not bound to provider
    ],
    note:
      "The fail-open advisory lands directly on this app's authorization path, where " +
      "an errored auth object is truthy. Do not relax this floor."
  },
  "@auth/core": {
    minVersion: "0.41.3",
    advisories: ["GHSA-7rqj-j65f-68wh", "GHSA-xmf8-cvqr-rfgj", "GHSA-x445-f3h2-j279"],
    note: "Transitive via next-auth and @auth/drizzle-adapter; both pin 0.41.3."
  },
  postcss: {
    minVersion: "8.5.23",
    advisories: [
      "GHSA-r28c-9q8g-f849", // path traversal via sourceMappingURL auto-loading (high)
      "GHSA-6g55-p6wh-862q", // arbitrary file read via sourceMappingURL (high)
      "GHSA-fxqj-rqcc-2cmp", // incomplete fix of the above
      "GHSA-qx2v-qp2m-jg93" // XSS via unescaped </style> in stringify output
    ],
    note: "Applies to the root install AND to the copy nested under next/."
  },
  sharp: {
    minVersion: "0.35.5",
    advisories: [
      "GHSA-wq5f-xc86-pv6w", // librsvg CVE-2026-96889 (high), fixed 0.35.5 — raised 2026-12-12
      "GHSA-rgj7-g3m4-5g8c", // libheif GHSA-g89c-p67h-r497 / GHSA-2jg2-4ch7-h545 (high), fixed 0.35.4
      "GHSA-f88m-g3jw-g9cj"
    ],
    note: "Inherited libvips/librsvg/libheif CVEs. Reached via next's optionalDependencies."
  },
  "source-map-js": {
    minVersion: "1.2.2",
    advisories: ["GHSA-68fv-2mgg-jv7q"], // event-loop DoS via indexed section offsets (high)
    note:
      "Added 2026-12-12. Production dependency via postcss. No zod floor on purpose: the " +
      "zod advisory (GHSA-mrhx-c7xc-m3w5, fixed 4.6.6) is 4.x-only, and a min-version floor " +
      "would falsely flag the zod@3 copy nested under @vercel/config."
  }
};

/** One resolved lockfile entry that violates a floor. */
export interface LockfileViolation {
  path: string;
  name: string;
  version: string;
  minVersion: string;
  advisories: readonly string[];
}

/** Minimal shape of the parts of package-lock.json (v3) we read. */
export interface LockfileShape {
  packages?: Record<string, { version?: string } | undefined>;
}

/**
 * Compares semver-ish versions including prerelease tags, which matters because
 * next-auth ships as `5.0.0-beta.NN` and a naive string compare puts beta.31
 * after beta.4. Returns <0, 0, or >0.
 */
export function compareVersions(a: string, b: string): number {
  const [aCore = "", aPre = ""] = a.split("-", 2);
  const [bCore = "", bPre = ""] = b.split("-", 2);

  const aParts = aCore.split(".").map((n) => Number.parseInt(n, 10) || 0);
  const bParts = bCore.split(".").map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(aParts.length, bParts.length); i += 1) {
    const diff = (aParts[i] ?? 0) - (bParts[i] ?? 0);
    if (diff !== 0) return diff < 0 ? -1 : 1;
  }

  // Per semver, a version WITH a prerelease is lower than the same core without one.
  if (aPre === "" && bPre === "") return 0;
  if (aPre === "") return 1;
  if (bPre === "") return -1;

  const aIds = aPre.split(".");
  const bIds = bPre.split(".");
  for (let i = 0; i < Math.max(aIds.length, bIds.length); i += 1) {
    const x = aIds[i];
    const y = bIds[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const xn = /^\d+$/.test(x);
    const yn = /^\d+$/.test(y);
    if (xn && yn) {
      const diff = Number.parseInt(x, 10) - Number.parseInt(y, 10);
      if (diff !== 0) return diff < 0 ? -1 : 1;
    } else if (x !== y) {
      return x < y ? -1 : 1;
    }
  }
  return 0;
}

/** The package name for a lockfile key like `node_modules/next/node_modules/postcss`. */
export function packageNameFromLockPath(path: string): string | null {
  const marker = "node_modules/";
  const idx = path.lastIndexOf(marker);
  if (idx === -1) return null;
  const name = path.slice(idx + marker.length);
  return name.length > 0 ? name : null;
}

/**
 * Every resolved entry that sits below its advisory floor. Checks *all* nested
 * copies, not just the top-level one — the vulnerable postcss in the pre-fix tree
 * was `node_modules/next/node_modules/postcss`, which a top-level-only check misses.
 */
export function findLockfileViolations(
  lock: LockfileShape,
  floors: Readonly<Record<string, AdvisoryFloor>> = ADVISORY_FLOORS
): LockfileViolation[] {
  const violations: LockfileViolation[] = [];
  for (const [path, entry] of Object.entries(lock.packages ?? {})) {
    const version = entry?.version;
    if (!version) continue;
    const name = packageNameFromLockPath(path);
    if (!name) continue;
    const floor = floors[name];
    if (!floor) continue;
    if (compareVersions(version, floor.minVersion) < 0) {
      violations.push({
        path,
        name,
        version,
        minVersion: floor.minVersion,
        advisories: floor.advisories
      });
    }
  }
  return violations;
}
