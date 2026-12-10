import test from "node:test";
import assert from "node:assert/strict";
import {priceVerdict,apply,project,room} from "../supabase/functions/plate-game/engine.mjs";

test("Only paying more than the guesses makes the giver Plate King",()=>{
  assert.deepEqual(priceVerdict(500,[500,480,520,300]),{average:450,king:true});
  assert.deepEqual(priceVerdict(500,[500,480,520]),{average:500,king:false});
  assert.deepEqual(priceVerdict(500,[500,480,520,700]),{average:550,king:false});
});
test("Verdict uses the unrounded mean and ignores the absence of submissions",()=>{
  assert.deepEqual(priceVerdict(500,[499,500,500]),{average:1499/3,king:true});
  assert.deepEqual(priceVerdict(500,[500,500,501]),{average:1501/3,king:false});
  assert.deepEqual(priceVerdict(500,[]),{average:null,king:false});
});

test("The host can freeze guesses before any reveal",()=>{
  const g=room("ABC123");
  g.players={a:{name:"主人",price:500},b:{name:"球友",price:300},c:{name:"球友二",price:800}};
  apply(g,"host",{action:"start",id:"a"});
  const act=(who,action,extra={})=>apply(g,who,{action,round_id:g.round.id,...extra});
  act("b","guess",{price:450});
  assert.throws(()=>act("b","close_guesses"));
  act("host","close_guesses");
  assert.throws(()=>act("c","guess",{price:500}));
  for(const who of ["host","a","b","c"]){
    const r=project(g,who).round;
    assert.equal(r.stage,0);
    assert.equal(r.guessClosed,true);
    assert.deepEqual(r.submitted,["b"]);
    assert(!Object.hasOwn(r,"price"));
  }
  for(const action of ["open_guesses","reopen","unlock","price","rank","average"])
    assert.throws(()=>act("host",action,{id:"b"}));
  act("host","guesses");assert.throws(()=>act("host","reopen"));
  act("host","price");act("host","rank");act("host","correct",{price:490});
  assert.equal(project(g,"c").round.stage,3);
  assert.deepEqual(project(g,"c").round.guesses,{b:450});
  assert.throws(()=>act("host","reopen"));
});
