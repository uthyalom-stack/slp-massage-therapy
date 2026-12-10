import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";

export const prerender = false;

const allowedServices = new Set(["quick-calm-cozy", "relaxation-deep-dive", "desire-total-bliss"]);
const allowedLocations = new Set(["home", "client_location", "discuss"]);
const allowedTimes = new Set(["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00", "18:00"]);

function clean(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export const POST: APIRoute = async ({ request }) => {
  if (!(request.headers.get("content-type") ?? "").includes("application/json")) {
    return Response.json({ message: "Please submit the booking form again." }, { status: 415 });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json() as Record<string, unknown>;
  } catch {
    return Response.json({ message: "The request could not be read. Please try again." }, { status: 400 });
  }

  const name = clean(body.name, 90);
  const phone = clean(body.phone, 30);
  const email = clean(body.email, 120);
  const service = clean(body.service, 60);
  const date = clean(body.date, 10);
  const time = clean(body.time, 5);
  const location = clean(body.location, 30);
  const notes = clean(body.notes, 800);
  const address = clean(body.address, 180);
  const honeypot = clean(body.website, 120);
  if (honeypot) return Response.json({ message: "Your appointment request has been received. SLP will contact you to confirm availability." }, { status: 201 });

  if (!name || !phone || !allowedServices.has(service) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time) || !allowedLocations.has(location)) {
    return Response.json({ message: "Please complete the required fields and choose a valid treatment." }, { status: 400 });
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return Response.json({ message: "Please enter a valid email address." }, { status: 400 });
  }
  const requestedDate = new Date(date + "T00:00:00.000Z");
  if (Number.isNaN(requestedDate.getTime()) || requestedDate.toISOString().slice(0, 10) !== date) {
    return Response.json({ message: "Please choose a valid appointment date." }, { status: 400 });
  }
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  if (requestedDate < today) {
    return Response.json({ message: "Please choose today or a future date." }, { status: 400 });
  }

  if (!env.DB) {
    return Response.json({ message: "Online booking is being prepared. Please contact SLP directly on WhatsApp for now." }, { status: 503 });
  }

  try {
    await env.DB.prepare(
      "INSERT INTO bookings (id, customer_name, phone, email, service_id, preferred_date, preferred_time, location_type, address, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(crypto.randomUUID(), name, phone, email || null, service, date, time, location, address || null, notes || null).run();
    return Response.json({ message: "Your appointment request has been received. SLP will contact you to confirm availability." }, { status: 201 });
  } catch {
    return Response.json({ message: "We couldn't save your request just now. Please contact SLP on WhatsApp instead." }, { status: 500 });
  }
};