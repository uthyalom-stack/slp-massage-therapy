import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { isAdminRequest } from "@/lib/admin-auth";
export const prerender=false;
export const GET:APIRoute=async({request})=>{
 if(!await isAdminRequest(request))return Response.json({message:"Unauthorized."},{status:401});
 if(!env.DB)return Response.json({message:"Database unavailable."},{status:503});
 const rows=await env.DB.prepare("SELECT id,block_date,all_day,start_time,end_time,reason,created_at FROM blocked_dates ORDER BY block_date,start_time").all();
 return Response.json({blocks:rows.results},{headers:{"cache-control":"no-store"}});
};
export const POST:APIRoute=async({request})=>{
 if(!await isAdminRequest(request))return Response.json({message:"Unauthorized."},{status:401});
 if(!env.DB)return Response.json({message:"Database unavailable."},{status:503});
 const origin=request.headers.get("origin");if(origin&&origin!==new URL(request.url).origin)return Response.json({message:"Request rejected."},{status:403});
 let b:any;try{b=await request.json();}catch{return Response.json({message:"Invalid request."},{status:400});}
 const date=typeof b.date==="string"?b.date:"",allDay=b.all_day!==false,start=typeof b.start_time==="string"?b.start_time:"",end=typeof b.end_time==="string"?b.end_time:"",reason=typeof b.reason==="string"?b.reason.trim().slice(0,200):"";
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||(!allDay&&(!/^([01]\d|2[0-3]):[0-5]\d$/.test(start)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(end)||start>=end)))return Response.json({message:"Choose a valid date and time range."},{status:400});
 const id=crypto.randomUUID();await env.DB.prepare("INSERT INTO blocked_dates (id,block_date,all_day,start_time,end_time,reason) VALUES (?,?,?,?,?,?)").bind(id,date,allDay?1:0,allDay?null:start,allDay?null:end,reason).run();
 return Response.json({message:"Unavailable time saved.",id},{status:201});
};
export const DELETE:APIRoute=async({request})=>{
 if(!await isAdminRequest(request))return Response.json({message:"Unauthorized."},{status:401});
 if(!env.DB)return Response.json({message:"Database unavailable."},{status:503});
 const origin=request.headers.get("origin");if(origin&&origin!==new URL(request.url).origin)return Response.json({message:"Request rejected."},{status:403});
 let b:any;try{b=await request.json();}catch{return Response.json({message:"Invalid request."},{status:400});}
 const id=typeof b.id==="string"?b.id:"";if(!id)return Response.json({message:"Block ID required."},{status:400});
 const r=await env.DB.prepare("DELETE FROM blocked_dates WHERE id=?").bind(id).run();return Response.json({message:r.meta?.changes?"Unavailable time removed.":"Block not found."},{status:r.meta?.changes?200:404});
};
