import type {APIRoute} from "astro";
import {env} from "cloudflare:workers";
export const prerender=false;
const clean=(v:unknown,n:number)=>typeof v==="string"?v.trim().slice(0,n):"";
export const POST:APIRoute=async({request,clientAddress})=>{
 if(!(request.headers.get("content-type")||"").includes("application/json"))return Response.json({message:"Please submit the review form again."},{status:415});
 let b:Record<string,unknown>;try{b=await request.json() as Record<string,unknown>;}catch{return Response.json({message:"Invalid review request."},{status:400});}
 const name=clean(b.name,100),quote=clean(b.quote,1500),honeypot=clean(b.website,120);
 if(honeypot)return Response.json({message:"Thank you. Your review has been submitted for approval."},{status:201});
 if(!env.DB)return Response.json({message:"Review submission is unavailable right now."},{status:503});
 const enabled=await env.DB.prepare("SELECT value FROM site_settings WHERE key='review_submission_enabled'").first<{value:string}>();
 if(enabled?.value!=="true")return Response.json({message:"Customer review submissions are currently closed."},{status:403});
 if(name.length<2||quote.length<12)return Response.json({message:"Please enter your name and a review of at least 12 characters."},{status:400});
 const ip=(clientAddress||request.headers.get("cf-connecting-ip")||"unknown").slice(0,80),bucket="review:"+ip,now=Math.floor(Date.now()/1000);
 await env.DB.prepare("INSERT INTO rate_limits (bucket,count,window_started_at) VALUES (?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=CASE WHEN window_started_at<? THEN 1 ELSE count+1 END,window_started_at=CASE WHEN window_started_at<? THEN excluded.window_started_at ELSE window_started_at END").bind(bucket,now,now-86400,now-86400).run();
 const rate=await env.DB.prepare("SELECT count FROM rate_limits WHERE bucket=?").bind(bucket).first<{count:number}>();
 if(Number(rate?.count||0)>3)return Response.json({message:"You have submitted the maximum number of reviews for now."},{status:429});
 const id=crypto.randomUUID();
 await env.DB.prepare("INSERT INTO testimonials (id,client_name,quote,published) VALUES (?,?,?,0)").bind(id,name,quote).run();
 return Response.json({message:"Thank you. Your review has been submitted and will appear after SLP approves it."},{status:201});
};
