import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
export const prerender = false;
const clean = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";
const hash = async (value: string) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
};
export const POST: APIRoute = async ({ request, clientAddress }) => {
  if (!(request.headers.get("content-type") || "").includes("application/json")) return Response.json({ message: "Please submit the review form again." }, { status: 415 });
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch { return Response.json({ message: "Invalid review request." }, { status: 400 }); }
  if (clean(body.website, 120)) return Response.json({ message: "Thank you. Your review has been submitted for approval." }, { status: 201 });
  if (!env.DB) return Response.json({ message: "Review submission is unavailable right now." }, { status: 503 });
  const token = clean(body.token, 128), quote = clean(body.quote, 1500);
  if (!/^[a-f0-9]{64}$/.test(token)) return Response.json({ message: "This private review link is invalid. Please contact SLP for a new link." }, { status: 403 });
  if (quote.length < 12) return Response.json({ message: "Please write a review of at least 12 characters." }, { status: 400 });
  const tokenHash = await hash(token);
  const invite = await env.DB.prepare("SELECT ri.id,ri.booking_id,b.customer_name FROM review_invitations ri JOIN bookings b ON b.id=ri.booking_id WHERE ri.token_hash=? AND ri.used_at IS NULL AND ri.expires_at>CURRENT_TIMESTAMP AND b.status='completed'").bind(tokenHash).first<{id:string;booking_id:string;customer_name:string}>();
  if (!invite) return Response.json({ message: "This review link has expired or has already been used. Please contact SLP if you need another one." }, { status: 403 });
  const ip = (clientAddress || request.headers.get("cf-connecting-ip") || "unknown").slice(0, 80);
  const bucket = "review:" + ip, now = Math.floor(Date.now() / 1000);
  await env.DB.prepare("INSERT INTO rate_limits (bucket,count,window_started_at) VALUES (?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=CASE WHEN window_started_at<? THEN 1 ELSE count+1 END,window_started_at=CASE WHEN window_started_at<? THEN excluded.window_started_at ELSE window_started_at END").bind(bucket, now, now - 86400, now - 86400).run();
  const rate = await env.DB.prepare("SELECT count FROM rate_limits WHERE bucket=?").bind(bucket).first<{count:number}>();
  if (Number(rate?.count || 0) > 3) return Response.json({ message: "You have submitted the maximum number of reviews for now." }, { status: 429 });
  const claimed = await env.DB.prepare("UPDATE review_invitations SET used_at=CURRENT_TIMESTAMP WHERE id=? AND used_at IS NULL AND expires_at>CURRENT_TIMESTAMP").bind(invite.id).run();
  if (Number(claimed.meta?.changes || 0) !== 1) return Response.json({ message: "This review link has already been used. Please contact SLP if you need another one." }, { status: 409 });
  try {
    await env.DB.prepare("INSERT INTO testimonials (id,client_name,quote,published) VALUES (?,?,?,0)").bind(crypto.randomUUID(), invite.customer_name, quote).run();
  } catch (error) {
    await env.DB.prepare("UPDATE review_invitations SET used_at=NULL WHERE id=?").bind(invite.id).run();
    console.error("SLP review save failed:", error instanceof Error ? error.message : "Unknown error");
    return Response.json({ message: "We couldn't save your review. Please try again." }, { status: 500 });
  }
  return Response.json({ message: "Thank you. Your review has been sent privately to SLP for approval." }, { status: 201 });
};
