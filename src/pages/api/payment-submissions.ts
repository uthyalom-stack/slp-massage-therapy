import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { notifyTelegramPaymentSubmission } from "@/lib/telegram";

export const prerender = false;
const clean=(v:unknown,n=160)=>typeof v==="string"?v.trim().slice(0,n):"";
export const POST:APIRoute=async({request,clientAddress})=>{
  if(!env.DB||!env.MEDIA)return Response.json({message:"Payment receipt uploads are temporarily unavailable. Please contact SLP directly."},{status:503});
  const ip=(clientAddress||request.headers.get("cf-connecting-ip")||"unknown").slice(0,80),now=Math.floor(Date.now()/1000),bucket="payment-upload:"+ip;
  try{
    await env.DB.prepare("INSERT INTO rate_limits (bucket,count,window_started_at) VALUES (?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=CASE WHEN window_started_at<? THEN 1 ELSE count+1 END,window_started_at=CASE WHEN window_started_at<? THEN excluded.window_started_at ELSE window_started_at END").bind(bucket,now,now-3600,now-3600).run();
    const rate=await env.DB.prepare("SELECT count FROM rate_limits WHERE bucket=?").bind(bucket).first<{count:number}>();
    if(Number(rate?.count||0)>8)return Response.json({message:"Too many receipt attempts. Please try again later."},{status:429});
  }catch{return Response.json({message:"Payment submission is temporarily unavailable."},{status:503});}
  let form:FormData;try{form=await request.formData();}catch{return Response.json({message:"Please select your receipt and try again."},{status:400});}
  const code=clean(form.get("code"),80).toUpperCase(),transferReference=clean(form.get("transfer_reference"),100);
  const file=form.get("receipt");
  if(!code||!(file instanceof File)||file.size<1||file.size>5*1024*1024)return Response.json({message:"Upload a payment receipt no larger than 5 MB."},{status:400});
  const types:Record<string,string>={"image/jpeg":"jpg","image/png":"png","image/webp":"webp","application/pdf":"pdf"};
  const ext=types[file.type];if(!ext)return Response.json({message:"Use a JPG, PNG, WEBP or PDF receipt."},{status:400});
  const payment=await env.DB.prepare("SELECT p.id,p.booking_id,p.status,b.customer_name,b.preferred_date,b.preferred_time,b.payment_status,b.booking_expires_at FROM payment_transactions p JOIN bookings b ON b.id=p.booking_id WHERE p.payment_code=? AND p.method='manual'").bind(code).first<{id:string;booking_id:string;status:string;customer_name:string;preferred_date:string;preferred_time:string;payment_status:string;booking_expires_at:string|null}>();
  if(!payment)return Response.json({message:"We couldn't find that payment code. Check it and try again."},{status:404});
  if(!["awaiting_payment","rejected"].includes(payment.status))return Response.json({message:"This payment can no longer be submitted."},{status:409});
  if(payment.booking_expires_at&&Date.parse(payment.booking_expires_at)<Date.now()&&payment.status!=="submitted")return Response.json({message:"This payment window has expired. Please contact SLP before transferring."},{status:410});
  const bytes=new Uint8Array(await file.arrayBuffer());
  const validMagic=file.type==="image/jpeg"?bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff:file.type==="image/png"?bytes.slice(0,8).join(",")==="137,80,78,71,13,10,26,10":file.type==="image/webp"?String.fromCharCode(...bytes.slice(0,4))==="RIFF"&&String.fromCharCode(...bytes.slice(8,12))==="WEBP":file.type==="application/pdf"?String.fromCharCode(...bytes.slice(0,5))==="%PDF-":false;
  if(!validMagic)return Response.json({message:"The uploaded file does not match its file type."},{status:400});
  const key="payment-receipts/"+payment.booking_id+"/"+crypto.randomUUID()+"."+ext;
  await env.MEDIA.put(key,bytes,{httpMetadata:{contentType:file.type,cacheControl:"private, no-store"}});
  try{
    await env.DB.batch([
      env.DB.prepare("UPDATE payment_transactions SET status='submitted',receipt_key=?,transfer_reference=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(key,transferReference,payment.id),
      env.DB.prepare("UPDATE bookings SET payment_status='pending_verification' WHERE id=?").bind(payment.booking_id),
      env.DB.prepare("INSERT INTO booking_events (id,booking_id,old_status,new_status,note,actor) VALUES (?,?,'pending','pending','Manual payment receipt submitted for verification','customer')").bind(crypto.randomUUID(),payment.booking_id)
    ]);
  }catch(error){await env.MEDIA.delete(key);throw error;}
  await notifyTelegramPaymentSubmission(env.DB,(env as unknown as Record<string,string|undefined>).SESSION_SECRET||"",{code,customerName:payment.customer_name,date:payment.preferred_date,time:payment.preferred_time,transferReference});
  return Response.json({message:"Your receipt has been submitted. SLP will verify the transfer and confirm your appointment.",status:"pending_verification"});
};
