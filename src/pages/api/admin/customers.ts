import type {APIRoute} from "astro";
import {env} from "cloudflare:workers";
import {isAdminRequest} from "@/lib/admin-auth";
export const prerender=false;
export const GET:APIRoute=async({request})=>{
 if(!await isAdminRequest(request))return Response.json({message:"Unauthorized."},{status:401});
 if(!env.DB)return Response.json({message:"Database unavailable."},{status:503});
 const u=new URL(request.url),q=(u.searchParams.get("q")||"").trim().slice(0,100),limit=Math.max(1,Math.min(100,Number(u.searchParams.get("limit")||50))),offset=Math.max(0,Number(u.searchParams.get("offset")||0));
 const where=q?"WHERE c.customer_name LIKE ? OR c.phone LIKE ? OR c.email LIKE ?":"",args=q?["%"+q+"%","%"+q+"%","%"+q+"%"]:[];
 const rows=await env.DB.prepare("SELECT c.id,c.customer_name,c.phone,c.email,c.notes,c.created_at,c.updated_at,COUNT(b.id) AS booking_count,MAX(b.preferred_date) AS last_appointment FROM customers c LEFT JOIN bookings b ON b.phone_normalized=c.phone_normalized "+where+" GROUP BY c.id ORDER BY last_appointment DESC,c.customer_name LIMIT ? OFFSET ?").bind(...args,limit,offset).all();
 return Response.json({customers:rows.results},{headers:{"cache-control":"no-store"}});
};
export const PATCH:APIRoute=async({request})=>{
 if(!await isAdminRequest(request))return Response.json({message:"Unauthorized."},{status:401});
 if(!env.DB)return Response.json({message:"Database unavailable."},{status:503});
 let b:any;try{b=await request.json();}catch{return Response.json({message:"Invalid request."},{status:400});}
 const id=typeof b.id==="string"?b.id:"",notes=typeof b.notes==="string"?b.notes.trim().slice(0,2000):"";
 if(!id)return Response.json({message:"Customer ID required."},{status:400});
 const r=await env.DB.prepare("UPDATE customers SET notes=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(notes,id).run();
 return Response.json({message:r.meta?.changes?"Customer notes saved.":"Customer not found."},{status:r.meta?.changes?200:404});
};
