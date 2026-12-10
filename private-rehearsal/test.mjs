import assert from "node:assert/strict";
import {randomBytes,createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
import {PGlite} from "../rehearsal/node_modules/@electric-sql/pglite/dist/index.js";
import {privateApi} from "./access.mjs";

const db=new PGlite();
const sql=name=>readFile(new URL(name,import.meta.url),"utf8");
await db.exec("create role anon; create role authenticated; create role service_role;");
await db.exec(await sql("install.sql"));
const keys=Array.from({length:17},()=>randomBytes(32).toString("hex"));
const hash=key=>createHash("sha256").update(key).digest("hex");
const actors=["host",...keys.slice(1).map((_,i)=>"P"+String(i+1).padStart(3,"0"))];
async function rpc(h,op,rev=null,state=null){
  const q=await db.query("select public.plate_trial_1208_access($1,$2,$3,$4) answer",[h,op,rev,state===null?null:JSON.stringify(state)]);
  return q.rows[0].answer;
}
const api=privateApi(rpc);
async function call(key,b,status=200){
  const r=await api(new Request("http://localhost/private",{method:"POST",headers:key?{"x-rehearsal-pass":key}:{},body:JSON.stringify(b)}));
  assert.equal(r.status,status,b.action);return r.json();
}
try{
  await call(null,{action:"create"},403);
  await call(keys[0],{action:"create"},403);
  for(let i=0;i<keys.length;i++)await db.query("insert into plate_trial_1208.passes(digest,actor) values($1,$2)",[hash(keys[i]),actors[i]]);
  await call(keys[0],{action:"create"},403);
  await db.exec("update plate_trial_1208.control set enabled=true;");
  await call(randomBytes(32).toString("hex"),{action:"view"},403);
  await call(keys[1],{action:"create"},403);
  await call(keys[0],{action:"create"});
  await call(keys[0],{action:"create"},409);
  await Promise.all(keys.slice(1).map(k=>call(k,{action:"join"})));
  await call(keys[1],{action:"gift",price:500,photo:"synthetic-disallowed-input"},400);
  await Promise.all(keys.slice(1).map(k=>call(k,{action:"gift",price:500})));
  const g=await call(keys[0],{action:"start",id:actors[1]});
  const round_id=g.round.id;
  const act=(i,action,extra={},status=200)=>call(keys[i],{action,round_id,...extra},status);
  await act(1,"receipt",{confirm:true},400);
  await Promise.all(keys.slice(2).map((_,j)=>act(j+2,"guess",{price:j===0?500:550})));
  const views=await Promise.all(keys.map(k=>call(k,{action:"view"})));
  for(const v of views){assert.equal(v.round.submitted.length,15);assert.equal(v.round.price,undefined);assert.equal(v.round.guesses,undefined);assert.ok(!JSON.stringify(v).includes("private-original"));}
  await act(0,"close_guesses");await act(0,"guesses");await act(0,"price");await act(0,"rank");await act(0,"award",{id:actors[2]});
  await act(0,"award",{id:actors[2]},400);await act(0,"average");
  assert.equal((await act(1,"receipt",{confirm:true})).round.receipt,"fixture:approved-redaction");
  await act(0,"undo");
  assert.equal((await call(keys[2],{action:"view"})).round.receipt,undefined);
  await db.query("update plate_trial_1208.passes set minute_at=clock_timestamp(),minute_used=59 where actor='P016'");
  await call(keys[16],{action:"view"});await call(keys[16],{action:"view"},429);
  await db.exec("update plate_trial_1208.passes set used=600 where actor='host'");
  await call(keys[0],{action:"view"},429);
  const snap=await rpc(hash(keys[2]),"admit");
  await db.exec(await sql("close.sql"));
  assert.equal((await rpc(hash(keys[2]),"commit",snap.revision,snap.game)).status,403);
  await call(keys[2],{action:"view"},403);
  await db.exec("update plate_trial_1208.control set enabled=true,expires=clock_timestamp()-interval '1 second'");
  await call(keys[1],{action:"view"},403);
  const privileges=await db.query("select has_function_privilege('anon','public.plate_trial_1208_access(text,text,bigint,jsonb)','execute') a,has_schema_privilege('authenticated','plate_trial_1208','usage') b");
  assert.deepEqual(privileges.rows[0],{a:false,b:false});
  await db.exec(await sql("remove.sql"));
  await call(keys[1],{action:"view"},503);
  assert.equal((await db.query("select to_regnamespace('plate_trial_1208') n")).rows[0].n,null);
  console.log("PASS 16 players + host; concurrent joins/gifts/guesses; masked views; consent; default deny; role limits; rate/total limits; expiry; in-flight commit denied after closure; cleanup");
}finally{await db.close();}
