import samples from "./samples.json" with {type:"json"};
import {RuleError} from "../../supabase/functions/plate-game/engine.mjs";
const bucket="plate-media-1209";
const kinds={photo:"gift",proof:"original",replacement:"redacted"};
const fields=action=>action==="gift"?["photo","proof"]:action==="receipt"?["replacement"]:[];
export function syntheticMedia(url,key,request=fetch){
  const base=url+"/storage/v1/object/";
  const headers={apikey:key,authorization:"Bearer "+key};
  return {
    accepts:(b,k)=>fields(b.action).includes(k),
    describe(actor,b){
      for(const field of fields(b.action)){
        if(b[field]!==samples[field])throw new RuleError("僅接受指定的合成圖片");
      }
      if(b.action==="gift")return {photo:actor+"/gift.png",original:actor+"/original.png",proofDigest:samples.proof};
      return {digest:samples.replacement,replacement:actor+"/redacted.png"};
    },
    async put(actor,b){
      for(const field of fields(b.action)){
        const path=actor+"/"+kinds[field]+".png";
        const response=await request(base+bucket+"/"+path,{method:"POST",headers:{...headers,"content-type":"image/png","x-upsert":"true"},body:Uint8Array.from(atob(samples[field]),c=>c.charCodeAt(0))});
        if(!response.ok)throw Error("Storage 寫入失敗");
      }
    },
    async render(view){
      for(const field of ["photo","receipt"]){
        const path=view.round?.[field];
        if(!path)continue;
        if(!/^P[0-9]{3}\/(gift|redacted)\.png$/.test(path))throw Error("圖片路徑錯誤");
        const response=await request(base+"authenticated/"+bucket+"/"+path,{headers});
        if(!response.ok)throw Error("Storage 讀取失敗");
        const bytes=new Uint8Array(await response.arrayBuffer());
        view.round[field]="data:image/png;base64,"+btoa(String.fromCharCode(...bytes));
      }
      return view;
    }
  };
}
