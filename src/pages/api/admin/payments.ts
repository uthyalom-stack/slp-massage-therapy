import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { isAdminRequest } from "@/lib/admin-auth";
export const prerender=false;
const safe=(v:unknown,n=100)=>typeof v==="string"?v.trim().slice(0,n):"";
export const GET:APIRoute=async({request})=>{
 if(!await isAdminRequest(request))return Response.json({message:"Unauthorized."},{status:401});
 if(!env.DB)return Response.json({message:"Database unavailable."},{status:503});
 const url=new URL(request.url),status=safe(url.searchParams.get("status"),30),code=safe(url.searchParams.get("code"),80).toUpperCase();
 const where=["p.status IN ('awaiting_payment','submitted','rejected','verified','paid','failed','expired')"];
 const values:unknown[]=[];
 if(["awaiting_payment","submitted","rejected","verified","paid","failed","expired"].includes(status)){where.push("p.status=?");values.push(status);}
 if(code){where.push("p.payment_code=?");values.push(code);}
 const rows=await env.DB.prepare("SELECT p.id,p.booking_id,p.payment_code,p.method,p.amount_ngn,p.status,p.transfer_reference,p.rejection_reason,p.created_at,p.updated_at,b.customer_name,b.phone,b.email,b.preferred_date,b.preferred_time,b.status AS booking_status FROM payment_transactions p JOIN bookings b ON b.id=p.booking_id WHERE "+where.join(" AND ")+" ORDER BY CASE p.status WHEN 'submitted' THEN 0 WHEN 'awaiting_payment' THEN 1 ELSE 2 END,p.created_at DESC LIMIT 200").bind(...values).all();
 return Response.json({payments:rows.results},{headers:{"cache-control":"no-store"}});
};
export const POST:APIRoute=async({request})=>{
 if(!await isAdminRequest(request))return Response.json({message:"Unauthorized."},{status:401});
 if(!env.DB)return Response.json({message:"Database unavailable."},{status:503});
 const origin=request.headers.get("origin");if(origin&&origin!==new URL(request.url).origin)return Response.json({message:"Request rejected."},{status:403});
 let body:Record<string,unknown>;try{body=await request.json() as Record<string,unknown>;}catch{return Response.json({message:"Invalid request."},{status:400});}
 const code=safe(body.code,80).toUpperCase(),action=safe(body.action,20),reason=safe(body.reason,300);
 if(!code||!["verify","reject"].includes(action))return Response.json({message:"Enter a payment code and choose an action."},{status:400});
 const payment=await env.DB.prepare("SELECT p.id,p.booking_id,p.status,b.customer_name,b.email,b.preferred_date,b.preferred_time,COALESCE(NULLIF(b.service_name_snapshot,''),(SELECT name FROM services WHERE id=b.service_id)) AS service_name FROM payment_transactions p JOIN bookings b ON b.id=p.booking_id WHERE p.payment_code=? AND p.method='manual'").bind(code).first<{id:string;booking_id:string;status:string;customer_name:string;email:string|null;preferred_date:string;preferred_time:string;service_name:string}>();
 if(!payment)return Response.json({message:"Payment code not found."},{status:404});
 if(payment.status!=="submitted")return Response.json({message:"Only submitted receipts can be verified or rejected."},{status:409});
 if(action==="verify"){
  await env.DB.batch([
   env.DB.prepare("UPDATE payment_transactions SET status='verified',verified_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP,rejection_reason='' WHERE id=? AND status='submitted'").bind(payment.id),
   env.DB.prepare("UPDATE bookings SET payment_status='paid',status='confirmed',booking_expires_at=NULL WHERE id=?").bind(payment.booking_id),
   env.DB.prepare("INSERT INTO booking_events (id,booking_id,old_status,new_status,note,actor) VALUES (?,?,'pending','confirmed','Manual bank transfer verified by admin','admin')").bind(crypto.randomUUID(),payment.booking_id)
  ]);
  if(payment.email){try{const {sendCustomerBookingEmail}=await import("@/lib/customer-email");await sendCustomerBookingEmail(env.DB,{to:payment.email,kind:"confirmed",customerName:payment.customer_name,serviceName:payment.service_name||"your appointment",date:payment.preferred_date,time:payment.preferred_time});}catch(error){console.error("SLP payment confirmation email failed:",error instanceof Error?error.message:"Unknown error");}}
  return Response.json({message:"Payment verified. The booking is now confirmed."});
 }
 if(!reason)return Response.json({message:"Add a reason so the customer knows what needs correcting."},{status:400});
 await env.DB.batch([
  env.DB.prepare("UPDATE payment_transactions SET status='rejected',rejection_reason=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='submitted'").bind(reason,payment.id),
  env.DB.prepare("UPDATE bookings SET payment_status='awaiting_payment',booking_expires_at=datetime('now','+48 hours') WHERE id=?").bind(payment.booking_id),
  env.DB.prepare("INSERT INTO booking_events (id,booking_id,old_status,new_status,note,actor) VALUES (?,?,'pending','pending',?,'admin')").bind(crypto.randomUUID(),payment.booking_id,"Payment receipt rejected: "+reason)
 ]);
 return Response.json({message:"Receipt rejected. The customer can submit a corrected receipt."});
};
