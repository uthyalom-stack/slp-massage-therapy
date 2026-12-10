import type {APIRoute} from "astro";
import {env} from "cloudflare:workers";
export const prerender=false;
export const GET:APIRoute=async()=>{
 if(!env.DB)return Response.json({testimonials:[]},{status:503});
 const rows=await env.DB.prepare("SELECT id,client_name,quote,sort_order FROM testimonials WHERE published=1 ORDER BY sort_order,created_at DESC").all();
 return Response.json({testimonials:rows.results},{headers:{"cache-control":"public, max-age=60, stale-while-revalidate=300"}});
};
