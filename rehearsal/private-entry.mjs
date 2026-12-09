import {createHash,randomBytes} from "node:crypto";
import {readFile} from "node:fs/promises";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import jpeg from "jpeg-js";
const exec=promisify(execFile);
const digest=s=>createHash("sha256").update(s).digest("hex");
const base="/christmas-badminton-game/";
const fail=(res,status,message)=>{res.writeHead(status,{"content-type":"application/json","cache-control":"no-store"});res.end(JSON.stringify({error:message}));};
async function small(req,max){const chunks=[];let n=0;for await(const c of req){n+=c.length;if(n>max)throw Error("size");chunks.push(c);}return Buffer.concat(chunks).toString();}
const colors={photo:[0,128,0],proof:[255,0,0],replacement:[0,0,255]};
function cleanFixture(value,field){
  if(typeof value!=="string"||value.length>16384)throw Error("fixture");
  const {width,height,data}=jpeg.decode(Buffer.from(value,"base64"),{maxResolutionInMP:.01,maxMemoryUsageInMB:4});
  if(width!==8||height!==8)throw Error("fixture");
  const rgb=colors[field];
  for(let i=0;i<data.length;i++)if(i%4!==3&&Math.abs(data[i]-rgb[i%4])>4)throw Error("fixture");
  // Only server-generated samples may reach storage, including private proof.
  const raster=Buffer.alloc(8*8*4);for(let i=0;i<raster.length;i++)raster[i]=i%4===3?255:rgb[i%4];
  return Buffer.from(jpeg.encode({width:8,height:8,data:raster},90).data).toString("base64");
}
export async function privateEntry(file,port,edge){
  const config=JSON.parse(await readFile(file,"utf8"));
  const passes=new Map(config.seats.map((s,i)=>[s.digest,{host:i===0,name:"彩排球友 "+String(i).padStart(2,"0"),count:0,until:0,burst:0}]));
  if(passes.size!==config.seats.length||passes.size<2||![...passes.keys()].every(k=>/^[a-f0-9]{64}$/.test(k)))throw Error("無效席位");
  const expires=Date.parse(config.expires);if(!(expires>Date.now()&&expires<=Date.now()+7200000))throw Error("期限須在兩小時內");
  const cs=process.env.CODESPACE_NAME;
  if(cs&&(!/^[a-z0-9-]+$/.test(cs)||process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN!=="app.github.dev"))throw Error("無法核實私人來源");
  const origin=cs?"https://"+cs+"-"+port+".app.github.dev":"http://127.0.0.1:"+port;
  const tickets=new Map();let room;
  return async(req,res)=>{
    // Codespaces rewrites Host and Origin to localhost; keep exact private port and same-origin checks.
    const routed=Boolean(cs && req.headers.host==="localhost:"+port && req.headers["x-forwarded-host"]===new URL(origin).host && req.headers["x-forwarded-proto"]==="https");
    const sameOrigin=req.headers.origin===origin || (routed && req.headers.origin==="https://localhost:"+port && req.headers["sec-fetch-site"]==="same-origin");
    if(!routed && req.headers.host!==new URL(origin).host && req.headers.host!=="127.0.0.1:"+port){fail(res,403,"入口不符");return true;}
    if(cs){let ok=false;try{const {stdout}=await exec("gh",["codespace","ports","-c",cs,"--json","sourcePort,visibility"],{timeout:5000});ok=JSON.parse(stdout).some(p=>Number(p.sourcePort)===port&&p.visibility==="private");}catch{}
      if(!ok){fail(res,403,"無法核實私人埠");return true;}}
    res.setHeader("Cache-Control","no-store");res.setHeader("Referrer-Policy","no-referrer");
    res.setHeader("Content-Security-Policy","default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
    if(Date.now()>=expires){fail(res,403,"彩排已結束");return true;}
    if(req.url==="/pair"&&req.method==="POST"){
      if(!sameOrigin){fail(res,403,"來源不符");return true;}
      let key,invite;try{const fields=new URLSearchParams(await small(req,200));key=fields.get("pass");invite=fields.get("room");}catch{}
      const seat=key&&passes.get(digest(key));if(!seat){fail(res,403,"通行證無效");return true;}
      if(seat.ticket)tickets.delete(seat.ticket);
      const ticket=randomBytes(32).toString("hex");seat.ticket=digest(ticket);tickets.set(seat.ticket,seat);
      res.writeHead(303,{"location":base+(invite&&/^[A-F0-9]{6}$/.test(invite)?"?room="+invite:""),"set-cookie":"plate_pair="+ticket+"; HttpOnly; SameSite=Strict; Path=/"+(cs?"; Secure":"")});res.end();return true;
    }
    const cookie=(req.headers.cookie||"").match(/(?:^|;\s*)plate_pair=([0-9a-f]{64})(?:;|$)/);
    const seat=cookie&&tickets.get(digest(cookie[1]));
    if(!seat){
      const invite=req.url.startsWith(base+"?room=")?req.url.slice((base+"?room=").length):"";
      if(req.method==="GET"&&(req.url===base||/^[A-F0-9]{6}$/.test(invite))){
        res.writeHead(200,{"content-type":"text/html;charset=utf-8","Referrer-Policy":"same-origin"});res.end('<!doctype html><html lang="zh-Hant"><meta name="viewport" content="width=device-width,initial-scale=1"><title>私人彩排配對</title><h1>私人彩排配對</h1><form action="/pair" method="post" autocomplete="off"><label>限時通行證<input name="pass" type="password" maxlength="64" required></label><input type="hidden" name="room" value="'+invite+'"><button>配對裝置</button></form>');return true;
      }fail(res,403,"請先配對");return true;
    }
    if(req.url.split("?")[0]!=="/functions/v1/plate-game")return false;
    if(req.url!=="/functions/v1/plate-game"||req.method!=="POST"||!sameOrigin){fail(res,403,"來源不符");return true;}
    if(Date.now()>=seat.until){seat.until=Date.now()+60000;seat.burst=0;}
    if(++seat.burst>90||++seat.count>3000){fail(res,429,"已達彩排用量");return true;}
    let b;try{b=JSON.parse(await small(req,70000));if(!b||typeof b.action!=="string")throw Error();
      if(b.action==="gift"){b.photo=cleanFixture(b.photo,"photo");b.proof=cleanFixture(b.proof,"proof");}
      if(b.action==="receipt")b.replacement=cleanFixture(b.replacement,"replacement");
    }catch{fail(res,400,"請使用指定的合成圖片");return true;}
    const boot=b.action==="create"||b.action==="join";
    if(boot){
      if((b.action==="create")!==seat.host){fail(res,403,"席位身分不符");return true;}
      if(seat.booting){fail(res,409,"配對中");return true;}
      if(b.action==="join"&&(!room||room!==b.room)){fail(res,403,"房號不符");return true;}
      if(seat.session){b.action="view";delete b.known_revision;}else{seat.booting=true;b.name=seat.name;}
    }else if(!seat.session){fail(res,403,"請先加入彩排");return true;}
    if(seat.session)b.room=room;
    try{
      const headers={"content-type":"application/json"};
      if(seat.session)headers["x-game-session"]=seat.session;
      const out=await edge(new Request("http://127.0.0.1:"+port+"/functions/v1/plate-game",{method:"POST",headers,body:JSON.stringify(b)}));
      const data=await out.json();
      if(out.ok&&data.session){seat.session=data.session;delete data.session;if(seat.host)room=data.room;}
      res.writeHead(out.status,{"content-type":"application/json"});res.end(JSON.stringify(data));return true;
    }finally{if(boot)seat.booting=false;}
  };
}
