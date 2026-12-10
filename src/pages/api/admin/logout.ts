import type { APIRoute } from "astro";
import { clearAdminCookie } from "@/lib/admin-auth";

export const prerender = false;
export const POST: APIRoute = async () => new Response(JSON.stringify({ message: "Signed out." }), {
  status: 200,
  headers: { "content-type": "application/json", "set-cookie": clearAdminCookie, "cache-control": "no-store" }
});