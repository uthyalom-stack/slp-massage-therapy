import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { notifyTelegramBooking } from "@/lib/telegram";
import { sendCustomerBookingEmail } from "@/lib/customer-email";

export const prerender = false;
const allowedLocations = new Set(["home", "client_location", "discuss"]);
const clean = (value: unknown, max: number): string => typeof value === "string" ? value.trim().slice(0, max) : "";
const json = (message: string, status: number) => Response.json({ message }, { status });
const validTime = (value: string) => {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return false;
  return true;
};
const phoneKey = (value: string) => value.replace(/\D/g, "").replace(/^0/, "234");

export const POST: APIRoute = async ({ request, clientAddress }) => {
  if (!(request.headers.get("content-type") ?? "").includes("application/json")) return json("Please submit the booking form again.", 415);
  let body: Record<string, unknown>;
  try { body = await request.json() as Record<string, unknown>; } catch { return json("The request could not be read. Please try again.", 400); }

  const name = clean(body.name, 90), phone = clean(body.phone, 30), email = clean(body.email, 120);
  const service = clean(body.service, 80), option = clean(body.treatment_option, 100);
  const date = clean(body.date, 10), time = clean(body.time, 5), location = clean(body.location, 30);
  const notes = clean(body.notes, 800), address = clean(body.address, 300), honeypot = clean(body.website, 120);
  const paymentMethod = clean(body.payment_method, 20) || "manual";
  const addonIds = Array.isArray(body.addons) ? [...new Set(body.addons.filter((v): v is string => typeof v === "string").map(v => v.slice(0, 100)))].slice(0, 20) : [];
  if (honeypot) return Response.json({ message: "Your appointment request has been received. SLP will contact you to confirm your preferred time." }, { status: 201 });
  if (!name || !phone || phone.replace(/\D/g, "").length < 7 || !service || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !validTime(time) || !allowedLocations.has(location)) return json("Please complete the required fields and choose a valid appointment date and time.", 400);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json("Please enter a valid email address.", 400);
  const requestedDate = new Date(date + "T00:00:00.000Z");
  if (Number.isNaN(requestedDate.getTime()) || requestedDate.toISOString().slice(0, 10) !== date) return json("Please choose a valid appointment date.", 400);
  if (!env.DB) return json("Online booking is being prepared. Please contact SLP directly on WhatsApp for now.", 503);

  try {
    const settingsRows = await env.DB.prepare("SELECT key,value FROM site_settings WHERE key IN ('booking_schedule_enabled','business_timezone','business_hours_json','booking_min_notice_hours','booking_max_days_ahead','booking_buffer_minutes','booking_require_address_for_home_service','booking_request_limit_per_hour','payment_manual_enabled','payment_flutterwave_enabled','payment_paystack_enabled','payment_manual_account_name','payment_manual_bank_name','payment_manual_account_number','payment_hold_hours')").all<{key:string;value:string}>();
    const settings = Object.fromEntries(settingsRows.results.map(r => [r.key, r.value]));
    const timezone = settings.business_timezone || "Africa/Lagos";
    if (!["manual","flutterwave","paystack"].includes(paymentMethod)) return json("Choose an available payment method.",400);
    if (paymentMethod === "manual" && (settings.payment_manual_enabled !== "true" || !settings.payment_manual_account_name || !settings.payment_manual_bank_name || !/^\d{10}$/.test(settings.payment_manual_account_number || ""))) return json("Manual bank transfer is not fully configured yet. Please contact SLP.",503);
    if (paymentMethod === "flutterwave" && (settings.payment_flutterwave_enabled !== "true" || !(env as unknown as Record<string,string|undefined>).FLUTTERWAVE_SECRET_KEY)) return json("Flutterwave is not currently available.",503);
    if (paymentMethod === "paystack" && (settings.payment_paystack_enabled !== "true" || !(env as unknown as Record<string,string|undefined>).PAYSTACK_SECRET_KEY)) return json("Paystack is not currently available.",503);
    if (paymentMethod !== "manual" && !email) return json("Enter your email address to use online payment.",400);
    const dateParts = new Intl.DateTimeFormat("en-CA", {timeZone:timezone,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
    const today = dateParts.find(p=>p.type==="year")!.value+"-"+dateParts.find(p=>p.type==="month")!.value+"-"+dateParts.find(p=>p.type==="day")!.value;
    if (date < today) return json("Please choose today or a future date.", 400);
    if (location === "client_location" && settings.booking_require_address_for_home_service !== "false" && !address) return json("Please provide the area or address for a home-service appointment.", 400);
    const minNotice = Math.max(0, Number(settings.booking_min_notice_hours || 0));
    const maxDays = Math.max(1, Math.min(365, Number(settings.booking_max_days_ahead || 90)));
    const dayDiff = Math.floor((requestedDate.getTime() - new Date(today + "T00:00:00Z").getTime()) / 86400000);
    if (dayDiff > maxDays) return json("Please choose a date within the booking window.", 400);
    const requestedUtc = localTimeAsUtc(date,time,timezone);
    if (requestedUtc === null) return json("That local time does not exist because of a clock change. Please choose another time.", 400);
    if (requestedUtc - Date.now() < minNotice * 3600000) return json("This appointment does not meet the minimum booking notice. Please choose a later time.", 400);
    const ip=(clientAddress||request.headers.get("cf-connecting-ip")||"unknown").slice(0,80),bucket="booking:"+ip,now=Math.floor(Date.now()/1000);
    const requestLimit=Math.max(1,Math.min(100,Number(settings.booking_request_limit_per_hour||5)));
    await env.DB.prepare("INSERT INTO rate_limits (bucket,count,window_started_at) VALUES (?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=CASE WHEN window_started_at<? THEN 1 ELSE count+1 END,window_started_at=CASE WHEN window_started_at<? THEN excluded.window_started_at ELSE window_started_at END").bind(bucket,now,now-3600,now-3600).run();
    const rate=await env.DB.prepare("SELECT count FROM rate_limits WHERE bucket=?").bind(bucket).first<{count:number}>();
    if(Number(rate?.count||0)>requestLimit)return json("Too many booking requests from this connection. Please try again later or contact SLP directly.",429);

    const treatment = await env.DB.prepare("SELECT s.id,s.name,s.price_ngn,s.duration_minutes,s.options_json FROM services s JOIN service_categories c ON c.id=s.category_id AND c.active=1 WHERE s.id=? AND s.active=1").bind(service).first<{id:string;name:string;price_ngn:number;duration_minutes:number;options_json:string}>();
    if (!treatment) return json("That service is no longer available. Please refresh the menu.", 400);
    let options: string[] = [];
    try { const parsed=JSON.parse(treatment.options_json||"[]"); if(Array.isArray(parsed)) options=parsed.filter((v):v is string=>typeof v==="string"); } catch {}
    if (options.length && !options.includes(option)) return json("Please choose one of the available service styles.", 400);
    if (!options.length && option) return json("Please refresh the menu and choose the service again.", 400);
    let addonTotal=0, addonNames:string[]=[];
    if(addonIds.length){const q=await env.DB.prepare("SELECT id,name,price_ngn FROM add_ons WHERE active=1 AND id IN ("+addonIds.map(()=>"?").join(",")+")").bind(...addonIds).all<{id:string;name:string;price_ngn:number}>();if(q.results.length!==addonIds.length)return json("One of those add-ons is no longer available. Please refresh and try again.",400);addonTotal=q.results.reduce((s,a)=>s+Number(a.price_ngn),0);addonNames=q.results.map(a=>a.name);}
    const duration=Math.max(1,Number(treatment.duration_minutes))+Math.max(0,Number(settings.booking_buffer_minutes||0));
    if(settings.booking_schedule_enabled==="true"){
      const [hour,minute]=time.split(":").map(Number);
      let hours:Record<string,{open?:string;close?:string;closed?:boolean}>={};
      try{hours=JSON.parse(settings.business_hours_json||"{}");}catch{return json("Business hours need to be corrected in Website settings.",503);}
      const weekday=new Intl.DateTimeFormat("en-US",{timeZone:timezone,weekday:"short"}).format(new Date(date+"T12:00:00Z")).toLowerCase().slice(0,3);
      const rule=hours[weekday];
      if(!rule||rule.closed||!rule.open||!rule.close)return json("SLP is not accepting appointments on that day. Please choose another date.",409);
      const start=hour*60+minute, close=Number(rule.close.slice(0,2))*60+Number(rule.close.slice(3,5));
      const open=Number(rule.open.slice(0,2))*60+Number(rule.open.slice(3,5));
      if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(rule.open)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(rule.close)||start<open||start+duration>close)return json("That time is outside SLP's configured appointment hours.",409);
      const blocked=await env.DB.prepare("SELECT id FROM blocked_dates WHERE block_date=? AND (all_day=1 OR (start_time < ? AND end_time > ?)) LIMIT 1").bind(date, timePlus(time,duration), time).first();
      if(blocked)return json("That time is unavailable. Please choose another appointment time.",409);
      const conflicts=await env.DB.prepare("SELECT preferred_time,COALESCE(NULLIF(service_duration_snapshot,0),30) AS duration FROM bookings WHERE preferred_date=? AND status IN ('pending','confirmed')").bind(date).all<{preferred_time:string;duration:number}>();
      const requestedEnd=start+duration;
      const conflict=conflicts.results.some(b=>{const [h,m]=b.preferred_time.split(":").map(Number);const otherStart=h*60+m,otherEnd=otherStart+Number(b.duration)+Math.max(0,Number(settings.booking_buffer_minutes||0));return start<otherEnd&&requestedEnd>otherStart;});
      if(conflict)return json("That appointment time has just become unavailable. Please choose another time.",409);
    } else {
      const [hour,minute]=time.split(":").map(Number),start=hour*60+minute,requestedEnd=start+duration;
      const blocked=await env.DB.prepare("SELECT id FROM blocked_dates WHERE block_date=? AND (all_day=1 OR (start_time < ? AND end_time > ?)) LIMIT 1").bind(date,timePlus(time,duration),time).first();
      if(blocked)return json("That appointment time is unavailable. Please choose another time.",409);
      const conflicts=await env.DB.prepare("SELECT preferred_time,COALESCE(NULLIF(service_duration_snapshot,0),30) AS duration FROM bookings WHERE preferred_date=? AND status IN ('pending','confirmed')").bind(date).all<{preferred_time:string;duration:number}>();
      const conflict=conflicts.results.some(b=>{const [h,m]=b.preferred_time.split(":").map(Number),otherStart=h*60+m,otherEnd=otherStart+Number(b.duration)+Math.max(0,Number(settings.booking_buffer_minutes||0));return start<otherEnd&&requestedEnd>otherStart;});
      if(conflict)return json("That appointment time has just become unavailable. Please choose another time.",409);
    }
    const bookingId=crypto.randomUUID();
    const [startHour,startMinute]=time.split(":").map(Number),startMinutes=startHour*60+startMinute,bufferMinutes=Math.max(0,Number(settings.booking_buffer_minutes||0));
    const bookingWrite=env.DB.prepare("INSERT INTO bookings (id,customer_name,phone,phone_normalized,email,service_id,preferred_date,preferred_time,location_type,address,notes,treatment_option,addon_ids_json,addon_total_ngn,service_name_snapshot,service_price_snapshot,service_duration_snapshot,addon_names_snapshot) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM bookings b WHERE b.preferred_date=? AND b.status IN ('pending','confirmed') AND (? < (CAST(substr(b.preferred_time,1,2) AS INTEGER)*60+CAST(substr(b.preferred_time,4,2) AS INTEGER)+COALESCE(NULLIF(b.service_duration_snapshot,0),30)+?) AND (?+?) > (CAST(substr(b.preferred_time,1,2) AS INTEGER)*60+CAST(substr(b.preferred_time,4,2) AS INTEGER))))").bind(bookingId,name,phone,phoneKey(phone),email||null,service,date,time,location,address||null,notes||null,option,JSON.stringify(addonIds),addonTotal,treatment.name,Number(treatment.price_ngn),Number(treatment.duration_minutes),addonNames.join(", "),date,startMinutes,bufferMinutes,startMinutes,duration);
    const paymentCode = "SLP-" + Array.from(crypto.getRandomValues(new Uint8Array(8))).map(v=>v.toString(16).padStart(2,"0")).join("").toUpperCase();
    const paymentId = crypto.randomUUID();
    const totalAmount = Number(treatment.price_ngn) + addonTotal;
    const holdHours = Math.max(24,Math.min(48,Number(settings.payment_hold_hours||48)));
    const expiresAt = new Date(Date.now()+holdHours*3600000).toISOString().slice(0,19).replace("T"," ");
    const bookingResults=await env.DB.batch([
      bookingWrite,
      env.DB.prepare("UPDATE bookings SET payment_method=?,payment_status='awaiting_payment',payment_code=?,booking_expires_at=? WHERE id=?").bind(paymentMethod,paymentCode,expiresAt,bookingId),
      env.DB.prepare("INSERT INTO payment_transactions (id,booking_id,payment_code,method,amount_ngn,status) SELECT ?,?,?,?,?, 'awaiting_payment' WHERE EXISTS (SELECT 1 FROM bookings WHERE id=?)").bind(paymentId,bookingId,paymentCode,paymentMethod,totalAmount,bookingId)
    ]) as unknown as Array<{meta?:{changes?:number}}>;
    if(Number(bookingResults[0]?.meta?.changes||0)===0)return json("That appointment time has just become unavailable. Please choose another time.",409);
    const customerId=crypto.randomUUID();
    await env.DB.prepare("INSERT INTO customers (id,phone_normalized,customer_name,phone,email,updated_at) VALUES (?,?,?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(phone_normalized) DO UPDATE SET customer_name=excluded.customer_name,phone=excluded.phone,email=COALESCE(excluded.email,customers.email),updated_at=CURRENT_TIMESTAMP").bind(customerId,phoneKey(phone),name,phone,email||null).run();
    await env.DB.prepare("INSERT INTO booking_events (id,booking_id,new_status,note,actor) VALUES (?,?,'pending','Booking request submitted','customer')").bind(crypto.randomUUID(),bookingId).run();
    await notifyTelegramBooking(env.DB,env.SESSION_SECRET||"",{customerName:name,phone,email,serviceName:treatment.name,option,addons:addonNames,servicePrice:Number(treatment.price_ngn),addonTotal,date,time,location:location==="home"?"At SLP's location":location==="client_location"?"At customer's location":"To be discussed",address,notes});
    if(email){try{await sendCustomerBookingEmail(env.DB,{to:email,kind:"received",customerName:name,serviceName:treatment.name,date,time});}catch(error){console.error("SLP customer acknowledgement failed:",error instanceof Error?error.message:"Unknown error");}}
    return Response.json({message:"Your booking details are saved. Complete full payment to secure your appointment.",booking_id:bookingId,payment_code:paymentCode,payment_method:paymentMethod,payment_url:"/payment?code="+encodeURIComponent(paymentCode)},{status:201});
  }catch(error){console.error("SLP booking submission failed:",error instanceof Error?error.message:"Unknown error");return json("We couldn't save your request just now. Please contact SLP on WhatsApp instead.",500);}
};
function localTimeAsUtc(date:string,time:string,timezone:string):number|null{const [y,m,d]=date.split("-").map(Number),[h,min]=time.split(":").map(Number),candidate=Date.UTC(y,m-1,d,h,min);const parts=new Intl.DateTimeFormat("en-CA",{timeZone:timezone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(candidate));const get=(k:string)=>Number(parts.find(p=>p.type===k)?.value);const local=Date.UTC(get("year"),get("month")-1,get("day"),get("hour"),get("minute"));const utc=candidate-(local-candidate);const verify=new Intl.DateTimeFormat("en-CA",{timeZone:timezone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(utc));const v=(k:string)=>verify.find(p=>p.type===k)?.value;return v("year")===String(y)&&v("month")===String(m).padStart(2,"0")&&v("day")===String(d).padStart(2,"0")&&v("hour")===String(h).padStart(2,"0")&&v("minute")===String(min).padStart(2,"0")?utc:null;}
function timePlus(time:string,minutes:number){const [h,m]=time.split(":").map(Number);const n=h*60+m+minutes;return String(Math.floor(n/60)%24).padStart(2,"0")+":"+String(n%60).padStart(2,"0");}
