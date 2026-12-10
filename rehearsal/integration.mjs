import {privateEntry} from "./private-entry.mjs";
import {spawn} from "node:child_process";
import pg from "pg";
import http from "node:http";
import {readFile,writeFile,mkdir,cp,symlink} from "node:fs/promises";
import {resolve,dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {PGlite} from "@electric-sql/pglite";
import jpeg from "jpeg-js";
import {PNG} from "pngjs";
import {handler} from "../supabase/functions/plate-game/handler.mjs";
import {decoder} from "../supabase/functions/plate-game/image.mjs";
import {supabaseStore} from "../supabase/functions/plate-game/storage.mjs";
const root=fileURLToPath(new URL("../",import.meta.url));
const port=Number(process.argv[2]||8172), origin="http://127.0.0.1:"+port;
if(process.env.CODESPACE_NAME&&!process.env.PLATE_PRIVATE_SEATS)throw Error("Codespace 需使用私密配對入口");
const folder=process.argv[3];if(!folder)throw Error("請指定獨立彩排資料夾");
await mkdir(folder,{recursive:true});
if(process.env.PLATE_PRIVATE_SEATS&&(process.env.DENO_BIN||process.env.PLATE_NATIVE_TEST==="1"))throw Error("私密模式只接受隔離資料夾");
const native=process.env.PLATE_NATIVE_TEST==="1";
const client=native?new pg.Client({host:"127.0.0.1",port:55439,user:"plate_test",database:"postgres"}):null;
if(client)await client.connect();
const db=client?{query:(sql,args)=>client.query(sql,args),exec:sql=>client.query(sql)}:new PGlite(resolve(folder,"postgres"));
if(!(await db.query("select to_regclass('plate_game.rooms') as name")).rows[0].name){
  await db.exec("create role anon; create role authenticated; create role service_role bypassrls; create schema storage; create table storage.buckets(id text primary key,name text, public boolean,file_size_limit bigint,allowed_mime_types text[]); create table storage.objects(bucket_id text); alter table storage.objects enable row level security;");
  for(const f of ["202612080001_plate_rooms.sql","202612080002_plate_storage.sql","202612080003_plate_photo_limits.sql"])await db.exec(await readFile(resolve(root,"supabase/migrations",f),"utf8"));
}
await db.exec(await readFile(resolve(root,"rehearsal/database_test.sql"),"utf8"));
console.log("PASS 私有物件 RLS、RPC 角色權限、過期交易拒絕");
const access=(await db.query(`select has_function_privilege('anon','plate_read(text)','execute') as a,has_function_privilege('authenticated','plate_commit(text,bigint,jsonb)','execute') as b`)).rows[0];
if(access.a||access.b)throw Error("RPC 權限不符");
await db.exec("set role service_role");
const localKey=crypto.randomUUID();
const decode=decoder(jpeg,PNG);
const pagePort=process.env.PLATE_TEST_PAGE_PORT;
if(pagePort&&!/^\d{1,5}$/.test(pagePort))throw Error("無效本機網頁埠");
const pageOrigin=pagePort?"http://127.0.0.1:"+pagePort:origin;
const edge=handler({origin:pageOrigin,authorizeApp:pagePort?(key=>key==="sb_publishable_loopback_fixture"):undefined,authorizeCreate:pagePort?(pass=>Boolean(pass&&pass===process.env.PLATE_TEST_HOST_PASS)):undefined,store:supabaseStore(origin,localKey),image:(bytes,kind)=>decode(Buffer.from(bytes),kind)});
let deno;
if(process.env.DENO_BIN){
  const staging=resolve(folder,"deno");
  await cp(resolve(root,"supabase/functions/plate-game"),staging,{recursive:true});
  await symlink(resolve(root,"rehearsal/node_modules"),resolve(staging,"node_modules"),"dir");
  await writeFile(resolve(staging,"package.json"),JSON.stringify({dependencies:{"jpeg-js":"0.4.4","pngjs":"7.0.0"}}));
  deno=spawn(process.env.DENO_BIN,["run","--no-lock","--allow-env","--allow-read","--allow-net=127.0.0.1","--allow-sys","--node-modules-dir=manual",resolve(staging,"index.ts")],{
    cwd:staging,stdio:["ignore","ignore","inherit"],env:{...process.env,PLATE_LOOPBACK_TEST:"1",GAME_SITE_ORIGIN:origin,SUPABASE_URL:origin,SUPABASE_SERVICE_ROLE_KEY:localKey}});
  deno.on("exit",code=>{if(code)process.exit(code);});
  process.on("SIGTERM",()=>{deno.kill();process.exit(0);});
  let ready=false;
  for(let i=0;i<600;i++){
    try{if((await fetch("http://127.0.0.1:8174",{method:"OPTIONS"})).ok){ready=true;break;}}catch{}
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  if(!ready)throw Error("Deno 啟動逾時");
}
const guard=process.env.PLATE_PRIVATE_SEATS?await privateEntry(process.env.PLATE_PRIVATE_SEATS,port,edge):null;
const prefix="/christmas-badminton-game/";
const assets=new Map(["index.html","app.js","photo.js","styles.css","court.svg","art/party-hero.webp","art/party-entry-full.webp","art/entry-letter-heading.webp","art/entry-letter-join.webp","art/party-reveal.webp","art/peek-zaizai.webp","art/peek-chow.webp","art/gift-bow.webp","art/huninn-party.ttf","vendor/qrcode.js","game-config.js",...Array.from({length:16},(_,i)=>"art/dolls/doll"+(i+1)+".webp")].map(x=>[x,resolve(root,x)]));
async function body(req){const chunks=[];for await(const data of req)chunks.push(data);return Buffer.concat(chunks);}
const server=http.createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,origin),path=url.pathname;
    const internal=path.startsWith("/rest/")||path.startsWith("/storage/");
    if(guard&&!internal&&await guard(req,res))return;
    if(!guard&&path==="/functions/v1/plate-game"){
      // Forward plain bytes so browser compression negotiation does not double-decode the Deno response.
      const opts={method:req.method,headers:{...req.headers,"accept-encoding":"identity"}};
      if(req.method==="POST")opts.body=await body(req);
      const out=deno?await fetch("http://127.0.0.1:8174",opts):await edge(new Request(url,opts));res.writeHead(out.status,Object.fromEntries(out.headers));res.end(Buffer.from(await out.arrayBuffer()));return;
    }
    if(path.startsWith("/rest/")||path.startsWith("/storage/")){
      if(req.headers.apikey!==localKey||req.headers.authorization!=="Bearer "+localKey){res.writeHead(403);res.end();return;}
      let data;
      if(path==="/rest/v1/rpc/plate_read"){
        const b=JSON.parse(await body(req));data=(await db.query("select public.plate_read($1) as value",[b.room_code])).rows[0].value;
      }else if(path==="/rest/v1/rpc/plate_commit"){
        const b=JSON.parse(await body(req));data=(await db.query("select public.plate_commit($1,$2,$3) as value",[b.room_code,b.expected,JSON.stringify(b.next_state)])).rows[0].value;
      }else{
        const match=path.match(/^\/storage\/v1\/object\/(authenticated\/)?plate-private\/([A-F0-9]{6}\/[a-f0-9-]+\/(?:original|gift|redacted)\/[a-f0-9-]+)$/);
        if(!match){res.writeHead(404);res.end();return;}
        const dest=resolve(folder,"private",match[2]);
        if(req.method==="POST"&&!match[1]){await mkdir(dirname(dest),{recursive:true});await writeFile(dest,await body(req),{flag:req.headers["x-upsert"]==="true"?"w":"wx"});data={};}
        else if(req.method==="GET"&&match[1]){res.end(await readFile(dest));return;}
        else{res.writeHead(405);res.end();return;}
      }
      res.setHeader("content-type","application/json");res.end(JSON.stringify(data));return;
    }
    const asset=path.startsWith(prefix)?path.slice(prefix.length)||"index.html":null;
    if(!assets.has(asset)){res.writeHead(404);res.end();return;}
    res.setHeader("content-type",({"html":"text/html; charset=utf-8","js":"text/javascript","css":"text/css","svg":"image/svg+xml","webp":"image/webp","ttf":"font/ttf"})[asset.split(".").pop()]);
    res.end(asset==="game-config.js"?'window.PLATE_API="/functions/v1/plate-game";':await readFile(assets.get(asset)));
  }catch{res.writeHead(500);res.end();}
});
server.listen(port,"127.0.0.1",()=>console.log("隔離彩排 "+origin+prefix));
