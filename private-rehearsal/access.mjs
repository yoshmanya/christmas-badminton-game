import {apply,project,room,RuleError,requireFourActs} from "../supabase/functions/plate-game/engine.mjs";

const fields={
  create:[],join:[],view:[],gift:["price"],start:["id"],guess:["round_id","price"],
  close_guesses:["round_id"],open_guesses:["round_id"],unlock:["round_id","id"],price:["round_id"],guesses:["round_id"],rank:["round_id"],award:["round_id","id","manual"],
  average:["round_id"],undo:["round_id"],receipt:["round_id","confirm"],pause:[],resume:[],open:[],close:[],
  skip_round:["round_id"],correct:["round_id","price"],reopen:["round_id"],rps:["round_id","turn","hand"]
};
const fixtures={photo:"fixture:wrapped-gift",original:"fixture:private-original",proofDigest:"original"};
function valid(b,media){
  if(!b||Array.isArray(b)||typeof b.action!=="string"||!Object.hasOwn(fields,b.action))return false;
  if(!Object.keys(b).every(k=>k==="action"||(fields[b.action].includes(k)||media?.accepts(b,k))))return false;
  return fields[b.action].every(k=>{
    if(k==="manual")return b.manual===undefined||typeof b.manual==="boolean";
    if(k==="confirm")return b.confirm===true;
    if(k==="price")return [450,480,500,520,550,700].includes(b.price);
    if(k==="id")return typeof b.id==="string"&&/^P\d{3}$/.test(b.id);
    if(k==="round_id")return typeof b.round_id==="string"&&/^[0-9a-f-]{36}$/.test(b.round_id);
    if(k==="turn")return Number.isSafeInteger(b.turn)&&b.turn>0;
    return ["石頭","剪刀","布"].includes(b.hand);
  });
}
async function smallBody(req,limit){
  const reader=req.body?.getReader();
  if(!reader)return null;
  const chunks=[];let size=0;
  for(;;){const {done,value}=await reader.read();if(done)break;
    size+=value.length;if(size>limit){await reader.cancel();return null;}chunks.push(value);}
  try{return JSON.parse(await new Blob(chunks).text());}catch{return null;}
}
const reply=(status,body={})=>Response.json(body,{status,headers:{"cache-control":"no-store"}});
export function privateApi(rpc,media){
  return async req=>{
    if(req.method!=="POST"||new URL(req.url).search)return reply(403);
    const key=req.headers.get("x-rehearsal-pass");
    if(!key||!/^[0-9a-f]{64}$/.test(key))return reply(403);
    const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(key));
    const hash=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
    try{
      let snap=await rpc(hash,"admit");
      if(snap.status!==200)return reply(snap.status);
      const b=await smallBody(req,media?8192:1024);if(!valid(b,media))return reply(400);
      let stored=false;
      for(let i=0;i<32;i++){
        const {actor,game,revision}=snap;
        let g=game;
        if(b.action==="create"){
          if(actor!=="host")return reply(403);
          if(g)return reply(409);
          g=room("120800");
        }else{
          if(!g)return reply(409);
          requireFourActs(g);
          if(b.action==="join"){
            if(actor==="host"||!g.open||g.paused||g.started)return reply(403);
            g.players[actor]??={name:"彩排球友 "+actor.slice(1)};
          }else{
            if(actor!=="host"&&!Object.hasOwn(g.players,actor))return reply(403);
            const object=media?media.describe(actor,b):(b.action==="gift"?fixtures:{digest:"redacted",replacement:"fixture:approved-redaction"});
            apply(g,actor,b,object);
            if(media&&!stored&&(b.action==="gift"||b.action==="receipt")){await media.put(actor,b);stored=true;}
          }
        }
        if(b.action!=="view"){
          const write=await rpc(hash,"commit",revision,g);
          if(write.status===409){
            snap=await rpc(hash,"reload");
            if(snap.status!==200)return reply(snap.status);
            continue;
          }
          if(write.status!==200)return reply(write.status);
        }
        // Archived, synthetic-only rehearsal verifier. The event handler never enables this.
        const view=project(g,actor,{legacyRehearsalReceipt:true});
        return reply(200,media?await media.render(view):view);
      }
      return reply(409);
    }catch(err){return reply(err instanceof RuleError?400:503);}
  };
}
