import jpeg from "npm:jpeg-js@0.4.4";
import { PNG } from "npm:pngjs@7.0.0";
import { Buffer } from "node:buffer";
import { handler } from "./handler.mjs";
import { decoder } from "./image.mjs";
import { supabaseStore } from "./storage.mjs";
const required=(key:string)=>{const value=Deno.env.get(key);if(!value)throw Error("缺少服務設定 "+key);return value;};
const decode=decoder(jpeg,PNG);
const origin=new URL(required("GAME_SITE_ORIGIN")).origin;
const localFixture=origin.startsWith("http://127.0.0.1:") && (Deno.env.get("PLATE_LOOPBACK_TEST")==="1" || Deno.env.get("PLATE_CLI_FIXTURE")==="1");
const publicKey=localFixture?null:required("PLATE_PUBLISHABLE_KEY");
const hostPass=localFixture?null:required("PLATE_HOST_PASS");
if(!localFixture&&(!publicKey?.startsWith("sb_publishable_")||!hostPass||hostPass.length<32))throw Error("活動入口服務設定無效");
const options=Deno.env.get("PLATE_LOOPBACK_TEST")==="1"?{hostname:"127.0.0.1",port:8174}:{};
Deno.serve(options,handler({
  origin,
  authorizeApp:localFixture?undefined:(key:string|null)=>key===publicKey,
  authorizeCreate:localFixture?undefined:(pass:string|null)=>pass===hostPass,
  store:supabaseStore(required("SUPABASE_URL"),required("SUPABASE_SERVICE_ROLE_KEY")),
  image:(data:Uint8Array, kind:"gift"|"proof")=>decode(Buffer.from(data),kind)
}));
