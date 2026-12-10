import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { isAdminRequest } from "@/lib/admin-auth";
import { sendTelegramMessage } from "@/lib/telegram";

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return Response.json({ message: "Request rejected." }, { status: 403 });
  if (!await isAdminRequest(request)) return Response.json({ message: "Unauthorized." }, { status: 401 });
  if (!env.DB || !env.SESSION_SECRET) return Response.json({ message: "Database or session secret is not configured." }, { status: 503 });
  try {
    const sent = await sendTelegramMessage(env.DB, env.SESSION_SECRET, "SLP Massage Therapy\n\nTelegram booking notifications are connected. New booking requests will be sent to this chat.");
    if (!sent) return Response.json({ message: "Add and save both the bot token and Telegram chat ID first." }, { status: 400 });
    return Response.json({ message: "Test message sent to Telegram." });
  } catch {
    return Response.json({ message: "Telegram could not deliver the test message. Check the bot token and chat ID, then try again." }, { status: 502 });
  }
};
