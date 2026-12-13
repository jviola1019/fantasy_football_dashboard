/**
 * The client address used by the per-IP throttle dimension.
 *
 * Vercel sets x-forwarded-for and overwrites any client-supplied value; the
 * LEFTMOST entry is the client. Returns null rather than guessing when no
 * header is present, so the account and global dimensions still apply.
 *
 * Shared by the login server action AND the Auth.js Credentials provider. The
 * provider is reachable directly at POST /api/auth/callback/credentials, so it
 * has to throttle on its own instead of trusting that the server action ran.
 */
export function clientIpFromHeaders(headers: Pick<Headers, "get"> | null | undefined): string | null {
  if (!headers) return null;
  const forwarded = headers.get("x-forwarded-for");
  const raw = (forwarded ? forwarded.split(",")[0] : headers.get("x-real-ip"))?.trim();
  return raw ? throttleIpIdentifier(raw) : null;
}

/**
 * Normalise an address for throttling.
 *
 * IPv4 is used as-is. IPv6 is reduced to its /64 prefix: a single host or
 * subscriber is normally handed a whole /64, so keying on the full address let
 * one machine rotate through effectively unlimited "different IPs" and walk
 * straight past the per-IP limit. IPv4-mapped IPv6 (::ffff:a.b.c.d) collapses
 * to the IPv4 address so both spellings share one counter.
 */
export function throttleIpIdentifier(ip: string): string {
  let addr = ip.trim().toLowerCase();
  if (addr.startsWith("[")) addr = addr.slice(1, addr.indexOf("]") === -1 ? undefined : addr.indexOf("]"));
  addr = addr.split("%")[0]!; // drop an interface zone id
  if (!addr.includes(":")) return addr;

  const mapped = addr.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (mapped) return mapped[1]!;

  const groupCount = (part: string) =>
    part === "" ? [] : part.split(":").flatMap((g) => (g.includes(".") ? ["0", "0"] : [g]));

  let groups: string[];
  const doubleColon = addr.indexOf("::");
  if (doubleColon !== -1) {
    const head = groupCount(addr.slice(0, doubleColon));
    const tail = groupCount(addr.slice(doubleColon + 2));
    const fill = 8 - head.length - tail.length;
    if (fill < 1) return addr; // malformed; keep it as its own key
    groups = [...head, ...Array<string>(fill).fill("0"), ...tail];
  } else {
    groups = groupCount(addr);
  }
  if (groups.length !== 8 || !groups.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return addr;
  return `${groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(":")}::/64`;
}
