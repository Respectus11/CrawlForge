import dns from "node:dns/promises";
import net from "node:net";

const PRIVATE_V4_RANGES: Array<[number, number]> = [
  [ip4ToInt("0.0.0.0"), ip4ToInt("0.255.255.255")],
  [ip4ToInt("10.0.0.0"), ip4ToInt("10.255.255.255")],
  [ip4ToInt("100.64.0.0"), ip4ToInt("100.127.255.255")],
  [ip4ToInt("127.0.0.0"), ip4ToInt("127.255.255.255")],
  [ip4ToInt("169.254.0.0"), ip4ToInt("169.254.255.255")],
  [ip4ToInt("172.16.0.0"), ip4ToInt("172.31.255.255")],
  [ip4ToInt("192.168.0.0"), ip4ToInt("192.168.255.255")]
];

function ip4ToInt(ip: string): number {
  const parts = ip.split(".").map(Number);
  return (
    (((parts[0] ?? 0) << 24) |
      ((parts[1] ?? 0) << 16) |
      ((parts[2] ?? 0) << 8) |
      (parts[3] ?? 0)) >>>
    0
  );
}

export function isReservedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const value = ip4ToInt(ip);
    return PRIVATE_V4_RANGES.some(([start, end]) => value >= start && value <= end);
  }
  if (net.isIPv6(ip)) {
    const normalized = ip.toLowerCase();
    return (
      normalized === "::1" ||
      normalized === "::" ||
      normalized.startsWith("fe80:") ||
      normalized.startsWith("fc") ||
      normalized.startsWith("fd")
    );
  }
  return true;
}

export async function assertSafeCrawlUrl(
  rawUrl: string,
  allowPrivateTargets = false
): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Unsupported URL protocol: ${parsed.protocol}`);
  }

  if (allowPrivateTargets) {
    return parsed;
  }

  const host = parsed.hostname;
  if (host === "localhost" || host.endsWith(".local")) {
    throw new Error(`Blocked private host: ${host}`);
  }

  if (net.isIP(host)) {
    if (isReservedIp(host)) {
      throw new Error(`Blocked reserved IP address: ${host}`);
    }
    return parsed;
  }

  const records = await dns.lookup(host, { all: true });
  for (const record of records) {
    if (isReservedIp(record.address)) {
      throw new Error(`Blocked host ${host} resolving to reserved IP ${record.address}`);
    }
  }

  return parsed;
}
