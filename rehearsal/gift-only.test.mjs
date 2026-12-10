import test from "node:test";
import assert from "node:assert/strict";
import {handler} from "../supabase/functions/plate-game/handler.mjs";
import {project,room} from "../supabase/functions/plate-game/engine.mjs";

test("Activity registers only gift photos and completes four reveals without receipts",async()=>{
  const rooms=new Map(); const files=new Map();
  const store={
    read:async code=>rooms.has(code)?structuredClone(rooms.get(code)):null,
    commit:async(code,revision,state)=>{
      if((rooms.get(code)?.revision??-1)!==revision)return false;
      rooms.set(code,{revision:revision+1,state:structuredClone(state)});return true;
    },
    put:async(path,data)=>{files.set(path,data);},
    get:async path=>files.get(path),
  };
  const call=handler({store,origin:"https://play.example.test",image:async(bytes,kind)=>{
    assert.equal(kind,"gift");return {clean:bytes};
  }});
  const jpg=Buffer.from([255,216,255,217]).toString("base64");
  async function req(body,session=null,expected=200){
    const response=await call(new Request("https://api.example.test",{method:"POST",headers:session?{"x-game-session":session}:{},body:JSON.stringify(body)}));
    const out=await response.json();assert.equal(response.status,expected,JSON.stringify(out));return out;
  }
  const host=await req({action:"create"});const code=host.room;
  const owner=await req({room:code,action:"join",name:"甲"});
  const guest=await req({room:code,action:"join",name:"乙"});
  await req({room:code,action:"gift",price:500,photo:jpg,proof:jpg},owner.session,400);
  assert.equal(files.size,0);
  await req({room:code,action:"gift",price:500,photo:jpg},owner.session);
  await req({room:code,action:"gift",price:450,photo:jpg},guest.session);
  assert.equal(files.size,2);
  assert.ok([...files.keys()].every(p=>p.split("/")[2]==="gift"));
  const start=await req({room:code,action:"start",id:owner.who},host.session);
  const round_id=start.round.id;
  const act=(action,extra={},session=host.session,expected=200)=>req({room:code,round_id,action,...extra},session,expected);
  await act("guess",{price:480},guest.session);
  assert.equal(Object.hasOwn((await act("view",{},guest.session)).round,"price"),false);
  await act("close_guesses");await act("guesses");await act("price");await act("rank");
  await act("award",{id:guest.who});await act("average");
  const r1=(await act("view",{},guest.session)).round;
  assert.equal(r1.average,480);assert.equal(r1.king,true);assert.equal(r1.winner,guest.who);
  await act("receipt",{confirm:true,replacement:jpg},owner.session,400);
  assert.equal(files.size,2);assert.equal(Object.hasOwn(r1,"receipt"),false);
});
test("A historic receipt is never projected in event mode",()=>{
  const g=room("AA1234");
  g.players={owner:{name:"甲",price:500,photo:"gift",original:"private-original"}};
  g.round={id:"r",owner:"owner",stage:4,guesses:{guest:500},receipt:"historic-private"};
  for(const actor of ["owner","guest","host"]){
    const payload=project(g,actor);assert.equal(payload.round.king,false);
    assert.equal(Object.hasOwn(payload.round,"receipt"),false);
    assert.ok(!JSON.stringify(payload).includes("private"));
  }
  assert.equal(g.round.receipt,"historic-private","legacy objects are not altered");
});
