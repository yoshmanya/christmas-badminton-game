// Integration-test server. Only the private entry may call the actor transport.
import http from "node:http";
import {readFile} from "node:fs/promises";
import {randomUUID} from "node:crypto";
import {spawn} from "node:child_process";
import {fileURLToPath} from "node:url";
import {privateEntry} from "../../rehearsal/private-entry.mjs";
import samples from "./samples.json" with {type:"json"};
const [stage,manifest]=process.argv.slice(2);
if(!stage||!manifest||process.env.CODESPACE_NAME)throw Error("需使用隔離的本機彩排環境");
const port=8177, sessions=new Map();
const transport=fileURLToPath(new URL("./transport.py",import.meta.url));
async function post(actor,body){
  const proc=spawn("python",[transport,stage,actor],{stdio:["pipe","pipe","inherit"]});
  proc.stdin.end(JSON.stringify(body));
  const chunks=[];
  const done=new Promise((resolve,reject)=>{proc.once("error",reject);proc.once("close",code=>code===0?resolve():reject(Error("合成彩排連線失敗")));});
  for await(const chunk of proc.stdout)chunks.push(chunk);
  await done;return JSON.parse(Buffer.concat(chunks));
}
const guard=await privateEntry(manifest,port,async req=>{
  const b=await req.json();
  const bootstrap=["create","join"].includes(b.action);
  const actor=bootstrap?(b.action==="create"?"host":"P"+b.name.slice(-2).padStart(3,"0")):sessions.get(req.headers.get("x-game-session"));
  if(!actor)return Response.json({},{status:403});
  // privateEntry validated all JPEG pixels before these canonical PNG samples.
  if(b.action==="gift"){b.photo=samples.photo;b.proof=samples.proof;}
  if(b.action==="receipt")b.replacement=samples.replacement;
  for(const key of ["room","name","known_revision","known_media","upload_id"])delete b[key];
  if(["view","gift","start","create","join","pause","resume","open","close"].includes(b.action))delete b.round_id;
  let [status,data]=await post(actor,b);
  // A previously enrolled actor can resume only its own independently paired seat.
  if(bootstrap&&((b.action==="create"&&status===409)||(b.action==="join"&&status===403)))[status,data]=await post(actor,{action:"view"});
  if(status===200&&bootstrap){const session=randomUUID();sessions.set(session,actor);data.session=session;}
  return Response.json(data,{status});
});
const mime={html:"text/html;charset=utf-8",js:"text/javascript",svg:"image/svg+xml",css:"text/css",webp:"image/webp",ttf:"font/ttf"};
const assets=new Set(["index.html","app.js","photo.js","styles.css","court.svg","art/party-hero.webp","art/party-entry-full.webp","art/entry-letter-heading.webp","art/entry-letter-join.webp","art/party-reveal.webp","art/peek-zaizai.webp","art/peek-chow.webp","art/gift-bow.webp","art/huninn-party.ttf","vendor/qrcode.js","game-config.js",...Array.from({length:16},(_,i)=>"art/dolls/doll"+(i+1)+".webp")]);
http.createServer(async(req,res)=>{
  try{
    if(await guard(req,res))return;
    const pathname=new URL(req.url,"http://127.0.0.1:"+port).pathname;
    const prefix="/christmas-badminton-game/";
    const file=pathname.startsWith(prefix)?pathname.slice(prefix.length)||"index.html":"";
    if(!assets.has(file)){res.writeHead(404);res.end();return;}
    res.writeHead(200,{"content-type":mime[file.split(".").pop()]});
    res.end(file==="game-config.js"?'window.PLATE_API="/functions/v1/plate-game";':await readFile(new URL("../../"+file,import.meta.url)));
  }catch{res.writeHead(503);res.end();}
}).listen(port,"127.0.0.1");
