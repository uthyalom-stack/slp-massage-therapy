import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
export const prerender=false;
const hex=(bytes:ArrayBuffer)=>Array.from(new Uint8Array(bytes)).map(v=>v.toString(16).padStart(2,"0")).join("");
export const POST:APIRoute=async({request})=>{
 const key=((env as unknown as Record<string,string|undefined>).PAYSTACK_SECRET_KEY)||"";
 if(!env.DB||!key)return new Response("Unavailable",{status:503});
 const raw=await request.text(),signature=request.headers.get("x-paystack-signature")||"";
 const cryptoKey=await crypto.subtle.importKey("raw",new TextEncoder().encode(key),{name:"HMAC",hash:"SHA-512"},false,["sign"]);
 const expected=hex(await crypto.subtle.sign("HMAC",cryptoKey,new TextEncoder().encode(raw)));
 if(!signature||signature.length!==expected.length||![...signature].every((c,i)=>c===expected[i]))return new Response("Invalid signature",{status:401});
 let event:any;try{event=JSON.parse(raw);}catch{return new Response("Invalid payload",{status:400});}
 if(event.event!=="charge.success")return new Response("OK");
 const data=event.data||{},reference=String(data.reference||"");
 const payment=await env.DB.prepare("SELECT p.id,p.booking_id,p.amount_ngn,p.status FROM payment_transactions p WHERE p.provider_reference=? AND p.method='paystack'").bind(reference).first<{id:string;booking_id:string;amount_ngn:number;status:string}>();
 if(!payment||payment.status==="paid")return new Response("OK");
 const verify=await fetch("https://api.paystack.co/transaction/verify/"+encodeURIComponent(reference),{headers:{authorization:"Bearer "+key},signal:AbortSignal.timeout(10000)});
 const result=await verify.json() as {status?:boolean;data?:{status?:string;amount?:number;currency?:string;reference?:string}};
 if(!verify.ok||!result.status||result.data?.status!=="success"||result.data.currency!=="NGN"||Number(result.data.amount)!==Number(payment.amount_ngn)*100||result.data.reference!==reference)return new Response("Payment verification failed",{status:400});
 await env.DB.batch([
  env.DB.prepare("UPDATE payment_transactions SET status='paid',verified_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(payment.id),
  env.DB.prepare("UPDATE bookings SET payment_status='paid',status='confirmed',booking_expires_at=NULL WHERE id=?").bind(payment.booking_id),
  env.DB.prepare("INSERT INTO booking_events (id,booking_id,old_status,new_status,note,actor) VALUES (?,?,'pending','confirmed','Paystack payment verified by webhook','system')").bind(crypto.randomUUID(),payment.booking_id)
 ]);
 const booking=await env.DB.prepare("SELECT customer_name,email,preferred_date,preferred_time,COALESCE(NULLIF(service_name_snapshot,''),(SELECT name FROM services WHERE id=service_id)) AS service_name FROM bookings WHERE id=?").bind(payment.booking_id).first<{customer_name:string;email:string|null;preferred_date:string;preferred_time:string;service_name:string}>();
 if(booking?.email){try{const {sendCustomerBookingEmail}=await import("@/lib/customer-email");await sendCustomerBookingEmail(env.DB,{to:booking.email,kind:"confirmed",customerName:booking.customer_name,serviceName:booking.service_name||"your appointment",date:booking.preferred_date,time:booking.preferred_time});}catch(error){console.error("Paystack confirmation email failed:",error instanceof Error?error.message:"Unknown error");}}
 return new Response("OK");
};
