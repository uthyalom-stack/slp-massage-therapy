import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { isAdminRequest } from "@/lib/admin-auth";
import { sendCustomerBookingEmail } from "@/lib/customer-email";
export const prerender = false;
const safe = (v:unknown,n=180) => typeof v==="string" ? v.trim().slice(0,n) : "";
const validDate = (v:string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v+"T00:00:00Z")) && new Date(v+"T00:00:00Z").toISOString().slice(0,10)===v;
const validTime = (v:string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const minutes = (v:string) => {const [h,m]=v.split(":").map(Number);return h*60+m;};
const phoneKey = (v:string) => v.replace(/\D/g,"").replace(/^0/,"234");
async function checkSlot(db:D1Database,date:string,time:string,duration:number,ignoreId="") {
 const settingsRows=await db.prepare("SELECT key,value FROM site_settings WHERE key IN ('booking_schedule_enabled','business_timezone','business_hours_json','booking_buffer_minutes')").all<{key:string;value:string}>();
 const settings=Object.fromEntries(settingsRows.results.map(r=>[r.key,r.value]));
 const total=duration+Math.max(0,Number(settings.booking_buffer_minutes||0)),start=minutes(time),end=start+total;
 const blocks=await db.prepare("SELECT all_day,start_time,end_time FROM blocked_dates WHERE block_date=?").bind(date).all<{all_day:number;start_time:string|null;end_time:string|null}>();
 if(blocks.results.some(b=>b.all_day===1||(b.start_time&&b.end_time&&timePlus(time,total)>b.start_time&&time<b.end_time)))return "That time is blocked in the availability calendar.";
 if(settings.booking_schedule_enabled==="true"){
  const timezone=settings.business_timezone||"Africa/Lagos";
  let hours:Record<string,{open?:string;close?:string;closed?:boolean}>={};try{hours=JSON.parse(settings.business_hours_json||"{}");}catch{return "Business hours are not valid in Website settings.";}
  const weekday=new Intl.DateTimeFormat("en-US",{timeZone:timezone,weekday:"short"}).format(new Date(date+"T12:00:00Z")).toLowerCase().slice(0,3),rule=hours[weekday];
  if(!rule||rule.closed||!rule.open||!rule.close)return "SLP is not accepting appointments on that day.";
  if(!validTime(rule.open)||!validTime(rule.close)||start<minutes(rule.open)||end>minutes(rule.close))return "That time is outside SLP's configured appointment hours.";
 }
 const existing=await db.prepare("SELECT id,preferred_time,COALESCE(NULLIF(service_duration_snapshot,0),30) AS duration FROM bookings WHERE preferred_date=? AND status IN ('pending','confirmed') AND id<>?").bind(date,ignoreId).all<{id:string;preferred_time:string;duration:number}>();
 if(existing.results.some(b=>start<minutes(b.preferred_time)+Number(b.duration)+Math.max(0,Number(settings.booking_buffer_minutes||0))&&end>minutes(b.preferred_time)))return "That time overlaps another active appointment.";
 return "";
}
function timePlus(time:string,mins:number){const n=minutes(time)+mins;return String(Math.floor(n/60)%24).padStart(2,"0")+":"+String(n%60).padStart(2,"0");}
export const GET:APIRoute=async({request})=>{
 if(!await isAdminRequest(request))return Response.json({message:"Unauthorized."},{status:401});
 if(!env.DB)return Response.json({message:"Database is not connected."},{status:503});
 const u=new URL(request.url),q=safe(u.searchParams.get("q"),100),status=safe(u.searchParams.get("status"),20),date=safe(u.searchParams.get("date"),10);
 const limit=Math.max(1,Math.min(100,Number(u.searchParams.get("limit")||50))),offset=Math.max(0,Math.min(100000,Number(u.searchParams.get("offset")||0)));
 const where:string[]=[];const values:unknown[]=[];
 if(q){where.push("(b.customer_name LIKE ? OR b.phone LIKE ? OR b.email LIKE ?)");values.push("%"+q+"%","%"+q+"%","%"+q+"%");}
 if(["pending","confirmed","completed","cancelled"].includes(status)){where.push("b.status=?");values.push(status);}
 if(validDate(date)){where.push("b.preferred_date=?");values.push(date);}
 const clause=where.length?"WHERE "+where.join(" AND "):"";
 const [rows,count]=await Promise.all([
  env.DB.prepare("SELECT b.id,b.customer_name,b.phone,b.email,b.preferred_date,b.preferred_time,b.location_type,b.address,b.notes,b.status,b.created_at,b.treatment_option,b.addon_total_ngn,COALESCE(NULLIF(b.service_name_snapshot,''),s.name) AS service_name,COALESCE(NULLIF(b.service_price_snapshot,0),s.price_ngn) AS service_price,COALESCE(NULLIF(b.service_duration_snapshot,0),s.duration_minutes) AS duration_minutes,COALESCE(NULLIF(b.addon_names_snapshot,''),(SELECT group_concat(a.name,', ') FROM add_ons a WHERE instr(b.addon_ids_json,a.id)>0)) AS addon_names FROM bookings b LEFT JOIN services s ON s.id=b.service_id "+clause+" ORDER BY b.preferred_date DESC,b.preferred_time DESC,b.created_at DESC LIMIT ? OFFSET ?").bind(...values,limit,offset).all(),
  env.DB.prepare("SELECT COUNT(*) AS total FROM bookings b "+clause).bind(...values).first<{total:number}>()
 ]);
 return Response.json({bookings:rows.results,total:Number(count?.total||0),limit,offset},{headers:{"cache-control":"no-store"}});
};
export const POST:APIRoute=async({request})=>{
 if(!await isAdminRequest(request))return Response.json({message:"Unauthorized."},{status:401});
 if(!env.DB)return Response.json({message:"Database is not connected."},{status:503});
 const origin=request.headers.get("origin");if(origin&&origin!==new URL(request.url).origin)return Response.json({message:"Request rejected."},{status:403});
 let b:Record<string,unknown>;try{b=await request.json() as Record<string,unknown>;}catch{return Response.json({message:"Invalid request."},{status:400});}
 const name=safe(b.customer_name,90),phone=safe(b.phone,30),email=safe(b.email,120),service=safe(b.service_id,80),date=safe(b.preferred_date,10),time=safe(b.preferred_time,5),location=safe(b.location_type,30),address=safe(b.address,300),notes=safe(b.notes,800),status=safe(b.status,20);
 if(!name||phone.replace(/\D/g,"").length<7||!service||!validDate(date)||!validTime(time)||!["home","client_location","discuss"].includes(location)||!["pending","confirmed"].includes(status))return Response.json({message:"Complete the customer, service, date, time, location and status fields."},{status:400});
 if(email&&!/^\S+@\S+\.\S+$/.test(email))return Response.json({message:"Enter a valid customer email."},{status:400});
 const addressRule=await env.DB.prepare("SELECT value FROM site_settings WHERE key='booking_require_address_for_home_service'").first<{value:string}>();
 if(location==="client_location"&&addressRule?.value!=="false"&&address.length===0)return Response.json({message:"An address is required for a home-service appointment."},{status:400});
 const serviceRow=await env.DB.prepare("SELECT id,name,price_ngn,duration_minutes FROM services WHERE id=? AND active=1").bind(service).first<{id:string;name:string;price_ngn:number;duration_minutes:number}>();
 if(!serviceRow)return Response.json({message:"Choose an active service."},{status:400});
 if(status==="confirmed"||status==="pending"){const conflict=await checkSlot(env.DB,date,time,Number(serviceRow.duration_minutes));if(conflict)return Response.json({message:conflict},{status:409});}
 const id=crypto.randomUUID();
 await env.DB.prepare("INSERT INTO bookings (id,customer_name,phone,phone_normalized,email,service_id,preferred_date,preferred_time,location_type,address,notes,status,service_name_snapshot,service_price_snapshot,service_duration_snapshot) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(id,name,phone,phoneKey(phone),email||null,service,date,time,location,address||null,notes||null,status,serviceRow.name,Number(serviceRow.price_ngn),Number(serviceRow.duration_minutes)).run();
 await env.DB.prepare("INSERT INTO customers (id,phone_normalized,customer_name,phone,email,updated_at) VALUES (?,?,?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(phone_normalized) DO UPDATE SET customer_name=excluded.customer_name,phone=excluded.phone,email=COALESCE(excluded.email,customers.email),updated_at=CURRENT_TIMESTAMP").bind(crypto.randomUUID(),phoneKey(phone),name,phone,email||null).run();
 await env.DB.prepare("INSERT INTO booking_events (id,booking_id,new_status,note,actor) VALUES (?,?,?,?, 'admin')").bind(crypto.randomUUID(),id,status,"Appointment manually created by admin").run();
 if(email){try{await sendCustomerBookingEmail(env.DB,{to:email,kind:status==="confirmed"?"confirmed":"received",customerName:name,serviceName:serviceRow.name,date,time});}catch(error){console.error("Manual booking email failed:",error instanceof Error?error.message:"Unknown error");}}
 return Response.json({message:"Manual appointment saved.",id},{status:201});
};
export const PATCH:APIRoute=async({request})=>{
 if(!await isAdminRequest(request))return Response.json({message:"Unauthorized."},{status:401});
 if(!env.DB)return Response.json({message:"Database is not connected."},{status:503});
 const origin=request.headers.get("origin");if(origin&&origin!==new URL(request.url).origin)return Response.json({message:"Request rejected."},{status:403});
 let b:{id?:unknown;status?:unknown;note?:unknown;preferred_date?:unknown;preferred_time?:unknown};try{b=await request.json() as typeof b;}catch{return Response.json({message:"Invalid request."},{status:400});}
 const id=safe(b.id,80),status=safe(b.status,20),note=safe(b.note,500),date=safe(b.preferred_date,10),time=safe(b.preferred_time,5);
 if(!id||!["pending","confirmed","completed","cancelled"].includes(status))return Response.json({message:"Choose a valid booking status."},{status:400});
 const previous=await env.DB.prepare("SELECT status,preferred_date,preferred_time,service_duration_snapshot,customer_name,email,COALESCE(NULLIF(service_name_snapshot,''),(SELECT name FROM services WHERE id=service_id)) AS service_name FROM bookings WHERE id=?").bind(id).first<{status:string;preferred_date:string;preferred_time:string;service_duration_snapshot:number;customer_name:string;email:string|null;service_name:string}>();
 if(!previous)return Response.json({message:"Booking not found."},{status:404});
 const targetDate=date||previous.preferred_date,targetTime=time||previous.preferred_time;
 if(!validDate(targetDate)||!validTime(targetTime))return Response.json({message:"Choose a valid appointment date and time."},{status:400});
 const changed=targetDate!==previous.preferred_date||targetTime!==previous.preferred_time;
 if(changed&&["completed","cancelled"].includes(previous.status))return Response.json({message:"Completed or cancelled appointments cannot be rescheduled."},{status:409});
 if(status==="pending"||status==="confirmed"){const conflict=await checkSlot(env.DB,targetDate,targetTime,Number(previous.service_duration_snapshot||30),id);if(conflict)return Response.json({message:conflict},{status:409});}
 await env.DB.batch([
  env.DB.prepare("UPDATE bookings SET status=?,preferred_date=?,preferred_time=? WHERE id=?").bind(status,targetDate,targetTime,id),
  env.DB.prepare("INSERT INTO booking_events (id,booking_id,old_status,new_status,note,actor) VALUES (?,?,?,?,?,'admin')").bind(crypto.randomUUID(),id,previous.status,status,note||(changed?"Rescheduled from "+previous.preferred_date+" "+previous.preferred_time+" to "+targetDate+" "+targetTime:""))
 ]);
 if(previous.email&&(changed||(status!==previous.status&&(status==="confirmed"||status==="cancelled")))){try{await sendCustomerBookingEmail(env.DB,{to:previous.email,kind:changed?"rescheduled":status==="confirmed"?"confirmed":"cancelled",customerName:previous.customer_name,serviceName:previous.service_name,date:targetDate,time:targetTime});}catch(error){console.error("Booking update email failed:",error instanceof Error?error.message:"Unknown error");}}
 return Response.json({message:changed?"Appointment rescheduled and saved.":"Booking updated."});
};
