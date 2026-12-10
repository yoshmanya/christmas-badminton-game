import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import * as engine from "../supabase/functions/plate-game/engine.mjs";

const source=await readFile(new URL("./adapter.js",import.meta.url),"utf8");
const request=Function("room","apply","project","window",source+"\nreturn soloRequest;")(
  engine.room,engine.apply,engine.project,{sessionStorage:{getItem:()=>null,setItem:()=>{}}}
);
let id;
async function send(action,extra={}){
  const response=await request(null,{body:JSON.stringify({action,round_id:id,...extra})});
  assert.equal(response.status,200);
  return (await response.json()).round;
}
id=(await send("join")).id;
await send("guess",{price:500});
const fields=[["guesses"],["price"],["closest","feasible","blocked","winner"],["average","king"]];
for(let stage=0;stage<=4;stage++){
  const round=stage?await send("next",{stage:stage-1}):await send("view");
  assert.equal(round.stage,stage);
  assert.equal(Object.hasOwn(round,"receipt"),false);
  for(const [i,keys] of fields.entries())
    for(const key of keys)assert.equal(Object.hasOwn(round,key),i<stage,key+" at stage "+stage);
}
console.log("PASS local player projection field gates for stages 0–4");
