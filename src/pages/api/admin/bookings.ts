import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { isAdminRequest } from "@/lib/admin-auth";
import { sendCustomerBookingEmail } from "@/lib/customer-email";
export const prerender = false;
const safe = (v: unknown, n = 120) => typeof v === "string" ? v.trim().slice(0,n) : "";
export const GET: APIRoute = async ({request}) => {
  if (!await isAdminRequest(request)) return Response.json({message:"Unauthorized."},{status:401});
  if (!env.DB) return Response.json({message:"Database is not connected."},{status:503});
  const u = new URL(request.url), q=safe(u.searchParams.get("q"),100), status=safe(u.searchParams.get("status"),20), date=safe(u.searchParams.get("date"),10);
  const limit=Math.max(1,Math.min(100,Number(u.searchParams.get("limit")||50))), offset=Math.max(0,Math.min(100000,Number(u.searchParams.get("offset")||0)));
  const where:string[]=[]; const values:unknown[]=[];
  if(q){where.push("(b.customer_name LIKE ? OR b.phone LIKE ? OR b.email LIKE ?)");values.push("%"+q+"%","%"+q+"%","%"+q+"%");}
  if(["pending","confirmed","completed","cancelled"].includes(status)){where.push("b.status=?");values.push(status);}
  if(/^\d{4}-\d{2}-\d{2}$/.test(date)){where.push("b.preferred_date=?");values.push(date);}
  const clause=where.length?"WHERE "+where.join(" AND "):"";
  const [rows,count]=await Promise.all([
    env.DB.prepare("SELECT b.id,b.customer_name,b.phone,b.email,b.preferred_date,b.preferred_time,b.location_type,b.address,b.notes,b.status,b.created_at,b.treatment_option,b.addon_total_ngn,COALESCE(NULLIF(b.service_name_snapshot,''),s.name) AS service_name,COALESCE(NULLIF(b.service_price_snapshot,0),s.price_ngn) AS service_price,COALESCE(NULLIF(b.service_duration_snapshot,0),s.duration_minutes) AS duration_minutes,COALESCE(NULLIF(b.addon_names_snapshot,''),(SELECT group_concat(a.name,', ') FROM add_ons a WHERE instr(b.addon_ids_json,a.id)>0)) AS addon_names FROM bookings b LEFT JOIN services s ON s.id=b.service_id "+clause+" ORDER BY b.preferred_date DESC,b.preferred_time DESC,b.created_at DESC LIMIT ? OFFSET ?").bind(...values,limit,offset).all(),
    env.DB.prepare("SELECT COUNT(*) AS total FROM bookings b "+clause).bind(...values).first<{total:number}>()
  ]);
  return Response.json({bookings:rows.results,total:Number(count?.total||0),limit,offset},{headers:{"cache-control":"no-store"}});
};
export const PATCH: APIRoute = async ({request}) => {
  if(!await isAdminRequest(request))return Response.json({message:"Unauthorized."},{status:401});
  if(!env.DB)return Response.json({message:"Database is not connected."},{status:503});
  const origin=request.headers.get("origin");if(origin&&origin!==new URL(request.url).origin)return Response.json({message:"Request rejected."},{status:403});
  let body:{id?:unknown;status?:unknown;note?:unknown};try{body=await request.json() as typeof body;}catch{return Response.json({message:"Invalid request."},{status:400});}
  const id=safe(body.id,80),status=safe(body.status,20),note=safe(body.note,500);
  if(!id||!["pending","confirmed","completed","cancelled"].includes(status))return Response.json({message:"Choose a valid booking status."},{status:400});
  const previous=await env.DB.prepare("SELECT status,preferred_date,preferred_time,service_duration_snapshot,customer_name,email,COALESCE(NULLIF(service_name_snapshot,''),(SELECT name FROM services WHERE id=service_id)) AS service_name FROM bookings WHERE id=?").bind(id).first<{status:string;preferred_date:string;preferred_time:string;service_duration_snapshot:number;customer_name:string;email:string|null;service_name:string}>();
  if(!previous)return Response.json({message:"Booking not found."},{status:404});
  if(status==="confirmed"){
    const conflicts=await env.DB.prepare("SELECT id,preferred_time,service_duration_snapshot FROM bookings WHERE preferred_date=? AND status='confirmed' AND id<>?").bind(previous.preferred_date,id).all<{id:string;preferred_time:string;service_duration_snapshot:number}>();
    const toMin=(s:string)=>{const [h,m]=s.split(":").map(Number);return h*60+m;};
    const start=toMin(previous.preferred_time),end=start+Math.max(1,Number(previous.service_duration_snapshot||30));
    const conflict=conflicts.results.some(b=>start<toMin(b.preferred_time)+Math.max(1,Number(b.service_duration_snapshot||30))&&end>toMin(b.preferred_time));
    if(conflict)return Response.json({message:"This booking overlaps another confirmed appointment. Resolve the conflict before confirming."},{status:409});
  }
  await env.DB.batch([
    env.DB.prepare("UPDATE bookings SET status=? WHERE id=?").bind(status,id),
    env.DB.prepare("INSERT INTO booking_events (id,booking_id,old_status,new_status,note,actor) VALUES (?,?,?,?,?,'admin')").bind(crypto.randomUUID(),id,previous.status,status,note)
  ]);
  if(previous.email&&status!==previous.status&&(status==="confirmed"||status==="cancelled")){try{await sendCustomerBookingEmail(env.DB,{to:previous.email,kind:status==="confirmed"?"confirmed":"cancelled",customerName:previous.customer_name,serviceName:previous.service_name,date:previous.preferred_date,time:previous.preferred_time});}catch(error){console.error("SLP customer status email failed:",error instanceof Error?error.message:"Unknown error");}}
  return Response.json({message:"Booking updated."});
};
