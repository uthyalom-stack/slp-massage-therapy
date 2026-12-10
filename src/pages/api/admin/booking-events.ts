import type {APIRoute} from "astro";
import {env} from "cloudflare:workers";
import {isAdminRequest} from "@/lib/admin-auth";
export const prerender=false;
export const GET:APIRoute=async({request})=>{
 if(!await isAdminRequest(request))return Response.json({message:"Unauthorized."},{status:401});
 if(!env.DB)return Response.json({message:"Database unavailable."},{status:503});
 const id=new URL(request.url).searchParams.get("booking")||"";
 if(!id)return Response.json({message:"Booking ID required."},{status:400});
 const rows=await env.DB.prepare("SELECT id,old_status,new_status,note,actor,created_at FROM booking_events WHERE booking_id=? ORDER BY created_at DESC").bind(id).all();
 return Response.json({events:rows.results},{headers:{"cache-control":"no-store"}});
};
