import type { APIRoute } from "astro";
import { createAdminCookie,isAdminRequest } from "@/lib/admin-auth";
export const prerender=false;
export const POST:APIRoute=async({request})=>{
 if(!await isAdminRequest(request))return Response.json({message:"Session expired."},{status:401});
 return new Response(JSON.stringify({message:"Session refreshed."}),{headers:{"content-type":"application/json","set-cookie":await createAdminCookie(),"cache-control":"no-store"}});
};
