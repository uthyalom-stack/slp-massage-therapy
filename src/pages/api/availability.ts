import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { localDateInTimezone, localTimeAsUtc, minutesOfDay } from "@/lib/booking-time";

export const prerender = false;

const validDate = (value: string) => {
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00.000Z");
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

export const GET: APIRoute = async ({ url }) => {
  if (!env.DB) return Response.json({ enabled: false, slots: [] }, { status: 503 });
  const date = url.searchParams.get("date") || "";
  const service = url.searchParams.get("service") || "";
  if (!validDate(date) || !service) return Response.json({ message: "Choose a service and valid date first." }, { status: 400 });

  try {
    const rows = await env.DB.prepare(
      "SELECT key,value FROM site_settings WHERE key IN ('booking_schedule_enabled','business_timezone','business_hours_json','booking_buffer_minutes','booking_min_notice_hours','booking_max_days_ahead','booking_slot_interval_minutes')"
    ).all<{ key: string; value: string }>();
    const settings = Object.fromEntries(rows.results.map((row) => [row.key, row.value]));
    if (settings.booking_schedule_enabled !== "true") {
      return Response.json({ enabled: false, slots: [] }, { headers: { "cache-control": "no-store" } });
    }

    const serviceRow = await env.DB.prepare("SELECT duration_minutes FROM services WHERE id=? AND active=1")
      .bind(service).first<{ duration_minutes: number }>();
    if (!serviceRow) return Response.json({ message: "Service not found." }, { status: 404 });

    const timezone = settings.business_timezone || "Africa/Lagos";
    let hours: Record<string, { open?: string; close?: string; closed?: boolean }> = {};
    try { hours = JSON.parse(settings.business_hours_json || "{}"); }
    catch { return Response.json({ message: "Business hours are not configured correctly." }, { status: 503 }); }

    const weekday = new Intl.DateTimeFormat("en-US", { timeZone: timezone, weekday: "short" })
      .format(new Date(date + "T12:00:00.000Z")).toLowerCase().slice(0, 3);
    const rule = hours[weekday];
    if (!rule || rule.closed || !rule.open || !rule.close ||
        !/^([01]\\d|2[0-3]):[0-5]\\d$/.test(rule.open) ||
        !/^([01]\\d|2[0-3]):[0-5]\\d$/.test(rule.close)) {
      return Response.json({ enabled: true, slots: [] }, { headers: { "cache-control": "no-store" } });
    }

    const open = minutesOfDay(rule.open);
    const close = minutesOfDay(rule.close);
    if (close <= open) return Response.json({ enabled: true, slots: [] });
    const buffer = Math.max(0, Math.min(240, Number(settings.booking_buffer_minutes || 0)));
    const baseDuration = Math.max(1, Number(serviceRow.duration_minutes));
    const effectiveDuration = baseDuration + buffer;
    const interval = Math.max(5, Math.min(180, Number(settings.booking_slot_interval_minutes || 30)));
    const minNoticeMs = Math.max(0, Number(settings.booking_min_notice_hours || 0)) * 3600000;
    const maxDays = Math.max(1, Math.min(365, Number(settings.booking_max_days_ahead || 90)));
    const today = localDateInTimezone(new Date(), timezone);
    const dayDifference = Math.floor((Date.parse(date + "T00:00:00Z") - Date.parse(today + "T00:00:00Z")) / 86400000);
    if (dayDifference < 0 || dayDifference > maxDays) {
      return Response.json({ enabled: true, slots: [] }, { headers: { "cache-control": "no-store" } });
    }

    const [busy, blocks] = await Promise.all([
      env.DB.prepare("SELECT preferred_time,COALESCE(NULLIF(service_duration_snapshot,0),30) AS duration FROM bookings WHERE preferred_date=? AND status IN ('pending','confirmed')")
        .bind(date).all<{ preferred_time: string; duration: number }>(),
      env.DB.prepare("SELECT all_day,start_time,end_time FROM blocked_dates WHERE block_date=?")
        .bind(date).all<{ all_day: number; start_time: string | null; end_time: string | null }>()
    ]);

    const slots: string[] = [];
    for (let start = open; start + effectiveDuration <= close; start += interval) {
      const slot = String(Math.floor(start / 60)).padStart(2, "0") + ":" + String(start % 60).padStart(2, "0");
      const requestedUtc = localTimeAsUtc(date, slot, timezone);
      if (requestedUtc === null || requestedUtc - Date.now() < minNoticeMs) continue;

      const overlapsBooking = busy.results.some((booking) => {
        if (!/^([01]\\d|2[0-3]):[0-5]\\d$/.test(booking.preferred_time)) return false;
        const busyStart = minutesOfDay(booking.preferred_time);
        const busyEnd = busyStart + Math.max(1, Number(booking.duration)) + buffer;
        return start < busyEnd && start + effectiveDuration > busyStart;
      });
      const overlapsBlock = blocks.results.some((block) => {
        if (block.all_day === 1) return true;
        if (!block.start_time || !block.end_time) return false;
        if (!/^([01]\\d|2[0-3]):[0-5]\\d$/.test(block.start_time) ||
            !/^([01]\\d|2[0-3]):[0-5]\\d$/.test(block.end_time)) return false;
        return start < minutesOfDay(block.end_time) && start + effectiveDuration > minutesOfDay(block.start_time);
      });
      if (!overlapsBooking && !overlapsBlock) slots.push(slot);
    }

    return Response.json({ enabled: true, slots, duration_minutes: baseDuration }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("SLP availability lookup failed:", error instanceof Error ? error.message : "Unknown error");
    return Response.json({ message: "Availability could not be loaded right now. Please contact SLP directly." }, { status: 503 });
  }
};
