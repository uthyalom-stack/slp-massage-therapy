import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { isAdminRequest } from "@/lib/admin-auth";
import { SITE_DEFAULTS } from "@/lib/site-content";
import { encryptTelegramToken } from "@/lib/telegram";

export const prerender = false;

const safeUrl = (value: string) => !value || value.startsWith("/") && !value.startsWith("//") || /^https:\/\//i.test(value);
const isColor = (value: string) => /^#[0-9a-f]{6}$/i.test(value);

export const GET: APIRoute = async ({ request }) => {
  if (!await isAdminRequest(request)) return Response.json({ message: "Unauthorized." }, { status: 401 });
  if (!env.DB) return Response.json({ message: "Database is not connected." }, { status: 503 });
  const [rows, secrets] = await Promise.all([
    env.DB.prepare("SELECT key, value FROM site_settings").all<{key:string;value:string}>(),
    Promise.resolve({ database: !!env.DB, adminPassword: !!env.ADMIN_PASSWORD, sessionSecret: !!env.SESSION_SECRET, flutterwaveSecret: !!(env as unknown as Record<string,string|undefined>).FLUTTERWAVE_SECRET_KEY, paystackSecret: !!(env as unknown as Record<string,string|undefined>).PAYSTACK_SECRET_KEY })
  ]);
  const settings = { ...SITE_DEFAULTS };
  for (const row of rows.results) if (row.key in settings) settings[row.key] = String(row.value ?? "");
  const telegramToken = rows.results.find((row) => row.key === "telegram_bot_token_encrypted")?.value;
  return Response.json({ settings, system: { ...secrets, telegramBotToken: !!telegramToken, telegramChatId: !!settings.telegram_chat_id } }, { headers: { "cache-control": "no-store" } });
};

export const PUT: APIRoute = async ({ request }) => {
  if (!await isAdminRequest(request)) return Response.json({ message: "Unauthorized." }, { status: 401 });
  if (!env.DB) return Response.json({ message: "Database is not connected." }, { status: 503 });
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return Response.json({ message: "Request rejected." }, { status: 403 });
  let body: { settings?: Record<string, unknown>; telegramBotToken?: unknown; clearTelegramBotToken?: boolean };
  try { body = await request.json() as { settings?: Record<string, unknown> }; }
  catch { return Response.json({ message: "Invalid settings request." }, { status: 400 }); }
  if (!body.settings || typeof body.settings !== "object" || Array.isArray(body.settings)) return Response.json({ message: "No settings were supplied." }, { status: 400 });

  const entries: Array<[string,string]> = [];
  for (const [key, raw] of Object.entries(body.settings)) {
    if (!(key in SITE_DEFAULTS)) continue;
    const value = typeof raw === "boolean" ? String(raw) : typeof raw === "number" && Number.isFinite(raw) ? String(raw) : typeof raw === "string" ? raw.trim().slice(0, 2000) : "";
    if (key.startsWith("theme_") && !isColor(value)) return Response.json({ message: "Please enter a valid six-digit hex colour for " + key.replaceAll("_", " ") + "." }, { status: 400 });
    if (key === "heading_font" && !["Playfair Display","Cormorant Garamond","DM Serif Display","Libre Baskerville","Lora"].includes(value)) return Response.json({ message: "Choose a supported heading font." }, { status: 400 });
    if (key === "body_font" && !["DM Sans","Inter","Lato","Montserrat","Open Sans"].includes(value)) return Response.json({ message: "Choose a supported body font." }, { status: 400 });
    if (key.endsWith("_url") && !safeUrl(value)) return Response.json({ message: "Use a secure https image or profile URL for " + key.replaceAll("_", " ") + "." }, { status: 400 });
    if (["booking_min_notice_hours","booking_max_days_ahead","booking_buffer_minutes","booking_slot_interval_minutes","booking_request_limit_per_hour","reminder_hours_before","payment_hold_hours"].includes(key) && (!/^\d+$/.test(value) || Number(value) > 10000)) return Response.json({ message: "Enter a valid non-negative number for " + key.replaceAll("_", " ") + "." }, { status: 400 });
    if (key === "payment_hold_hours" && (Number(value) < 24 || Number(value) > 48)) return Response.json({ message: "The payment reservation window must be between 24 and 48 hours." }, { status: 400 });
    if (key === "payment_manual_account_number" && value && !/^\\d{10}$/.test(value)) return Response.json({ message: "Enter a valid 10-digit Nigerian bank account number." }, { status: 400 });
    if (key === "payment_flutterwave_enabled" && value === "true" && !(env as unknown as Record<string,string|undefined>).FLUTTERWAVE_SECRET_KEY) return Response.json({ message: "Add FLUTTERWAVE_SECRET_KEY as a Cloudflare Worker secret before enabling Flutterwave." }, { status: 400 });
    if (key === "payment_paystack_enabled" && value === "true" && !(env as unknown as Record<string,string|undefined>).PAYSTACK_SECRET_KEY) return Response.json({ message: "Add PAYSTACK_SECRET_KEY as a Cloudflare Worker secret before enabling Paystack." }, { status: 400 });
    if (key === "business_timezone" && value) { try { new Intl.DateTimeFormat("en-US", { timeZone: value }); } catch { return Response.json({ message: "Enter a valid IANA timezone, for example Africa/Lagos." }, { status: 400 }); } }
    if (key === "business_hours_json" && value) { try { const hours = JSON.parse(value); const days = ["mon","tue","wed","thu","fri","sat","sun"]; if (!hours || typeof hours !== "object" || Array.isArray(hours) || Object.keys(hours).some(day => !days.includes(day)) || Object.values(hours).some((v: any) => !v || typeof v !== "object" || (v.closed !== true && (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v.open || "") || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v.close || ""))))) throw new Error(); } catch { return Response.json({ message: "Business hours must be valid JSON. Example: {\\\"mon\\\":{\\\"open\\\":\\\"09:00\\\",\\\"close\\\":\\\"18:00\\\"}}." }, { status: 400 }); } }
    if ((key === "email_display" || key === "email_from_address") && value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return Response.json({ message: "Enter a valid public email address." }, { status: 400 });
    if (key === "whatsapp_number" && value && !/^\+?[0-9]{8,16}$/.test(value.replace(/[\s()-]/g, ""))) return Response.json({ message: "Enter the WhatsApp number using international digits." }, { status: 400 });
    entries.push([key, value]);
  }
  const telegramToken = typeof body.telegramBotToken === "string" ? body.telegramBotToken.trim() : "";
  if (telegramToken && (telegramToken.length > 200 || !/^\d{5,15}:[A-Za-z0-9_-]{20,}$/.test(telegramToken))) return Response.json({ message: "Enter a valid Telegram bot token from BotFather." }, { status: 400 });
  if (body.clearTelegramBotToken === true) entries.push(["telegram_bot_token_encrypted", ""]);
  if (telegramToken) {
    if (!env.SESSION_SECRET) return Response.json({ message: "SESSION_SECRET is required before Telegram credentials can be saved securely." }, { status: 503 });
    try { entries.push(["telegram_bot_token_encrypted", await encryptTelegramToken(telegramToken, env.SESSION_SECRET)]); }
    catch { return Response.json({ message: "The Telegram bot token could not be protected. Please try again." }, { status: 500 }); }
  }
  const chatId = entries.find(([key]) => key === "telegram_chat_id")?.[1] || "";
  if (chatId && !/^-?\d{1,25}$/.test(chatId) && !/^@[A-Za-z0-9_]{5,}$/.test(chatId)) return Response.json({ message: "Enter a numeric Telegram chat ID or a public channel username beginning with @." }, { status: 400 });
  if (!entries.length) return Response.json({ message: "No recognised settings were supplied." }, { status: 400 });
  try {
    const statements = entries.map(([key,value]) => env.DB!.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP").bind(key,value));
    await env.DB.batch(statements);
    if (body.clearTelegramBotToken === true && !telegramToken) await env.DB.prepare("DELETE FROM site_settings WHERE key = ?").bind("telegram_bot_token_encrypted").run();
    return Response.json({ message: "Website settings saved. The public website now uses your changes.", saved: entries.length }, { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json({ message: "We couldn't save the website settings. Please try again." }, { status: 500 });
  }
};
