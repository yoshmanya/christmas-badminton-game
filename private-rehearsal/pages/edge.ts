import {privateApi} from "./access.mjs";
import {syntheticMedia} from "./storage.mjs";
const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const origin="https://yoshmanya.github.io";
const cors={"access-control-allow-origin":origin,"access-control-allow-methods":"POST, OPTIONS","access-control-allow-headers":"content-type,x-rehearsal-pass","cache-control":"no-store","vary":"Origin"};
const run=privateApi(async(pass_hash:string,operation:string,expected=null,proposed=null)=>{
  const r=await fetch(url+"/rest/v1/rpc/TRIAL_RPC",{method:"POST",headers:{apikey:key,authorization:"Bearer "+key,"content-type":"application/json"},body:JSON.stringify({pass_hash,operation,expected,proposed})});
  if(!r.ok)throw Error("服務無法使用");return r.json();
},syntheticMedia(url,key));
Deno.serve(async req=>{
  if(req.headers.get("origin")!==origin||new URL(req.url).search)return new Response(null,{status:403});
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
  const res=await run(req);return new Response(res.body,{status:res.status,headers:{...cors,"content-type":"application/json"}});
});
