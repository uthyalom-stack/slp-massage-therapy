import type {APIRoute} from "astro";
import {env} from "cloudflare:workers";
import {isAdminRequest} from "@/lib/admin-auth";
export const prerender=false;
export const GET:APIRoute=async({request})=>{
 if(!env.DB)return Response.json({testimonials:[]},{status:503});
 if(new URL(request.url).pathname.includes("/api/admin/")&&!await isAdminRequest(request))return Response.json({message:"Unauthorized."},{status:401});
 const admin=new URL(request.url).pathname.includes("/api/admin/");
 const rows=await env.DB.prepare("SELECT id,client_name,quote,sort_order,published,created_at FROM testimonials "+(admin?"ORDER BY sort_order,created_at DESC":"WHERE published=1 ORDER BY sort_order,created_at DESC")).all();
 return Response.json({testimonials:rows.results},{headers:{"cache-control":admin?"no-store":"public, max-age=60"}});
};
export const POST:APIRoute=async({request})=>{
 if(!await isAdminRequest(request))return Response.json({message:"Unauthorized."},{status:401});
 if(!env.DB)return Response.json({message:"Database unavailable."},{status:503});
 let b:any;try{b=await request.json();}catch{return Response.json({message:"Invalid request."},{status:400});}
 const name=typeof b.client_name==="string"?b.client_name.trim().slice(0,100):"",quote=typeof b.quote==="string"?b.quote.trim().slice(0,1500):"",sort=Math.max(0,Math.min(9999,Number(b.sort_order)||0));
 if(!name||!quote)return Response.json({message:"A client name and review are required."},{status:400});
 const id=crypto.randomUUID();await env.DB.prepare("INSERT INTO testimonials (id,client_name,quote,sort_order,published) VALUES (?,?,?,?,?)").bind(id,name,quote,sort,b.published===true?1:0).run();
 return Response.json({message:"Testimonial saved.",id},{status:201});
};
export const PATCH:APIRoute=async({request})=>{
 if(!await isAdminRequest(request))return Response.json({message:"Unauthorized."},{status:401});
 if(!env.DB)return Response.json({message:"Database unavailable."},{status:503});
 let b:any;try{b=await request.json();}catch{return Response.json({message:"Invalid request."},{status:400});}
 const id=typeof b.id==="string"?b.id:"",name=typeof b.client_name==="string"?b.client_name.trim().slice(0,100):"",quote=typeof b.quote==="string"?b.quote.trim().slice(0,1500):"",sort=Math.max(0,Math.min(9999,Number(b.sort_order)||0));
 if(!id||!name||!quote)return Response.json({message:"A testimonial, client name and review are required."},{status:400});
 const r=await env.DB.prepare("UPDATE testimonials SET client_name=?,quote=?,sort_order=?,published=? WHERE id=?").bind(name,quote,sort,b.published===true?1:0,id).run();
 return Response.json({message:r.meta?.changes?"Testimonial updated.":"Testimonial not found."},{status:r.meta?.changes?200:404});
};
export const DELETE:APIRoute=async({request})=>{
 if(!await isAdminRequest(request))return Response.json({message:"Unauthorized."},{status:401});
 if(!env.DB)return Response.json({message:"Database unavailable."},{status:503});
 let b:any;try{b=await request.json();}catch{return Response.json({message:"Invalid request."},{status:400});}
 const id=typeof b.id==="string"?b.id:"";if(!id)return Response.json({message:"Testimonial ID required."},{status:400});
 const r=await env.DB.prepare("DELETE FROM testimonials WHERE id=?").bind(id).run();
 return Response.json({message:r.meta?.changes?"Testimonial deleted.":"Testimonial not found."},{status:r.meta?.changes?200:404});
};
