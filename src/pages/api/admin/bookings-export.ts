import type {APIRoute} from "astro";
import {env} from "cloudflare:workers";
import {isAdminRequest} from "@/lib/admin-auth";
export const prerender=false;
export const GET:APIRoute=async({request})=>{
 if(!await isAdminRequest(request))return new Response("Unauthorized.",{status:401});
 if(!env.DB)return new Response("Database unavailable.",{status:503});
 const rows=await env.DB.prepare("SELECT b.id,b.customer_name,b.phone,b.email,b.preferred_date,b.preferred_time,b.location_type,b.address,b.status,b.treatment_option,b.addon_names_snapshot,b.service_name_snapshot,b.service_price_snapshot,b.addon_total_ngn,b.created_at FROM bookings b ORDER BY b.created_at DESC").all();
 const cell=(v:unknown)=>'"'+String(v??"").replace(/"/g,'""')+'"';
 const header=["Booking ID","Customer","Phone","Email","Date","Time","Location","Address","Status","Service","Style","Add-ons","Service price NGN","Add-ons NGN","Requested at"];
 const lines=[header,...rows.results.map((r:any)=>[r.id,r.customer_name,r.phone,r.email,r.preferred_date,r.preferred_time,r.location_type,r.address,r.status,r.service_name_snapshot,r.treatment_option,r.addon_names_snapshot,r.service_price_snapshot,r.addon_total_ngn,r.created_at])].map(row=>row.map(cell).join(","));
 return new Response("\uFEFF"+lines.join("\r\n"),{headers:{"content-type":"text/csv; charset=utf-8","content-disposition":"attachment; filename=slp-bookings.csv","cache-control":"no-store"}});
};
