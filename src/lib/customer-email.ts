import {env} from "cloudflare:workers";
type EmailKind="received"|"confirmed"|"cancelled"|"rescheduled"|"reminder";
export async function sendCustomerBookingEmail(db:D1Database,input:{to:string;kind:EmailKind;customerName:string;serviceName:string;date:string;time:string}):Promise<boolean>{
 if(!env.RESEND_API_KEY||!input.to)return false;
 const rows=await db.prepare("SELECT key,value FROM site_settings WHERE key IN ('business_name','email_from_address','email_booking_received_subject','email_booking_received_body','email_booking_confirmed_subject','email_booking_confirmed_body','email_booking_cancelled_subject','email_booking_cancelled_body','email_reschedule_subject','email_reschedule_body','email_booking_reminder_subject','email_booking_reminder_body')").all<{key:string;value:string}>();
 const s=Object.fromEntries(rows.results.map(r=>[r.key,r.value]));
 if(!s.email_from_address||!/^\S+@\S+\.\S+$/.test(s.email_from_address))return false;
 const keys:Record<EmailKind,[string,string]>={received:["email_booking_received_subject","email_booking_received_body"],confirmed:["email_booking_confirmed_subject","email_booking_confirmed_body"],cancelled:["email_booking_cancelled_subject","email_booking_cancelled_body"],rescheduled:["email_reschedule_subject","email_reschedule_body"],reminder:["email_booking_reminder_subject","email_booking_reminder_body"]};
 const [subjectKey,bodyKey]=keys[input.kind];
 const values:Record<string,string>={customer_name:input.customerName,service_name:input.serviceName,date:input.date,time:input.time,business_name:s.business_name||"SLP"};
 const render=(v:string)=>v.replace(/{{\s*([a-z_]+)\s*}}/g,(_,key:string)=>values[key]||"");
 const subject=render(s[subjectKey]||"Appointment update from SLP"),body=render(s[bodyKey]||"Your appointment details have been updated.");
 const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{"authorization":"Bearer "+env.RESEND_API_KEY,"content-type":"application/json"},body:JSON.stringify({from:s.email_from_address,to:[input.to],subject,text:body}),signal:AbortSignal.timeout(8000)});
 if(!response.ok){console.error("SLP customer email delivery failed:",response.status);return false;}
 return true;
}
