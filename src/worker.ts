import { handle } from "@astrojs/cloudflare/handler";
import { sendCustomerBookingEmail } from "./lib/customer-email";

type ScheduledEnv = Env;
type WorkerContext = { waitUntil(promise: Promise<unknown>): void; passThroughOnException(): void };

function localTimeAsUtc(date:string,time:string,timezone:string):number|null {
  const [year,month,day]=date.split("-").map(Number),[hour,minute]=time.split(":").map(Number);
  const candidate=Date.UTC(year,month-1,day,hour,minute);
  const format=(instant:number)=>new Intl.DateTimeFormat("en-CA",{timeZone:timezone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(instant));
  const parts=format(candidate),get=(key:string)=>Number(parts.find(part=>part.type===key)?.value);
  const local=Date.UTC(get("year"),get("month")-1,get("day"),get("hour"),get("minute")),utc=candidate-(local-candidate);
  const verify=format(utc),value=(key:string)=>verify.find(part=>part.type===key)?.value;
  return value("year")===String(year)&&value("month")===String(month).padStart(2,"0")&&value("day")===String(day).padStart(2,"0")&&value("hour")===String(hour).padStart(2,"0")&&value("minute")===String(minute).padStart(2,"0")?utc:null;
}

export default {
  fetch(request:Request,workerEnv:ScheduledEnv,ctx:WorkerContext) {
    return handle(request,workerEnv,ctx as never);
  },
  async scheduled(_controller:{scheduledTime:number;cron:string},workerEnv:ScheduledEnv) {
    if(!workerEnv.DB)return;
    const expired=await workerEnv.DB.prepare("SELECT id FROM bookings WHERE payment_status='awaiting_payment' AND booking_expires_at IS NOT NULL AND booking_expires_at<=CURRENT_TIMESTAMP AND status='pending' LIMIT 200").all<{id:string}>();
    if(expired.results.length){
      const writes: D1PreparedStatement[]=[];
      for(const booking of expired.results){
        writes.push(workerEnv.DB.prepare("UPDATE bookings SET payment_status='expired',status='cancelled' WHERE id=? AND payment_status='awaiting_payment'").bind(booking.id));
        writes.push(workerEnv.DB.prepare("UPDATE payment_transactions SET status='expired',updated_at=CURRENT_TIMESTAMP WHERE booking_id=? AND status='awaiting_payment'").bind(booking.id));
        writes.push(workerEnv.DB.prepare("INSERT INTO booking_events (id,booking_id,old_status,new_status,note,actor) VALUES (?,?,'pending','cancelled','Unpaid reservation expired after the payment window','system')").bind(crypto.randomUUID(),booking.id));
      }
      await workerEnv.DB.batch(writes);
    }
    if(!workerEnv.RESEND_API_KEY)return;
    const settingsRows=await workerEnv.DB.prepare("SELECT key,value FROM site_settings WHERE key IN ('reminder_hours_before','business_timezone','email_from_address')").all<{key:string;value:string}>();
    const settings=Object.fromEntries(settingsRows.results.map(row=>[row.key,row.value]));
    const leadHours=Math.max(0,Math.min(168,Number(settings.reminder_hours_before||24)));
    if(leadHours===0||!settings.email_from_address)return;
    const timezone=settings.business_timezone||"Africa/Lagos",now=Date.now(),windowMs=5*60*1000;
    const rows=await workerEnv.DB.prepare("SELECT b.id,b.customer_name,b.email,b.preferred_date,b.preferred_time,COALESCE(NULLIF(b.service_name_snapshot,''),s.name) AS service_name FROM bookings b LEFT JOIN services s ON s.id=b.service_id WHERE b.status='confirmed' AND b.email IS NOT NULL AND b.reminder_sent_at IS NULL ORDER BY b.preferred_date,b.preferred_time LIMIT 500").all<{id:string;customer_name:string;email:string;preferred_date:string;preferred_time:string;service_name:string}>();
    for(const booking of rows.results){
      const appointment=localTimeAsUtc(booking.preferred_date,booking.preferred_time,timezone);
      if(appointment===null)continue;
      const remaining=appointment-now;
      if(remaining<=leadHours*3600000&&remaining>(leadHours*3600000-windowMs)){
        try{
          const sent=await sendCustomerBookingEmail(workerEnv.DB,{to:booking.email,kind:"reminder",customerName:booking.customer_name,serviceName:booking.service_name||"your appointment",date:booking.preferred_date,time:booking.preferred_time});
          if(sent)await workerEnv.DB.prepare("UPDATE bookings SET reminder_sent_at=CURRENT_TIMESTAMP WHERE id=? AND reminder_sent_at IS NULL").bind(booking.id).run();
        }catch(error){console.error("SLP appointment reminder failed:",error instanceof Error?error.message:"Unknown error");}
      }
    }
  }
};
