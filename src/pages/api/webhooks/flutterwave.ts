import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
export const prerender=false;
export const POST:APIRoute=async({request})=>{
 const secret=((env as unknown as Record<string,string|undefined>).FLUTTERWAVE_SECRET_KEY)||"",hash=((env as unknown as Record<string,string|undefined>).FLUTTERWAVE_WEBHOOK_HASH)||"";
 if(!env.DB||!secret||!hash)return new Response("Unavailable",{status:503});
 const supplied=request.headers.get("verif-hash")||"";if(!supplied||supplied!==hash)return new Response("Invalid signature",{status:401});
 let event:any;try{event=await request.json();}catch{return new Response("Invalid payload",{status:400});}
 const data=event.data||{},txId=String(data.id||""),ref=String(data.tx_ref||"");
 if(!txId||!ref||data.status!=="successful")return new Response("OK");
 const payment=await env.DB.prepare("SELECT p.id,p.booking_id,p.amount_ngn,p.status,p.provider_reference FROM payment_transactions p WHERE p.provider_reference=? AND p.method='flutterwave'").bind(ref).first<{id:string;booking_id:string;amount_ngn:number;status:string;provider_reference:string}>();
 if(!payment||payment.status==="paid")return new Response("OK");
 const verify=await fetch("https://api.flutterwave.com/v3/transactions/"+encodeURIComponent(txId)+"/verify",{headers:{authorization:"Bearer "+secret},signal:AbortSignal.timeout(10000)});
 const result=await verify.json() as {status?:string;data?:{status?:string;tx_ref?:string;amount?:number;currency?:string}};
 if(!verify.ok||result.status!=="success"||result.data?.status!=="successful"||result.data.tx_ref!==ref||result.data.currency!=="NGN"||Number(result.data.amount)!==Number(payment.amount_ngn))return new Response("Payment verification failed",{status:400});
 await env.DB.batch([
  env.DB.prepare("UPDATE payment_transactions SET status='paid',verified_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(payment.id),
  env.DB.prepare("UPDATE bookings SET payment_status='paid',status='confirmed',booking_expires_at=NULL WHERE id=?").bind(payment.booking_id),
  env.DB.prepare("INSERT INTO booking_events (id,booking_id,old_status,new_status,note,actor) VALUES (?,?,'pending','confirmed','Flutterwave payment verified by webhook','system')").bind(crypto.randomUUID(),payment.booking_id)
 ]);
 const booking=await env.DB.prepare("SELECT customer_name,email,preferred_date,preferred_time,COALESCE(NULLIF(service_name_snapshot,''),(SELECT name FROM services WHERE id=service_id)) AS service_name FROM bookings WHERE id=?").bind(payment.booking_id).first<{customer_name:string;email:string|null;preferred_date:string;preferred_time:string;service_name:string}>();
 if(booking?.email){try{const {sendCustomerBookingEmail}=await import("@/lib/customer-email");await sendCustomerBookingEmail(env.DB,{to:booking.email,kind:"confirmed",customerName:booking.customer_name,serviceName:booking.service_name||"your appointment",date:booking.preferred_date,time:booking.preferred_time});}catch(error){console.error("Flutterwave confirmation email failed:",error instanceof Error?error.message:"Unknown error");}}
 return new Response("OK");
};
