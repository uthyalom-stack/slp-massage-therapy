import { env } from "cloudflare:workers";

const encoder = new TextEncoder();
const SESSION_COOKIE = "slp_admin_session";
const SESSION_SECONDS = 30 * 60;

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function fromBase64Url(value: string): Uint8Array {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - base64.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function signature(payload: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(env.SESSION_SECRET ?? ""), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(payload)));
}

function safeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a[i] ^ b[i];
  return mismatch === 0;
}

export async function verifyAdminPassword(password: string): Promise<boolean> {
  if (!env.ADMIN_PASSWORD || !env.SESSION_SECRET) return false;
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(password)),
    crypto.subtle.digest("SHA-256", encoder.encode(env.ADMIN_PASSWORD))
  ]);
  return safeEqual(new Uint8Array(a), new Uint8Array(b));
}

export async function createAdminCookie(): Promise<string> {
  const issuedAt = Math.floor(Date.now() / 1000);
  const payload = toBase64Url(encoder.encode(JSON.stringify({ iat: issuedAt, exp: issuedAt + SESSION_SECONDS })));
  const signed = toBase64Url(await signature(payload));
  return `${SESSION_COOKIE}=${payload}.${signed}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${SESSION_SECONDS}`;
}

export async function isAdminRequest(request: Request): Promise<boolean> {
  if (!env.SESSION_SECRET) return false;
  const cookieHeader = request.headers.get("cookie") ?? "";
  const cookie = cookieHeader.split(";").map((part) => part.trim()).find((part) => part.startsWith(SESSION_COOKIE + "="));
  if (!cookie) return false;
  const token = cookie.slice(SESSION_COOKIE.length + 1);
  const [payload, suppliedSignature] = token.split(".");
  if (!payload || !suppliedSignature) return false;
  try {
    const expected = await signature(payload);
    if (!safeEqual(expected, fromBase64Url(suppliedSignature))) return false;
    const session = JSON.parse(new TextDecoder().decode(fromBase64Url(payload))) as { iat?: number; exp?: number };
    const now = Math.floor(Date.now() / 1000);
    return typeof session.iat === "number" && typeof session.exp === "number" && session.iat <= now && session.exp > now && session.exp - session.iat <= SESSION_SECONDS;
  } catch {
    return false;
  }
}

export const clearAdminCookie = `${SESSION_COOKIE}=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0`;
