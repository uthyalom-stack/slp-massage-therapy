import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { isAdminRequest } from "@/lib/admin-auth";

export const prerender = false;
const MAX_BYTES = 8 * 1024 * 1024;
const TYPES: Record<string, { extension: string; signature: (bytes: Uint8Array) => boolean }> = {
  "image/jpeg": { extension: "jpg", signature: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  "image/png": { extension: "png", signature: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a },
  "image/webp": { extension: "webp", signature: (b) => b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 }
};

export const POST: APIRoute = async ({ request }) => {
  if (!await isAdminRequest(request)) return Response.json({ message: "Unauthorized." }, { status: 401 });
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return Response.json({ message: "Request rejected." }, { status: 403 });
  if (!env.MEDIA) return Response.json({ message: "Cloudflare R2 is not connected yet. Enable R2 and connect the SLP media bucket to activate image uploads. Your existing image URLs are unchanged." }, { status: 503 });
  try {
    const form = await request.formData();
    const file = form.get("file");
    const folder = String(form.get("folder") || "site");
    if (!(file instanceof File)) return Response.json({ message: "Choose an image file first." }, { status: 400 });
    if (file.size < 12 || file.size > MAX_BYTES) return Response.json({ message: "Images must be no larger than 8 MB." }, { status: 400 });
    if (!["site", "services"].includes(folder)) return Response.json({ message: "Invalid image destination." }, { status: 400 });
    const type = TYPES[file.type.toLowerCase()];
    if (!type) return Response.json({ message: "Only JPEG, PNG and WebP images are supported." }, { status: 400 });
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!type.signature(bytes)) return Response.json({ message: "The file contents do not match a supported image format." }, { status: 400 });
    const key = (folder === "services" ? "service-images/" : "site-assets/") + crypto.randomUUID() + "." + type.extension;
    await env.MEDIA.put(key, bytes, { httpMetadata: { contentType: file.type.toLowerCase(), cacheControl: "public, max-age=31536000, immutable" } });
    return Response.json({ url: new URL("/media/" + key, request.url).toString(), key, message: "Image uploaded successfully." });
  } catch {
    return Response.json({ message: "The image could not be uploaded. Please try again." }, { status: 500 });
  }
};
