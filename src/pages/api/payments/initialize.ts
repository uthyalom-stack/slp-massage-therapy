import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
export const prerender=false;
const secret=(key:string)=>((env as unknown as Record<string,string|undefined>)[key]||"");
export const POST:APIRoute=async({request})=>{
 if(!env.DB)return Response.json({message:"Payment service unavailable."},{status:503});
 let body:Record<string,unknown>;try{body=await request.json() as Record<string,unknown>;}catch{return Response.json({message:"Invalid payment request."},{status:400});}
 const bookingId=typeof body.booking_id==="string"?body.booking_id.slice(0,80):"",method=body.method;
 if(!bookingId||!["flutterwave","paystack"].includes(String(method)))return Response.json({message:"Choose a valid online payment method."},{status:400});
 const rows=await env.DB.prepare("SELECT key,value FROM site_settings WHERE key IN ('payment_flutterwave_enabled','payment_paystack_enabled')").all<{key:string;value:string}>();
 const settings=Object.fromEntries(rows.results.map(r=>[r.key,r.value]));
 const enabled=settings["payment_"+String(method)+"_enabled"]==="true";
 if(!enabled)return Response.json({message:"That payment method is currently unavailable."},{status:409});
 const booking=await env.DB.prepare("SELECT b.id,b.customer_name,b.phone,b.email,b.preferred_date,b.preferred_time,p.amount_ngn,p.payment_code,p.status FROM bookings b JOIN payment_transactions p ON p.booking_id=b.id WHERE b.id=? AND p.method=?").bind(bookingId,method).first<{id:string;customer_name:string;phone:string;email:string|null;preferred_date:string;preferred_time:string;amount_ngn:number;payment_code:string;status:string}>();
 if(!booking||!["awaiting_payment","failed"].includes(booking.status))return Response.json({message:"This booking is not awaiting online payment."},{status:409});
 if(!booking.email)return Response.json({message:"Enter an email address to use online payment."},{status:400});
 const amount=Number(booking.amount_ngn),origin=new URL(request.url).origin;
 try{
  if(method==="paystack"){
   const key=secret("PAYSTACK_SECRET_KEY");if(!key)return Response.json({message:"Paystack is not configured yet. Choose manual bank transfer or contact SLP."},{status:503});
   const ref="SLP_"+booking.payment_code+"_"+crypto.randomUUID().replace(/-/g,"").slice(0,10);
   const response=await fetch("https://api.paystack.co/transaction/initialize",{method:"POST",headers:{authorization:"Bearer "+key,"content-type":"application/json"},body:JSON.stringify({email:booking.email,amount:amount*100,reference:ref,callback_url:origin+"/payment/complete?code="+encodeURIComponent(booking.payment_code),metadata:{booking_id:booking.id,payment_code:booking.payment_code}}),signal:AbortSignal.timeout(12000)});
   const result=await response.json() as {status?:boolean;message?:string;data?:{authorization_url?:string;reference?:string}};
   if(!response.ok||!result.status||!result.data?.authorization_url)throw new Error(result.message||"Paystack could not start this payment.");
   await env.DB.prepare("UPDATE payment_transactions SET provider_reference=?,updated_at=CURRENT_TIMESTAMP WHERE booking_id=?").bind(result.data.reference||ref,booking.id).run();
   return Response.json({checkout_url:result.data.authorization_url});
  }
  const key=secret("FLUTTERWAVE_SECRET_KEY");if(!key)return Response.json({message:"Flutterwave is not configured yet. Choose manual bank transfer or contact SLP."},{status:503});
  const ref="SLP_"+booking.payment_code+"_"+crypto.randomUUID().replace(/-/g,"").slice(0,10);
  const response=await fetch("https://api.flutterwave.com/v3/payments",{method:"POST",headers:{authorization:"Bearer "+key,"content-type":"application/json"},body:JSON.stringify({tx_ref:ref,amount,currency:"NGN",redirect_url:origin+"/payment/complete?code="+encodeURIComponent(booking.payment_code),customer:{email:booking.email,name:booking.customer_name,phonenumber:booking.phone},customizations:{title:"SLP Massage Therapy",description:"Appointment payment"},meta:{booking_id:booking.id,payment_code:booking.payment_code}}),signal:AbortSignal.timeout(12000)});
  const result=await response.json() as {status?:string;message?:string;data?:{link?:string}};
  if(!response.ok||result.status!=="success"||!result.data?.link)throw new Error(result.message||"Flutterwave could not start this payment.");
  await env.DB.prepare("UPDATE payment_transactions SET provider_reference=?,updated_at=CURRENT_TIMESTAMP WHERE booking_id=?").bind(ref,booking.id).run();
  return Response.json({checkout_url:result.data.link});
 }catch(error){console.error("SLP payment initialization failed:",error instanceof Error?error.message:"Unknown error");return Response.json({message:"We couldn't start the payment. Please try again or choose manual bank transfer."},{status:502});}
};
