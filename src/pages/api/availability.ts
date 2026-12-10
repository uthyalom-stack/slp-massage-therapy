import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
export const prerender=false;
const validDate=(v:string)=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v+"T00:00:00Z"));
const add=(time:string,mins:number)=>{const [h,m]=time.split(":").map(Number),n=h*60+m+mins;return String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0");};
export const GET:APIRoute=async({url})=>{
 if(!env.DB)return Response.json({enabled:false,slots:[]},{status:503});
 const date=url.searchParams.get("date")||"",service=url.searchParams.get("service")||"";
 if(!validDate(date)||!service)return Response.json({message:"Choose a service and date first."},{status:400});
 const rows=await env.DB.prepare("SELECT key,value FROM site_settings WHERE key IN ('booking_schedule_enabled','business_timezone','business_hours_json','booking_buffer_minutes','booking_min_notice_hours','booking_max_days_ahead','booking_slot_interval_minutes')").all<{key:string;value:string}>();
 const s=Object.fromEntries(rows.results.map(r=>[r.key,r.value]));
 if(s.booking_schedule_enabled!=="true")return Response.json({enabled:false,slots:[]},{headers:{"cache-control":"no-store"}});
 const treatment=await env.DB.prepare("SELECT duration_minutes FROM services WHERE id=? AND active=1").bind(service).first<{duration_minutes:number}>();
 if(!treatment)return Response.json({message:"Service not found."},{status:404});
 let hours:Record<string,{open?:string;close?:string;closed?:boolean}>={};
 try{hours=JSON.parse(s.business_hours_json||"{}");}catch{return Response.json({message:"Business hours are not configured correctly."},{status:503});}
 const timezone=s.business_timezone||"Africa/Lagos";
 const weekday=new Intl.DateTimeFormat("en-US",{timeZone:timezone,weekday:"short"}).format(new Date(date+"T12:00:00Z")).toLowerCase().slice(0,3);
 const rule=hours[weekday];if(!rule||rule.closed||!rule.open||!rule.close)return Response.json({enabled:true,slots:[]});
 const [oh,om]=rule.open.split(":").map(Number),[ch,cm]=rule.close.split(":").map(Number);
 const duration=Math.max(1,Number(treatment.duration_minutes))+Math.max(0,Number(s.booking_buffer_minutes||0)),open=oh*60+om,close=ch*60+cm;
 const interval=Math.max(5,Math.min(180,Number(s.booking_slot_interval_minutes||30))), slots:string[]=[];
 const todayParts=new Intl.DateTimeFormat("en-CA",{timeZone:timezone,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
 const today=todayParts.find(p=>p.type==="year")!.value+"-"+todayParts.find(p=>p.type==="month")!.value+"-"+todayParts.find(p=>p.type==="day")!.value;
 const minNotice=Math.max(0,Number(s.booking_min_notice_hours||0));
 const maxDays=Math.max(1,Math.min(365,Number(s.booking_max_days_ahead||90)));
 const todayUtc=Date.UTC(Number(todayParts.find(p=>p.type==="year")!.value),Number(todayParts.find(p=>p.type==="month")!.value)-1,Number(todayParts.find(p=>p.type==="day")!.value));
 if(Math.floor((Date.parse(date+"T00:00:00Z")-todayUtc)/86400000)>maxDays)return Response.json({enabled:true,slots:[]});
 const busy=await env.DB.prepare("SELECT preferred_time,COALESCE(NULLIF(service_duration_snapshot,0),30) AS duration FROM bookings WHERE preferred_date=? AND status IN ('pending','confirmed')").bind(date).all<{preferred_time:string;duration:number}>();
 const blocks=await env.DB.prepare("SELECT all_day,start_time,end_time FROM blocked_dates WHERE block_date=?").bind(date).all<{all_day:number;start_time:string|null;end_time:string|null}>();
 for(let start=open;start+duration<=close;start+=interval){
  const slot=String(Math.floor(start/60)).padStart(2,"0")+":"+String(start%60).padStart(2,"0"),end=add(slot,duration);
  if(date===today){const localNow=new Intl.DateTimeFormat("en-GB",{timeZone:timezone,hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date());const [nh,nm]=localNow.split(":").map(Number);if(start-(nh*60+nm)<minNotice*60)continue;}
  const overlap=busy.results.some(b=>{const [h,m]=b.preferred_time.split(":").map(Number),bs=h*60+m,be=bs+Number(b.duration);return start<be&&start+duration>bs;});
  const blocked=blocks.results.some(b=>b.all_day===1||(b.start_time&&b.end_time&&slot<b.end_time&&end>b.start_time));
  if(!overlap&&!blocked)slots.push(slot);
 }
 return Response.json({enabled:true,slots,duration_minutes:Number(treatment.duration_minutes)},{headers:{"cache-control":"no-store"}});
};
