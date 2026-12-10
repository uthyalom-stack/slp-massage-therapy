import type { APIRoute } from "astro";
import { createAdminCookie, verifyAdminPassword } from "@/lib/admin-auth";

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return Response.json({ message: "Request rejected." }, { status: 403 });
  }
  let body: { password?: unknown };
  try { body = await request.json() as { password?: unknown }; }
  catch { return Response.json({ message: "Enter your password." }, { status: 400 }); }
  const password = typeof body.password === "string" ? body.password.slice(0, 200) : "";
  if (!await verifyAdminPassword(password)) {
    return Response.json({ message: "The password is incorrect or admin access has not been configured." }, { status: 401 });
  }
  return new Response(JSON.stringify({ message: "Signed in." }), {
    status: 200,
    headers: { "content-type": "application/json", "set-cookie": await createAdminCookie(), "cache-control": "no-store" }
  });
};