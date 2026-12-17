import dns from "node:dns/promises";
import net from "node:net";

export class SsrfError extends Error {
  public readonly code = "SSRF_BLOCKED";
  public readonly statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = "SsrfError";
  }
}

export class InvalidStoreUrlError extends Error {
  public readonly code = "INVALID_STORE_URL";
  public readonly statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = "InvalidStoreUrlError";
  }
}

function ipv4ToInt(ip: string): number {
  const parts = ip.split(".").map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return -1;
  }
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function inCidr4(ipInt: number, base: string, maskBits: number): boolean {
  const baseInt = ipv4ToInt(base);
  if (baseInt < 0 || ipInt < 0) return false;
  const mask = maskBits === 0 ? 0 : (~0 << (32 - maskBits)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

const BLOCKED_IPV4_CIDRS: Array<[string, number]> = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
];

export function isPrivateOrReservedIp(ip: string): boolean {
  const trimmed = ip.trim().toLowerCase();
  const version = net.isIP(trimmed);
  if (version === 4) {
    const ipInt = ipv4ToInt(trimmed);
    if (ipInt < 0) return true;
    return BLOCKED_IPV4_CIDRS.some(([base, bits]) => inCidr4(ipInt, base, bits));
  }
  if (version === 6) {
    if (trimmed === "::" || trimmed === "::1") return true;
    // IPv4-mapped IPv6 ::ffff:a.b.c.d
    if (trimmed.startsWith("::ffff:")) {
      const v4 = trimmed.slice(7);
      if (net.isIP(v4) === 4) {
        return isPrivateOrReservedIp(v4);
      }
    }
    // Unique local fc00::/7 (fc00..fdff)
    if (trimmed.startsWith("fc") || trimmed.startsWith("fd")) return true;
    // Link-local fe80::/10 (fe80..febf)
    if (/^fe[89ab]/.test(trimmed)) return true;
    // Multicast ff00::/8
    if (trimmed.startsWith("ff")) return true;
    return false;
  }
  return true;
}

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "169.254.169.254",
]);

export interface NormalizedStoreUrl {
  origin: string;
  hostname: string;
  protocol: "http:" | "https:";
}

export async function validateAndNormalizeStoreUrl(
  rawUrl: string,
  options: { skipDns?: boolean; lookupFn?: (host: string) => Promise<Array<{ address: string }>> } = {}
): Promise<NormalizedStoreUrl> {
  if (!rawUrl || typeof rawUrl !== "string") {
    throw new InvalidStoreUrlError("Store URL is required");
  }

  let candidate = rawUrl.trim();
  if (!candidate) {
    throw new InvalidStoreUrlError("Store URL is required");
  }

  // Reject explicit non-http(s) schemes before prepending https://
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate) && !/^https?:\/\//i.test(candidate)) {
    throw new SsrfError("Only http and https URL schemes are allowed");
  }

  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new InvalidStoreUrlError(`Invalid store URL: ${rawUrl}`);
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new SsrfError(`Disallowed URL scheme: ${parsed.protocol}`);
  }

  if (parsed.username || parsed.password) {
    throw new InvalidStoreUrlError("Store URL must not contain credentials");
  }

  if (parsed.port && parsed.port !== "80" && parsed.port !== "443") {
    throw new SsrfError(`Disallowed port: ${parsed.port}`);
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (!hostname || !hostname.includes(".")) {
    throw new InvalidStoreUrlError(`Invalid store hostname: ${hostname || rawUrl}`);
  }

  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal")
  ) {
    throw new SsrfError(`Blocked internal hostname: ${hostname}`);
  }

  // If hostname is a literal IP, check it directly
  const bareHost = hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;
  if (net.isIP(bareHost) !== 0) {
    if (isPrivateOrReservedIp(bareHost)) {
      throw new SsrfError(`Blocked private or reserved IP address: ${bareHost}`);
    }
  } else if (!options.skipDns) {
    const lookup =
      options.lookupFn ??
      ((h: string) => dns.lookup(h, { all: true }));
    try {
      const records = await lookup(hostname);
      if (!records || records.length === 0) {
        throw new InvalidStoreUrlError(`Could not resolve hostname: ${hostname}`);
      }
      for (const rec of records) {
        if (isPrivateOrReservedIp(rec.address)) {
          throw new SsrfError(`Hostname ${hostname} resolves to blocked IP ${rec.address}`);
        }
      }
    } catch (err: any) {
      if (err instanceof SsrfError || err instanceof InvalidStoreUrlError) {
        throw err;
      }
      throw new InvalidStoreUrlError(`Failed to resolve store hostname ${hostname}: ${err?.message || "DNS error"}`);
    }
  }

  return {
    origin: `${parsed.protocol}//${hostname}`,
    hostname,
    protocol: parsed.protocol as "http:" | "https:",
  };
}
