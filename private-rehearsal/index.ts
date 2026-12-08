import {privateApi} from "./access.mjs";
const url=Deno.env.get("SUPABASE_URL");
const key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
Deno.serve(privateApi(async(pass_hash:string,operation:string,expected=null,proposed=null)=>{
  if(!url||!key)throw Error("服務未設定");
  const response=await fetch(url+"/rest/v1/rpc/plate_trial_1208_access",{
    method:"POST",headers:{apikey:key,authorization:"Bearer "+key,"content-type":"application/json"},
    body:JSON.stringify({pass_hash,operation,expected,proposed})
  });
  if(!response.ok)throw Error("彩排已關閉");
  return response.json();
}));
