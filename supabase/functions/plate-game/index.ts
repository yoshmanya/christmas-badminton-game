import jpeg from "npm:jpeg-js@0.4.4";
import { PNG } from "npm:pngjs@7.0.0";
import { Buffer } from "node:buffer";
import { handler } from "./handler.mjs";
import { decoder } from "./image.mjs";
import { supabaseStore } from "./storage.mjs";
const required=(key:string)=>{const value=Deno.env.get(key);if(!value)throw Error("缺少服務設定 "+key);return value;};
const decode=decoder(jpeg,PNG);
const options=Deno.env.get("PLATE_LOOPBACK_TEST")==="1"?{hostname:"127.0.0.1",port:8174}:{};
Deno.serve(options,handler({
  origin:new URL(required("GAME_SITE_ORIGIN")).origin,
  store:supabaseStore(required("SUPABASE_URL"),required("SUPABASE_SERVICE_ROLE_KEY")),
  image:(data:Uint8Array, kind:"gift"|"proof")=>decode(Buffer.from(data),kind)
}));
