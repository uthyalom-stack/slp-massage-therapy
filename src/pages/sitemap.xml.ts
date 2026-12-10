import type {APIRoute} from "astro";
import {env} from "cloudflare:workers";
export const prerender=false;
export const GET:APIRoute=async({url})=>{
 const origin=url.origin;
 const paths=["/","/services","/book","/policies"];
 let services:Array<{id:string;updated_at?:string}>=[];
 if(env.DB){try{const rows=await env.DB.prepare("SELECT id,created_at AS updated_at FROM services WHERE active=1 ORDER BY sort_order,name").all<{id:string;updated_at?:string}>();services=rows.results;}catch{}}
 const urls=[...paths.map(path=>({loc:origin+path,lastmod:new Date().toISOString()})),...services.map(service=>({loc:origin+"/services#"+encodeURIComponent(service.id),lastmod:service.updated_at?new Date(service.updated_at).toISOString():new Date().toISOString()}))];
 const xml='<?xml version="1.0" encoding="UTF-8"?>'+'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+urls.map(item=>'<url><loc>'+escapeXml(item.loc)+'</loc><lastmod>'+item.lastmod.slice(0,10)+'</lastmod></url>').join("")+'</urlset>';
 return new Response(xml,{headers:{"content-type":"application/xml; charset=utf-8","cache-control":"public, max-age=3600"}});
};
function escapeXml(value:string){return value.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&apos;");}
