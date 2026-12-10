import {room,apply,project,requireFourActs,uploadAllowed,requireRule,RuleError,avatarList,claimAvatar} from "./engine.mjs";
const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),n=>n.toString(16).padStart(2,"0")).join("");
const fresh=()=>crypto.randomUUID().replaceAll("-","")+crypto.randomUUID().replaceAll("-","");
const GIFT_MAX=500000, PROOF_MAX=2000000;
function bytes(s,max){
  requireRule(typeof s==="string"&&s.length<=4*Math.ceil(max/3)&&s.length>0,"處理後圖片超過上傳大小限制");
  let decoded;try{decoded=Uint8Array.from(atob(s),c=>c.charCodeAt(0));}catch{throw new RuleError("無效圖片");}
  requireRule(decoded.length<=max,"處理後圖片超過上傳大小限制");
  return decoded;
}
function binary64(data){
  let s="";for(let i=0;i<data.length;i+=8192)s+=String.fromCharCode(...data.subarray(i,i+8192));return btoa(s);
}
export function handler({store,origin,image,authorizeCreate,authorizeApp}){
  return async req=>{
    const headers={"Cache-Control":"no-store","Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"content-type,x-game-session,x-host-pass,apikey,authorization","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"};
    const reply=(v,status=200)=>Response.json(v,{status,headers});
    try{
      if(req.headers.has("origin")&&req.headers.get("origin")!==origin)return reply({error:"來源不符"},403);
      if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
      if(authorizeApp && !authorizeApp(req.headers.get("apikey")))return reply({error:"入口設定有誤"},401);
      if(req.method!=="POST")return reply({error:"請使用 POST"},405);
      const reader=req.body?.getReader();requireRule(reader,"缺少資料");
      const chunks=[];let size=0;
      for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>3500000){await reader.cancel();return reply({error:"圖片過大"},413);}chunks.push(value);}
      const b=JSON.parse(await new Blob(chunks).text());
      requireRule(b&&typeof b==="object","格式錯誤");
      if(b.action==="create" && authorizeCreate && !authorizeCreate(req.headers.get("x-host-pass")))return reply({error:"主持開房通行證無效"},403);
      const isNew=["create","join","claim_avatar"].includes(b.action);
      const listOnly=b.action==="avatar_list";
      const session=["create","join"].includes(b.action)?fresh():req.headers.get("x-game-session");
      const validSession=typeof session==="string"&&/^[0-9a-f]{64}$/.test(session);
      requireRule(validSession||listOnly,"請重新加入");
      const token=validSession?await hash(new TextEncoder().encode(session)):null;
      const code=b.action==="create"?fresh().slice(0,6).toUpperCase():b.room;
      requireRule(typeof code==="string"&&/^[0-9A-F]{6}$/.test(code),"無效房號");
      let media=null;
      const uploading=["gift","receipt"].includes(b.action);
      const uploadId=b.upload_id;
      requireRule(uploadId===undefined||uploading&&typeof uploadId==="string"&&/^[a-f0-9-]{36}$/.test(uploadId),"無效上傳識別碼");
      const fingerprint=uploadId?await hash(new TextEncoder().encode(JSON.stringify(b))):null;
      for(let attempt=0;attempt<32;attempt++){
        const snapshot=b.action==="create"?null:await store.read(code);
        requireRule(snapshot||b.action==="create","找不到房間");
        const g=snapshot?.state??room(code,b.join_mode);
        requireFourActs(g);
        let who=token?g.tokens[token]:undefined, replay=false;
        if(listOnly)return reply({avatars:avatarList(g),mine:who?g.players[who]?.avatar??null:null,open:g.open&&!g.started&&!g.paused});
        if(b.action==="create"){who="host";g.tokens[token]=who;}
        else if(b.action==="join"){
          requireRule(!g.avatars,"這一房要選自己的公仔");
          requireRule(g.open&&!g.started&&!g.paused&&typeof b.name==="string"&&b.name.trim().length>0&&b.name.trim().length<=24,"目前無法加入");
          who=crypto.randomUUID();g.players[who]={name:b.name.trim()};g.tokens[token]=who;
        }else if(b.action==="claim_avatar"){
          if(who){requireRule(g.players[who]?.avatar===b.avatar_id,"這個分頁已經選了另一隻公仔");replay=true;}
          else {who=claimAvatar(g,b.avatar_id);g.tokens[token]=who;}
        }else{
          requireRule(who,"請重新加入");
          if(b.action==="view"&&b.known_revision===snapshot.revision)return reply({unchanged:true});
          if(uploading && uploadId && g.players[who]?.uploadOps?.[b.action]?.id===uploadId){
            requireRule(g.players[who].uploadOps[b.action].fingerprint===fingerprint,"重試內容已改變，請重新上傳");
            replay=true;
          }
          if(uploading&&!replay){
            uploadAllowed(g,who,b);
            if(!media){
              const put=async(kind,data,mime)=>{const id=uploadId?uploadId+"-"+await hash(data):crypto.randomUUID();const key=[code,who,kind,id].join("/");await store.put(key,data,mime);return key;};
              if(b.action==="gift"){
                const raw=bytes(b.proof,PROOF_MAX), proof=await image(raw,"proof"), photo=await image(bytes(b.photo,GIFT_MAX),"gift");
                requireRule(Number.isSafeInteger(b.price)&&b.price>=0&&b.price<=10000000,"請填有效實付");
                const proofDigest=await hash(proof.clean);
                requireRule(proofDigest!==await hash(photo.clean),"禮物照需與購買證明分開");
                media={photo:await put("gift",photo.clean,"image/jpeg"),original:await put("original",raw,proof.mime),proofDigest};
              }else{
                const clean=(await image(bytes(b.replacement,PROOF_MAX),"proof")).clean, digest=await hash(clean);
                requireRule(digest!==g.players[who].proofDigest,"請另選已遮蔽版本");
                media={replacement:await put("redacted",clean,"image/jpeg"),digest};
              }
            }
          }
          if(!replay){
            apply(g,who,b,media??{});
            if(uploading&&uploadId)(g.players[who].uploadOps??={})[b.action]={id:uploadId,fingerprint};
          }
        }
        if(b.action!=="view"&&!replay&&!await store.commit(code,snapshot?.revision??-1,g)){
          if(b.action==="create")return reply({error:"房號碰撞，請再開一次"},409);
          await new Promise(resolve=>setTimeout(resolve,5+Math.random()*Math.min(160,10*(attempt+1))));
          continue;
        }
        const output=project(g,who);
        output.revision=b.action==="view"||replay?snapshot.revision:(snapshot?.revision??-1)+1;
        if(output.round){
          for(const field of ["photo","receipt"]){
            const path=output.round[field];
            if(path){
              const kind=field==="photo"?"gift":"redacted";
              requireRule(path.startsWith(code+"/"+output.round.owner+"/"+kind+"/"),"圖片類別不符");
              const version=(await hash(new TextEncoder().encode(path))).slice(0,32);
              (output.round.media_versions??={})[field]=version;
              if(b.known_media?.[field]===version)delete output.round[field];
              else output.round[field]="data:image/jpeg;base64,"+binary64(await store.get(path));
            }
          }
        }
        if(isNew)output.session=session;
        return reply(output);
      }
      return reply({error:"其他裝置剛更新，請重整後重試"},409);
    }catch(e){if(e instanceof RuleError||e instanceof SyntaxError)return reply({error:e instanceof RuleError?e.message:"格式錯誤"},400);return reply({error:"服務暫時無法完成，請重新整理核對結果"},503);}
  };
}
