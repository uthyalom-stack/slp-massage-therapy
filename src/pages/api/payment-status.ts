import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
export const prerender=false;
export const GET:APIRoute=async({url})=>{
 if(!env.DB)return Response.json({message:"Payment status unavailable."},{status:503});
 const code=(url.searchParams.get("code")||"").trim().toUpperCase();
 if(!code)return Response.json({message:"Payment code is required."},{status:400});
 const row=await env.DB.prepare("SELECT p.status,p.method,p.amount_ngn,p.rejection_reason,b.status AS booking_status FROM payment_transactions p JOIN bookings b ON b.id=p.booking_id WHERE p.payment_code=?").bind(code).first<{status:string;method:string;amount_ngn:number;rejection_reason:string;booking_status:string}>();
 if(!row)return Response.json({message:"Payment code not found."},{status:404});
 return Response.json({status:row.status,method:row.method,amount_ngn:row.amount_ngn,booking_status:row.booking_status,rejection_reason:row.rejection_reason},{headers:{"cache-control":"no-store"}});
};
