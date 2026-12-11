import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";

export const prerender = false;

export const GET: APIRoute = async ({ params }) => {
  if (!env.MEDIA) return new Response("Media storage is not connected.", { status: 503 });
  const key = String(params.key || "");
  if (!key || key.length > 500 || key.includes("..") || key.startsWith("/") || key.startsWith("payment-receipts/") || !/^[a-zA-Z0-9_./-]+$/.test(key)) return new Response("Not found.", { status: 404 });
  const object = await env.MEDIA.get(key);
  if (!object) return new Response("Not found.", { status: 404 });
  const headers = new Headers();
  headers.set("content-type", object.httpMetadata?.contentType || "application/octet-stream");
  headers.set("cache-control", object.httpMetadata?.cacheControl || "public, max-age=86400");
  headers.set("x-content-type-options", "nosniff");
  if (object.httpEtag) headers.set("etag", object.httpEtag);
  return new Response(object.body, { headers });
};
