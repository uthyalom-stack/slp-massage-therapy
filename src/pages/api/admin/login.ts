import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { createAdminCookie, verifyAdminPassword } from "@/lib/admin-auth";
export const prerender = false;
export const POST: APIRoute = async ({request,clientAddress}) => {
  const origin=request.headers.get("origin");
  if(origin&&origin!==new URL(request.url).origin)return Response.json({message:"Request rejected."},{status:403});
  if(!env.DB)return Response.json({message:"Admin database is unavailable."},{status:503});
  const ip=(clientAddress||request.headers.get("cf-connecting-ip")||"unknown").slice(0,80),bucket="login:"+ip,now=Math.floor(Date.now()/1000);
  try{
    await env.DB.prepare("INSERT INTO rate_limits (bucket,count,window_started_at) VALUES (?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=CASE WHEN window_started_at<? THEN 1 ELSE count+1 END,window_started_at=CASE WHEN window_started_at<? THEN excluded.window_started_at ELSE window_started_at END").bind(bucket,now,now-900,now-900).run();
    const row=await env.DB.prepare("SELECT count,window_started_at FROM rate_limits WHERE bucket=?").bind(bucket).first<{count:number;window_started_at:number}>();
    if(Number(row?.count||0)>10)return Response.json({message:"Too many sign-in attempts. Please wait 15 minutes before trying again."},{status:429,headers:{"retry-after":"900"}});
  }catch{return Response.json({message:"Sign-in protection is temporarily unavailable. Please try again shortly."},{status:503});}
  let body:{password?:unknown};try{body=await request.json() as {password?:unknown};}catch{return Response.json({message:"Enter your password."},{status:400});}
  const password=typeof body.password==="string"?body.password.slice(0,200):"";
  if(!await verifyAdminPassword(password))return Response.json({message:"The password is incorrect or admin access has not been configured."},{status:401});
  await env.DB.prepare("DELETE FROM rate_limits WHERE bucket=?").bind(bucket).run();
  return new Response(JSON.stringify({message:"Signed in."}),{status:200,headers:{"content-type":"application/json","set-cookie":await createAdminCookie(),"cache-control":"no-store"}});
};
