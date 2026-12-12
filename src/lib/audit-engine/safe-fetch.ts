import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

// Fetches public web pages for the audit. The URL comes from an admin, so the
// server must never be pointed at itself or a private network: every hop of a
// redirect is resolved and checked, ports are limited to 80/443, and responses
// are capped in size and time.

export class FetchBlockedError extends Error {}

/** The name robots.txt rules can address the audit crawler by. */
export const CRAWLER_TOKEN = "ElevanXAuditBot";
const USER_AGENT = `Mozilla/5.0 (compatible; ${CRAWLER_TOKEN}/1.0; +https://elevanx.in)`;
const MAX_REDIRECTS = 4;

export function isPrivateAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
      (a === 169 && b === 254) || // link-local, cloud metadata
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224 // multicast and reserved
    );
  }
  if (v === 6) {
    const s = ip.toLowerCase();
    if (s === "::" || s === "::1") return true;
    const mapped = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateAddress(mapped[1]);
    return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(s) || s.startsWith("64:ff9b:") || s.startsWith("2001:db8:");
  }
  return true;
}

async function assertPublicUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new FetchBlockedError("The website address is not valid.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new FetchBlockedError("Only http and https websites can be audited.");
  if (url.username || url.password) throw new FetchBlockedError("Website addresses with credentials are not allowed.");
  if (url.port && url.port !== "80" && url.port !== "443") throw new FetchBlockedError("Only standard web ports can be audited.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal") || host.endsWith(".local"))
    throw new FetchBlockedError("Private addresses cannot be audited.");
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (!addresses.length) throw new FetchBlockedError(`Could not find the website ${host}.`);
  if (addresses.some((a) => isPrivateAddress(a.address))) throw new FetchBlockedError("Private addresses cannot be audited.");
  return url;
}

async function readCapped(res: Response, maxBytes: number): Promise<Uint8Array | null> {
  const declared = Number(res.headers.get("content-length") ?? "0");
  if (declared > maxBytes) {
    await res.body?.cancel();
    return null;
  }
  if (!res.body) return new Uint8Array();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

export type FetchedResource = { url: string; status: number; contentType: string; body: Uint8Array };

/** Fetches a public URL. Returns null for oversize bodies; throws FetchBlockedError for unsafe targets. */
export async function safeFetch(
  rawUrl: string,
  {
    maxBytes = 2_000_000,
    timeoutMs = 15_000,
    accept = "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.5",
    method = "GET" as "GET" | "HEAD",
    /** false: return only the status and headers (for link checks). */
    readBody = true,
  } = {},
): Promise<FetchedResource | null> {
  let current = rawUrl;
  const signal = AbortSignal.timeout(timeoutMs);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const url = await assertPublicUrl(current);
    const res = await fetch(url, {
      method,
      redirect: "manual",
      signal,
      headers: { "user-agent": USER_AGENT, accept, "accept-language": "en-IN,en;q=0.9" },
      cache: "no-store",
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      await res.body?.cancel();
      current = new URL(res.headers.get("location") as string, url).toString();
      continue;
    }
    if (!readBody) {
      await res.body?.cancel();
      return { url: url.toString(), status: res.status, contentType: res.headers.get("content-type") ?? "", body: new Uint8Array() };
    }
    const body = await readCapped(res, maxBytes);
    if (!body) return null;
    return { url: url.toString(), status: res.status, contentType: res.headers.get("content-type") ?? "", body };
  }
  throw new FetchBlockedError("The website redirected too many times.");
}

export const decodeText = (body: Uint8Array) => new TextDecoder("utf-8", { fatal: false }).decode(body);
