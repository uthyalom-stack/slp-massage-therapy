import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { isAdminRequest } from "@/lib/admin-auth";
export const prerender=false;
export const GET:APIRoute=async({request,params})=>{
 if(!await isAdminRequest(request))return new Response("Unauthorized",{status:401});
 if(!env.DB||!env.MEDIA)return new Response("Receipt storage unavailable",{status:503});
 const row=await env.DB.prepare("SELECT receipt_key FROM payment_transactions WHERE id=?").bind(params.id||"").first<{receipt_key:string}>();
 if(!row?.receipt_key)return new Response("Receipt not found",{status:404});
 const object=await env.MEDIA.get(row.receipt_key);if(!object)return new Response("Receipt not found",{status:404});
 const headers=new Headers();headers.set("content-type",object.httpMetadata?.contentType||"application/octet-stream");headers.set("cache-control","private, no-store");headers.set("content-disposition","inline; filename=\"payment-receipt\"");headers.set("x-content-type-options","nosniff");
 return new Response(object.body,{headers});
};
