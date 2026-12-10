import type {APIRoute} from "astro";
export const prerender=false;
export const GET:APIRoute=async({url})=>{
 const origin=url.origin;
 const paths=["/","/about","/services","/book","/policies"];
 const lastmod=new Date().toISOString().slice(0,10);
 const urls=paths.map(path=>({loc:origin+path,lastmod}));
 const xml='<?xml version="1.0" encoding="UTF-8"?>'+'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+urls.map(item=>'<url><loc>'+escapeXml(item.loc)+'</loc><lastmod>'+item.lastmod+'</lastmod></url>').join("")+'</urlset>';
 return new Response(xml,{headers:{"content-type":"application/xml; charset=utf-8","cache-control":"public, max-age=3600"}});
};
function escapeXml(value:string){return value.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&apos;");}
