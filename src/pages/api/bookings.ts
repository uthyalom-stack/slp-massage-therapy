import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { notifyTelegramBooking } from "@/lib/telegram";

export const prerender = false;
const allowedLocations = new Set(["home", "client_location", "discuss"]);
function clean(value: unknown, max: number): string { return typeof value === "string" ? value.trim().slice(0, max) : ""; }

export const POST: APIRoute = async ({ request }) => {
  if (!(request.headers.get("content-type") ?? "").includes("application/json")) return Response.json({ message: "Please submit the booking form again." }, { status: 415 });
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch { return Response.json({ message: "The request could not be read. Please try again." }, { status: 400 }); }

  const name = clean(body.name, 90), phone = clean(body.phone, 30), email = clean(body.email, 120);
  const service = clean(body.service, 80), option = clean(body.treatment_option, 100);
  const date = clean(body.date, 10), time = clean(body.time, 5), location = clean(body.location, 30);
  const notes = clean(body.notes, 800), address = clean(body.address, 180), honeypot = clean(body.website, 120);
  const addonIds = Array.isArray(body.addons) ? [...new Set(body.addons.filter((value): value is string => typeof value === "string").map((value) => value.slice(0, 100)))].slice(0, 20) : [];
  if (honeypot) return Response.json({ message: "Your appointment request has been received. SLP will contact you to confirm your preferred time." }, { status: 201 });
  if (!name || !phone || !service || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time) || !allowedLocations.has(location)) return Response.json({ message: "Please complete the required fields and choose a valid treatment." }, { status: 400 });
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return Response.json({ message: "Please enter a valid email address." }, { status: 400 });
  const requestedDate = new Date(date + "T00:00:00.000Z");
  if (Number.isNaN(requestedDate.getTime()) || requestedDate.toISOString().slice(0, 10) !== date) return Response.json({ message: "Please choose a valid appointment date." }, { status: 400 });
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  if (requestedDate < today) return Response.json({ message: "Please choose today or a future date." }, { status: 400 });
  if (!env.DB) return Response.json({ message: "Online booking is being prepared. Please contact SLP directly on WhatsApp for now." }, { status: 503 });

  try {
    const treatment = await env.DB.prepare("SELECT s.id, s.name, s.price_ngn, s.duration_minutes, s.options_json FROM services s JOIN service_categories c ON c.id = s.category_id AND c.active = 1 WHERE s.id = ? AND s.active = 1").bind(service).first<{id:string;name:string;price_ngn:number;duration_minutes:number;options_json:string}>();
    if (!treatment) return Response.json({ message: "That treatment is no longer available. Please refresh the menu." }, { status: 400 });
    let options: string[] = [];
    try { const parsed = JSON.parse(treatment.options_json || "[]"); if (Array.isArray(parsed)) options = parsed.filter((value): value is string => typeof value === "string"); } catch {}
    if (options.length && !options.includes(option)) return Response.json({ message: "Please choose one of the available treatment styles." }, { status: 400 });
    if (!options.length && option) return Response.json({ message: "Please refresh the menu and choose the treatment again." }, { status: 400 });

    let addonTotal = 0;
    let addonNames: string[] = [];
    if (addonIds.length) {
      const placeholders = addonIds.map(() => "?").join(",");
      const result = await env.DB.prepare(`SELECT id, name, price_ngn FROM add_ons WHERE active = 1 AND id IN (${placeholders})`).bind(...addonIds).all<{id:string;name:string;price_ngn:number}>();
      if (result.results.length !== addonIds.length) return Response.json({ message: "One of those add-ons is no longer available. Please refresh and try again." }, { status: 400 });
      addonTotal = result.results.reduce((sum, item) => sum + Number(item.price_ngn), 0);
      addonNames = result.results.map((item) => String(item.name));
    }
    const bookingId = crypto.randomUUID();
    await env.DB.prepare(
      "INSERT INTO bookings (id, customer_name, phone, email, service_id, preferred_date, preferred_time, location_type, address, notes, treatment_option, addon_ids_json, addon_total_ngn, service_name_snapshot, service_price_snapshot, service_duration_snapshot, addon_names_snapshot) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(bookingId, name, phone, email || null, service, date, time, location, address || null, notes || null, option, JSON.stringify(addonIds), addonTotal, treatment.name, Number(treatment.price_ngn), Number(treatment.duration_minutes), addonNames.join(", ")).run();
    await notifyTelegramBooking(env.DB, env.SESSION_SECRET || "", {
      customerName: name, phone, email, serviceName: treatment.name, option,
      addons: addonNames, servicePrice: Number(treatment.price_ngn), addonTotal,
      date, time,
      location: location === "home" ? "At SLP's location" : location === "client_location" ? "At customer's location" : "To be discussed",
      address, notes
    });
    return Response.json({ message: "Your appointment request has been received. SLP will contact you to confirm your preferred time and location." }, { status: 201 });
  } catch {
    return Response.json({ message: "We couldn't save your request just now. Please contact SLP on WhatsApp instead." }, { status: 500 });
  }
};
