import type {APIRoute} from "astro";
import {env} from "cloudflare:workers";
import {isAdminRequest} from "@/lib/admin-auth";
export const prerender=false;
export const GET:APIRoute=async({request})=>{
 if(!await isAdminRequest(request))return Response.json({message:"Unauthorized."},{status:401});
 if(!env.MEDIA)return Response.json({message:"R2 is not enabled for this Cloudflare account yet."},{status:503});
 const prefix=new URL(request.url).searchParams.get("folder")==="services"?"service-images/":"site-assets/";
 const result=await env.MEDIA.list({prefix,limit:1000});
 return Response.json({objects:result.objects.map(item=>({key:item.key,size:item.size,uploaded:item.uploaded,url:"/media/"+item.key,contentType:item.httpMetadata?.contentType||""})),truncated:result.truncated,cursor:result.cursor||null},{headers:{"cache-control":"no-store"}});
};
export const DELETE:APIRoute=async({request})=>{
 if(!await isAdminRequest(request))return Response.json({message:"Unauthorized."},{status:401});
 if(!env.MEDIA)return Response.json({message:"R2 is not enabled for this Cloudflare account yet."},{status:503});
 const origin=request.headers.get("origin");if(origin&&origin!==new URL(request.url).origin)return Response.json({message:"Request rejected."},{status:403});
 let b:any;try{b=await request.json();}catch{return Response.json({message:"Invalid request."},{status:400});}
 const key=typeof b.key==="string"?b.key:"";
 if(!/^((site-assets|service-images)\/)[A-Za-z0-9-]+\.(jpg|png|webp)$/.test(key))return Response.json({message:"Choose a valid SLP media file."},{status:400});
 await env.MEDIA.delete(key);
 return Response.json({message:"Media file deleted."});
};
