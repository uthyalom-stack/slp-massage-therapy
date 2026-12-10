import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";

export const prerender = false;

export const GET: APIRoute = async () => {
  if (!env.DB) return Response.json({ categories: [], services: [], addons: [] }, { status: 503 });
  const [categories, services, addons] = await Promise.all([
    env.DB.prepare("SELECT id, name, description FROM service_categories WHERE active = 1 ORDER BY sort_order, name").all(),
    env.DB.prepare("SELECT s.id, s.category_id, s.name, s.tagline, s.description, s.duration_minutes, s.price_ngn, s.image_url, s.options_json FROM services s JOIN service_categories c ON c.id = s.category_id AND c.active = 1 WHERE s.active = 1 ORDER BY s.sort_order, s.name").all(),
    env.DB.prepare("SELECT id, name, description, price_ngn FROM add_ons WHERE active = 1 ORDER BY sort_order, name").all()
  ]);
  const safeServices = services.results.map((item) => {
    let options: string[] = [];
    try { const parsed = JSON.parse(String(item.options_json ?? "[]")); if (Array.isArray(parsed)) options = parsed.filter((value): value is string => typeof value === "string"); } catch {}
    return { ...item, options };
  });
  return Response.json({ categories: categories.results, services: safeServices, addons: addons.results }, { headers: { "cache-control": "public, max-age=60, stale-while-revalidate=300" } });
};
