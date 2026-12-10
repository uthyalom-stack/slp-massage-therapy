import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { isAdminRequest } from "@/lib/admin-auth";

export const prerender = false;

export const GET: APIRoute = async ({ request }) => {
  if (!await isAdminRequest(request)) return Response.json({ message: "Unauthorized." }, { status: 401 });
  if (!env.DB) return Response.json({ message: "Database is not connected." }, { status: 503 });
  const result = await env.DB.prepare(
    "SELECT b.id, b.customer_name, b.phone, b.email, b.preferred_date, b.preferred_time, b.location_type, b.address, b.notes, b.status, b.created_at, b.treatment_option, b.addon_total_ngn, COALESCE(NULLIF(b.service_name_snapshot, ''), s.name) AS service_name, COALESCE(NULLIF(b.service_price_snapshot, 0), s.price_ngn) AS service_price, COALESCE(NULLIF(b.service_duration_snapshot, 0), s.duration_minutes) AS duration_minutes, COALESCE(NULLIF(b.addon_names_snapshot, ''), (SELECT group_concat(a.name, ', ') FROM add_ons a WHERE instr(b.addon_ids_json, a.id) > 0)) AS addon_names FROM bookings b LEFT JOIN services s ON s.id = b.service_id ORDER BY b.created_at DESC LIMIT 100"
  ).all();
  return Response.json({ bookings: result.results }, { headers: { "cache-control": "no-store" } });
};

export const PATCH: APIRoute = async ({ request }) => {
  if (!await isAdminRequest(request)) return Response.json({ message: "Unauthorized." }, { status: 401 });
  if (!env.DB) return Response.json({ message: "Database is not connected." }, { status: 503 });
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return Response.json({ message: "Request rejected." }, { status: 403 });
  let body: { id?: unknown; status?: unknown };
  try { body = await request.json() as { id?: unknown; status?: unknown }; }
  catch { return Response.json({ message: "Invalid request." }, { status: 400 }); }
  const id = typeof body.id === "string" ? body.id.slice(0, 80) : "";
  const status = body.status;
  if (!id || !["pending", "confirmed", "completed", "cancelled"].includes(String(status))) return Response.json({ message: "Choose a valid booking status." }, { status: 400 });
  const result = await env.DB.prepare("UPDATE bookings SET status = ? WHERE id = ?").bind(status, id).run();
  if (!result.meta?.changes) return Response.json({ message: "Booking not found." }, { status: 404 });
  return Response.json({ message: "Booking updated." });
};
