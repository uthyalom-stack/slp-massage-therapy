import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { isAdminRequest } from "@/lib/admin-auth";

export const prerender = false;

const clean = (value: unknown, max = 180) => typeof value === "string" ? value.trim().slice(0, max) : "";
const slug = (value: string) => value.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48);
const validImage = (value: string) => !value || value.startsWith("/") || /^https:\/\//i.test(value);

export const GET: APIRoute = async ({ request }) => {
  if (!await isAdminRequest(request)) return Response.json({ message: "Unauthorized." }, { status: 401 });
  if (!env.DB) return Response.json({ message: "Database is not connected." }, { status: 503 });
  const [categories, services, addons] = await Promise.all([
    env.DB.prepare("SELECT id, name, description, sort_order, active FROM service_categories ORDER BY sort_order, name").all(),
    env.DB.prepare("SELECT id, category_id, name, tagline, description, duration_minutes, price_ngn, image_url, options_json, sort_order, active FROM services ORDER BY sort_order, name").all(),
    env.DB.prepare("SELECT id, name, description, price_ngn, sort_order, active FROM add_ons ORDER BY sort_order, name").all()
  ]);
  return Response.json({ categories: categories.results, services: services.results, addons: addons.results }, { headers: { "cache-control": "no-store" } });
};

export const POST: APIRoute = async ({ request }) => {
  if (!await isAdminRequest(request)) return Response.json({ message: "Unauthorized." }, { status: 401 });
  if (!env.DB) return Response.json({ message: "Database is not connected." }, { status: 503 });
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return Response.json({ message: "Request rejected." }, { status: 403 });
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch { return Response.json({ message: "Invalid request." }, { status: 400 }); }
  const kind = clean(body.kind, 20);
  const name = clean(body.name, 100);
  const description = clean(body.description, 600);
  const sort = Number.isFinite(Number(body.sort_order)) ? Math.max(0, Math.min(9999, Math.trunc(Number(body.sort_order)))) : 0;
  const id = slug(name) + "-" + crypto.randomUUID().slice(0, 8);
  if (!name) return Response.json({ message: "A name is required." }, { status: 400 });
  try {
    if (kind === "category") {
      await env.DB.prepare("INSERT INTO service_categories (id, name, description, sort_order) VALUES (?, ?, ?, ?)").bind(id, name, description, sort).run();
    } else if (kind === "treatment") {
      const categoryId = clean(body.category_id, 80);
      const duration = Math.trunc(Number(body.duration_minutes));
      const price = Math.trunc(Number(body.price_ngn));
      const image = clean(body.image_url, 500);
      const tagline = clean(body.tagline, 120);
      const options = Array.isArray(body.options) ? body.options.map((v) => clean(v, 80)).filter(Boolean).slice(0, 20) : [];
      if (!categoryId || !Number.isInteger(duration) || duration < 10 || duration > 600 || !Number.isInteger(price) || price < 0 || price > 100000000 || !validImage(image)) return Response.json({ message: "Check the category, image URL, duration and price." }, { status: 400 });
      const category = await env.DB.prepare("SELECT id FROM service_categories WHERE id = ? AND active = 1").bind(categoryId).first();
      if (!category) return Response.json({ message: "Choose an active category." }, { status: 400 });
      await env.DB.prepare("INSERT INTO services (id, category_id, name, tagline, description, duration_minutes, price_ngn, image_url, options_json, sort_order, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)").bind(id, categoryId, name, tagline, description, duration, price, image, JSON.stringify(options), sort).run();
    } else if (kind === "addon") {
      const price = Math.trunc(Number(body.price_ngn));
      if (!Number.isInteger(price) || price < 0 || price > 100000000) return Response.json({ message: "Enter a valid add-on price." }, { status: 400 });
      await env.DB.prepare("INSERT INTO add_ons (id, name, description, price_ngn, sort_order, active) VALUES (?, ?, ?, ?, ?, 1)").bind(id, name, description, price, sort).run();
    } else {
      return Response.json({ message: "Choose a valid item type." }, { status: 400 });
    }
    return Response.json({ message: "Saved. Your public treatment menu will use this update.", id }, { status: 201 });
  } catch {
    return Response.json({ message: "We couldn't save that item. Refresh and try again." }, { status: 500 });
  }
};

export const PATCH: APIRoute = async ({ request }) => {
  if (!await isAdminRequest(request)) return Response.json({ message: "Unauthorized." }, { status: 401 });
  if (!env.DB) return Response.json({ message: "Database is not connected." }, { status: 503 });
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return Response.json({ message: "Request rejected." }, { status: 403 });
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch { return Response.json({ message: "Invalid request." }, { status: 400 }); }
  const kind = clean(body.kind, 20), id = clean(body.id, 100), name = clean(body.name, 100);
  if (!id || !name) return Response.json({ message: "An item and name are required." }, { status: 400 });
  const active = body.active === false || body.active === 0 ? 0 : 1;
  const description = clean(body.description, 600);
  const sort = Number.isFinite(Number(body.sort_order)) ? Math.max(0, Math.min(9999, Math.trunc(Number(body.sort_order)))) : 0;
  try {
    let result;
    if (kind === "category") {
      result = await env.DB.prepare("UPDATE service_categories SET name = ?, description = ?, sort_order = ?, active = ? WHERE id = ?").bind(name, description, sort, active, id).run();
    } else if (kind === "treatment") {
      const categoryId = clean(body.category_id, 80);
      const duration = Math.trunc(Number(body.duration_minutes)), price = Math.trunc(Number(body.price_ngn));
      const image = clean(body.image_url, 500), tagline = clean(body.tagline, 120);
      const options = Array.isArray(body.options) ? body.options.map((v) => clean(v, 80)).filter(Boolean).slice(0, 20) : [];
      if (!categoryId || !Number.isInteger(duration) || duration < 10 || duration > 600 || !Number.isInteger(price) || price < 0 || price > 100000000 || !validImage(image)) return Response.json({ message: "Check the category, image URL, duration and price." }, { status: 400 });
      const category = await env.DB.prepare("SELECT id FROM service_categories WHERE id = ? AND active = 1").bind(categoryId).first();
      if (!category) return Response.json({ message: "Choose an active category." }, { status: 400 });
      result = await env.DB.prepare("UPDATE services SET category_id = ?, name = ?, tagline = ?, description = ?, duration_minutes = ?, price_ngn = ?, image_url = ?, options_json = ?, sort_order = ?, active = ? WHERE id = ?").bind(categoryId, name, tagline, description, duration, price, image, JSON.stringify(options), sort, active, id).run();
    } else if (kind === "addon") {
      const price = Math.trunc(Number(body.price_ngn));
      if (!Number.isInteger(price) || price < 0 || price > 100000000) return Response.json({ message: "Enter a valid add-on price." }, { status: 400 });
      result = await env.DB.prepare("UPDATE add_ons SET name = ?, description = ?, price_ngn = ?, sort_order = ?, active = ? WHERE id = ?").bind(name, description, price, sort, active, id).run();
    } else {
      return Response.json({ message: "Choose a valid item type." }, { status: 400 });
    }
    if (!result?.meta?.changes) return Response.json({ message: "Item not found." }, { status: 404 });
    return Response.json({ message: "Changes saved." });
  } catch {
    return Response.json({ message: "We couldn't update that item. Check the details and try again." }, { status: 500 });
  }
};

export const DELETE: APIRoute = async ({ request }) => {
  if (!await isAdminRequest(request)) return Response.json({ message: "Unauthorized." }, { status: 401 });
  if (!env.DB) return Response.json({ message: "Database is not connected." }, { status: 503 });
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return Response.json({ message: "Request rejected." }, { status: 403 });
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch { return Response.json({ message: "Invalid request." }, { status: 400 }); }
  const kind = clean(body.kind, 20), id = clean(body.id, 100);
  if (!id || !["category", "treatment"].includes(kind)) return Response.json({ message: "Choose a valid category or service." }, { status: 400 });
  try {
    if (kind === "category") {
      const linked = await env.DB.prepare("SELECT COUNT(*) AS total FROM services WHERE category_id = ?").bind(id).first<{total:number}>();
      if (Number(linked?.total || 0) > 0) return Response.json({ message: "This category still has services. Move or remove those services before deleting it." }, { status: 409 });
      const result = await env.DB.prepare("DELETE FROM service_categories WHERE id = ?").bind(id).run();
      if (!result.meta?.changes) return Response.json({ message: "Category not found." }, { status: 404 });
    } else {
      const linked = await env.DB.prepare("SELECT COUNT(*) AS total FROM bookings WHERE service_id = ?").bind(id).first<{total:number}>();
      if (Number(linked?.total || 0) > 0) return Response.json({ message: "This service has booking history and cannot be deleted. Deactivate it instead." }, { status: 409 });
      const result = await env.DB.prepare("DELETE FROM services WHERE id = ?").bind(id).run();
      if (!result.meta?.changes) return Response.json({ message: "Service not found." }, { status: 404 });
    }
    return Response.json({ message: "Item deleted." });
  } catch {
    return Response.json({ message: "We couldn't delete this item. Refresh and try again." }, { status: 500 });
  }
};
