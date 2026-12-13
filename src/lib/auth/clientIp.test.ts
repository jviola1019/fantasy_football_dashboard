import { describe, expect, it } from "vitest";
import { clientIpFromHeaders, throttleIpIdentifier } from "./clientIp";

describe("clientIpFromHeaders", () => {
  it("uses the leftmost x-forwarded-for entry", () => {
    const headers = new Headers({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" });
    expect(clientIpFromHeaders(headers)).toBe("203.0.113.7");
  });

  it("falls back to x-real-ip, then to null", () => {
    expect(clientIpFromHeaders(new Headers({ "x-real-ip": "198.51.100.2" }))).toBe("198.51.100.2");
    expect(clientIpFromHeaders(new Headers())).toBeNull();
    expect(clientIpFromHeaders(undefined)).toBeNull();
  });
});

describe("throttleIpIdentifier", () => {
  it("keeps IPv4 as-is", () => {
    expect(throttleIpIdentifier("203.0.113.7")).toBe("203.0.113.7");
  });

  it("collapses IPv4-mapped IPv6 onto the IPv4 address", () => {
    expect(throttleIpIdentifier("::ffff:203.0.113.7")).toBe("203.0.113.7");
  });

  it("puts every address in one IPv6 /64 on the same counter", () => {
    // One subscriber normally holds a whole /64. Keying on the full address
    // let a single machine rotate past the per-IP limit (sweep 2026-12-13).
    const a = throttleIpIdentifier("2001:db8:abcd:12:1::1");
    const b = throttleIpIdentifier("2001:0db8:abcd:0012:ffff:eeee:dddd:cccc");
    const c = throttleIpIdentifier("[2001:db8:abcd:12::99]");
    expect(a).toBe("2001:db8:abcd:12::/64");
    expect(b).toBe(a);
    expect(c).toBe(a);
    expect(throttleIpIdentifier("2001:db8:abcd:13::1")).not.toBe(a);
  });

  it("strips a zone id and keeps malformed input as its own key", () => {
    expect(throttleIpIdentifier("fe80::1%eth0")).toBe("fe80:0:0:0::/64");
    expect(throttleIpIdentifier("not:an:address:zz")).toBe("not:an:address:zz");
  });
});
