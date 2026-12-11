import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { isAdminRequest } from "@/lib/admin-auth";
export const prerender = false;
const hash = async (value: string) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
};
export const POST: APIRoute = async ({ request }) => {
  if (!await isAdminRequest(request)) return Response.json({ message: "Unauthorized." }, { status: 401 });
  if (!env.DB) return Response.json({ message: "Database unavailable." }, { status: 503 });
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return Response.json({ message: "Request rejected." }, { status: 403 });
  let body: { booking_id?: unknown };
  try { body = await request.json() as typeof body; } catch { return Response.json({ message: "Invalid request." }, { status: 400 }); }
  const bookingId = typeof body.booking_id === "string" ? body.booking_id.slice(0, 80) : "";
  if (!bookingId) return Response.json({ message: "Choose a booking first." }, { status: 400 });
  const booking = await env.DB.prepare("SELECT id,status FROM bookings WHERE id=?").bind(bookingId).first<{ id: string; status: string }>();
  if (!booking) return Response.json({ message: "Booking not found." }, { status: 404 });
  if (booking.status !== "completed") return Response.json({ message: "A review invitation can only be created after the appointment is marked completed." }, { status: 409 });
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  const tokenHash = await hash(token);
  await env.DB.prepare("INSERT INTO review_invitations (id,booking_id,token_hash,expires_at) VALUES (?,?,?,datetime('now','+60 days'))")
    .bind(crypto.randomUUID(), bookingId, tokenHash).run();
  const url = new URL("/review?token=" + token, request.url).toString();
  return Response.json({ message: "Private review link created. Share it only with this customer.", url }, { status: 201 });
};
