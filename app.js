const endpoint=window.PLATE_API || "/api";
const eventLabel=window.PLATE_RELEASE===true?"活動":"彩排";
const inviteURL=new URL(location.href);
const invite=inviteURL.searchParams.get("room");
const dollInvite=Boolean(invite&&inviteURL.searchParams.get("dolls")==="1"&&/^[0-9A-F]{6}$/i.test(invite));
const roomInput = document.querySelector("#room-code");
const card = document.querySelector(".entry-card");
const hint = document.querySelector("#entry-hint");
const host = document.createElement("button");
host.textContent = "主持人開房";
host.className = "host-entry";
if(!invite || !window.PLATE_PUBLISHABLE_KEY)card.append(host);
roomInput.value = new URL(location.href).searchParams.get("room") || sessionStorage.room || "";
let state, busy = false, signature = "", sound = false;
const statusLine = document.createElement("p");
card.after(statusLine);
statusLine.setAttribute("role","status");
const sidekick=document.createElement("aside");
sidekick.className="doll-sidekick";sidekick.hidden=true;sidekick.setAttribute("aria-label","你的公仔小助理");
statusLine.after(sidekick);
function el(tag, text, parent=card) {
  const node = document.createElement(tag);
  node.textContent = text;
  parent.append(node);
  return node;
}
async function api(action, extra={}, quiet=false, hostPass="") {
  const targetRound=state?.round?.id;
  if(action==="view" && (busy||preparingPhoto))return;
  while(busy)await new Promise(resolve=>setTimeout(resolve,25));
  busy = true;
  try {
    const headers={"Content-Type":"application/json"};
    if(window.PLATE_PUBLISHABLE_KEY)headers.apikey=window.PLATE_PUBLISHABLE_KEY;
    if(hostPass)headers["x-host-pass"]=hostPass;
    const room=state?.room || roomInput.value.trim().toUpperCase();
    if(action==="claim_avatar")headers["x-game-session"]=dollKey(room);
    else if(window.PLATE_API && room===sessionStorage.room && !["create","join"].includes(action) && sessionStorage.plateSession)
      headers["x-game-session"]=sessionStorage.plateSession;
    const body=JSON.stringify({room,known_revision:action==="view"?state?.revision:undefined,known_media:state?.round?.media_versions,round_id:targetRound,action,...extra});
    const uploading=Boolean(extra.upload_id);
    let res,data;
    for(let attempt=0;;attempt++){
      const controller=new AbortController();
      const timeout=uploading?setTimeout(()=>controller.abort(),18000):null;
      try{
        res=await fetch(endpoint,{method:"POST",headers,body,signal:controller.signal});
        if(uploading && res.status!==409 && (res.status===408||res.status===429||res.status>=500))throw Error("上傳暫時失敗");
        data=await res.json();
        if(!res.ok)throw Object.assign(Error(data.error),{permanent:true});
        break;
      }catch(e){
        if(!uploading||e.permanent||attempt>=2)throw e;
        statusLine.textContent="連線中斷，正在自動重試照片上傳…";
        await new Promise(resolve=>setTimeout(resolve,700*2**attempt));
      }finally{clearTimeout(timeout);}
    }
    if(statusLine.dataset.network==="true"){statusLine.textContent="";delete statusLine.dataset.network;}
    if(data.unchanged || (quiet && invite && data.room!==invite))return;
    if(data.revealVersion!==4)throw Error("房間版本不同，請使用原本的活動入口");
    if(data.session){sessionStorage.plateSession=data.session;delete data.session;}
    const previousRound=state?.round;
    if(data.round&&!previousRound&&statusLine.textContent.startsWith("✓ 禮物已登記"))statusLine.textContent="";
    if(data.round?.media_versions && previousRound){
      for(const field of ["photo","receipt"]){
        const version=data.round.media_versions[field];
        if(version && !Object.hasOwn(data.round,field) && previousRound.media_versions?.[field]===version){
          data.round[field]=previousRound[field];
        }
      }
    }
    state = data;
    if(action==="gift")history.replaceState(null,"",location.pathname+location.search+"#lobby");
    if(sound && previousRound && data.round?.id===previousRound.id && data.round.stage>previousRound.stage)playChime(data.round.stage);
    sessionStorage.room = data.room;
    if(action!=="view")statusLine.textContent = action==="gift"?"✓ 禮物已登記，等主持人開局！":action==="receipt"?"✓ 遮蔽版購買證明已公開。":"";
    if (JSON.stringify(data) !== signature) {
      signature = JSON.stringify(data);
      render();
    }
  } catch (e) {
    if(dollInvite && action==="view" && e.message==="請重新加入"){
      sessionStorage.removeItem("room");sessionStorage.removeItem("plateSession");
      state=undefined;document.body.classList.remove("in-game");void readDollShelf(false);
    }
    if(!quiet){statusLine.dataset.network=String(!e.permanent);statusLine.textContent=navigator.onLine?(e.message||"連線失敗，請重試"):"已離線，請連線後重送";}
  }
  finally { busy=false; }
}
function button(label, fn, parent=card) {
  const b = el("button",label,parent);
  b.onclick = async()=>{try {await fn();} catch(e){statusLine.textContent=e.message;}};
  return b;
}
let audioContext;
function playChime(stage){
  if(!audioContext || audioContext.state!=="running")return;
  const start=audioContext.currentTime;
  for(const [index,note] of [523.25,stage===4?783.99:659.25].entries()){
    const tone=audioContext.createOscillator(),volume=audioContext.createGain(),t=start+index*.11;
    tone.frequency.value=note;
    volume.gain.setValueAtTime(.001,t);volume.gain.exponentialRampToValueAtTime(.055,t+.012);
    volume.gain.exponentialRampToValueAtTime(.001,t+.2);
    tone.connect(volume);volume.connect(audioContext.destination);tone.start(t);tone.stop(t+.21);
    tone.onended=()=>{tone.disconnect();volume.disconnect();};
  }
}
const photoFields=new Map();
function input(label,type,parent=card) {
  const wrap=el("label",label,parent);
  if(type!=="file"){
    const node=el("input","",wrap);
    node.type=type;
    return node;
  }
  let fields=photoFields.get(label);
  if(!fields){
    const node=document.createElement("input");
    node.type="file";node.accept=PlatePhoto.accept;
    const camera=document.createElement("input");
    camera.type="file";camera.accept=node.accept;camera.setAttribute("capture","environment");camera.hidden=true;
    camera.onchange=()=>{if(camera.files.length)node.files=camera.files;};
    fields={node,camera};photoFields.set(label,fields);
  }
  wrap.append(fields.node);
  card.append(fields.camera);
  button("拍攝"+label,()=>fields.camera.click()).className="camera-choice";
  return fields.node;
}
let preparingPhoto=false;
async function sendPhotos(action,fields,photos){
  if(preparingPhoto)return;
  preparingPhoto=true;
  try{
    statusLine.textContent="正在轉換照片，請保留這個畫面…";
    const extra={...fields,upload_id:crypto.randomUUID()};
    for(const [field,file,kind] of photos) extra[field]=await PlatePhoto.base64(file,kind);
    statusLine.textContent="正在上傳照片…";
    await api(action,extra);
  }finally{preparingPhoto=false;}
}
const nameField=input("你的名字","text",document.querySelector("#entry-fields"));
nameField.setAttribute("aria-label","玩家名字");
nameField.maxLength=24;
nameField.placeholder="讓球友認得你～";
const joinBtn=document.querySelector("#join-btn");
joinBtn.onclick=()=>{
  if(!roomInput.value.trim()){hint.textContent="先填房號～";roomInput.focus();return;}
  if(!nameField.value.trim()){hint.textContent="先寫個名字～";nameField.focus();return;}
  return api("join",{name:nameField.value});
};
for(const field of [nameField,roomInput])field.addEventListener("keydown",ev=>{
  if(ev.key==="Enter"&&!ev.isComposing&&ev.keyCode!==229){ev.preventDefault();joinBtn.click();}
});
const scanned=Boolean(window.PLATE_PUBLISHABLE_KEY&&invite&&/^[0-9A-Z]{6}$/i.test(invite));
if(scanned){
  document.body.classList.add("scanned-entry");
  roomInput.hidden=true;document.querySelector('label[for="room-code"]').hidden=true;
  document.querySelector(".invite-badge").hidden=false;
}
const hostPassInput=window.PLATE_PUBLISHABLE_KEY && !invite?input("主持開房通行證","password"):null;
if(hostPassInput){
  hostPassInput.autocomplete="off";
  hostPassInput.parentElement.hidden=true;
}
const openRoom=(mode)=>{
  if(hostPassInput && !hostPassInput.value){
    hostPassInput.parentElement.hidden=false;
    hostPassInput.focus();
    return;
  }
  const pass=hostPassInput?.value || "";
  if(hostPassInput)hostPassInput.value="";
  return api("create",mode?{join_mode:mode}:{},false,pass);
};
host.onclick=()=>openRoom();
if(!invite){
  const dollHost=button("開啟公仔彩排房",()=>openRoom("avatar_demo"));
  dollHost.className="host-entry doll-host";
}
hint.textContent="";
let formKey="",liveKey="";
const chapters=["guess","guesses","price","rank","result"];
function navigateChapter(id){
  history.pushState({requestedChapter:id,roundId:state?.round?.id??null},"",location.pathname+location.search+"#"+id);
  render();window.scrollTo(0,0);
}
window.addEventListener("popstate",()=>{if(state)render();});

function showGiftTag(r,who,previous){
  const title=el("h2","",card);title.className="tag-title";title.setAttribute("aria-label","替禮物掛價牌");
  for(const character of "替禮物掛價牌")el("span",character,title).setAttribute("aria-hidden","true");
  const flight=el("span","",card);flight.className="tag-flight";flight.setAttribute("aria-hidden","true");
  flight.innerHTML='<svg viewBox="0 0 120 44" fill="none"><path d="M4 36Q40 4 82 18" stroke="#fff1ca" stroke-width="2.4" stroke-linecap="round" stroke-dasharray="4 5"/><g transform="translate(99 23) rotate(33)"><path d="M-7 9L-14-12Q-9-18-5-16Q0-19 4-16Q9-17 12-11L7 9Z" fill="#ffe9b9" stroke="#fff7da" stroke-width="1.2"/><path d="M-4 8L-8-15M1 8L0-16M5 8L7-15" stroke="#d79359" stroke-width="1.15"/><path d="M-7 7L7 7L6 12L-6 12Z" fill="#ba3650"/><path d="M-6 12L6 12L5 15Q0 20-5 15Z" fill="#fff4d3"/></g></svg>';
  const scene=el("div","",card);scene.className="gift-scene";
  const photo=el("img","",scene);photo.src=r.photo;photo.alt="本回合的禮物照片";photo.className="tag-gift-photo";
  for(const animal of ["zaizai","chow"]){
    const sticker=el("img","",scene);sticker.src="art/peek-"+animal+".webp";sticker.alt="";
    sticker.className="tag-sticker "+animal;sticker.setAttribute("aria-hidden","true");
  }
  if(r.guessClosed || who===r.owner || r.submitted.includes(who)){
    const note=el("p",who===r.owner?"這是你的禮物，等大家掛好價牌。":r.submitted.includes(who)?"價牌掛好了，等主持揭曉。":"猜價已關閉，等主持揭曉。");
    note.className="tag-wait";return;
  }
  const form=el("form","",card);form.className="tag-form";
  const bow=el("img","",form);bow.className="tag-bow";bow.alt="";bow.src="art/gift-bow.webp";bow.setAttribute("aria-hidden","true");
  const tag=el("label","我的猜價",form);tag.className="paper-tag";
  const row=el("span","",tag);row.className="tag-amount";
  el("span","NT$",row);
  const price=el("input","",row);price.type="text";price.inputMode="numeric";price.pattern="[0-9]+";price.required=true;price.placeholder="輸入金額";price.setAttribute("aria-label","我的猜價");
  price.autocomplete="off";
  if(previous){price.value=previous.field.value;if(previous.focus)price.focus({preventScroll:true});}
  const submit=el("button","我猜這個價！",form);submit.type="submit";
  form.onsubmit=async e=>{
    e.preventDefault();if(submit.disabled)return;
    submit.disabled=true;
    try{await api("guess",{price:Number(price.value)});}finally{submit.disabled=false;}
  };
}
function render(){
  const {who,players,round:r,room}=state;
  const isHost=who==="host";
  const live=r?chapters[r.stage]:isHost||players[who]?.ready||!state.open?"lobby":"gift";
  const scope=[room,who,r?.id||"",live].join("/");
  let screen=location.hash.slice(1);
  const allowed=new Set([live]);
  if(isHost)allowed.add("console");
  if(!r && !isHost && players[who]?.ready && state.open)allowed.add("gift");
  // A saved URL may still name the previous live stage after a disconnect.
  // Keep a past reveal only when someone deliberately chose to review it.
  if(r && r.stage>0 && history.state?.roundId===r.id && history.state?.requestedChapter===screen)
    for(let i=1;i<r.stage;i++)allowed.add(chapters[i]);
  if(isHost && r?.stage===4)allowed.add("gifts");
  if((liveKey && liveKey!==scope)||!allowed.has(screen)){
    screen=live;history.replaceState(null,"",location.pathname+location.search+"#"+live);
  }
  const key=scope+"/"+screen;
  if(liveKey!==scope)window.scrollTo(0,0);
  liveKey=scope;
  const keepDollPanel=key===formKey&&card.querySelector("[data-doll-panel]")?.open;
  const fields=new Map();
  if(key===formKey)for(const label of card.querySelectorAll("label")){
    const field=label.querySelector("input");
    if(field)fields.set(label.firstChild.textContent,{field,focus:document.activeElement===field});
  }
  if(key!==formKey)photoFields.clear();
  formKey=key;
  document.body.classList.add("in-game");
  card.after(statusLine);
  card.replaceChildren();
  card.dataset.chapter=screen;
  const name=id=>players[id]?.name || id;
  card.dataset.role=isHost?"host":"player";
  renderSidekick(isHost,screen,r);
  if(!isHost && screen==="guess"){
    showGiftTag(r,who,fields.get("我的猜價"));
    return;
  }
  el("h2",isHost?"主持平板":({gift:"登記你的禮物",lobby:"球友集合",guess:"替禮物掛價牌",price:"揭曉實付",guesses:"大家的猜價",rank:"揭曉得主",result:"盤子王揭曉"}[screen]));
  el("p",eventLabel+"房號 "+room+"　"+(state.paused?"休息一下":"派對進行中"));
  const audioToggle=button(sound?"音效開啟":"音效關閉",async()=>{
    if(!sound){audioContext??=new AudioContext();await audioContext.resume();playChime(1);}
    sound=!sound;render();
  });
  audioToggle.setAttribute("aria-pressed",String(sound));
  if(isHost && screen!=="console")button("主持工具",()=>navigateChapter("console"));
  if(screen==="console")button("返回本局",()=>navigateChapter(live));
  if(isHost && screen==="console"){
    button(state.paused?"繼續":"暫停",()=>api(state.paused?"resume":"pause"));
    if(!r) button(state.open?"關閉登記":"開放登記",()=>api(state.open?"close":"open"));
  }
  if(isHost && (screen==="console"||(!r && screen==="lobby"))){
    const link=new URL(location.pathname,location.origin);
    link.searchParams.set("room",room);
    if(state.avatarMode)link.searchParams.set("dolls","1");
    const qr=el("img","");qr.alt=eventLabel+"加入碼";qr.className="join-qr";
    if(window.qrcode){
      const code=qrcode(0,"M");code.addData(link.href);code.make();qr.src=code.createDataURL(5,20);
    }else qr.src="/join-qr?room="+room;
    const inviteLink=el("a","開啟玩家加入頁");inviteLink.href=link.href;
    el("p","讓球友掃碼入場～");
  }
  if(!r && !isHost && players[who]?.ready && screen==="lobby"){
    el("h3","🎄 遊戲大廳");
    const waiting=el("p","禮物已登記，可在開局前重新送出修正。");
    waiting.before(statusLine);
    el("p",state.paused?"中場休息一下～":"等主持人開局，這頁會自動更新。");
    if(state.open)button("修改禮物資料",()=>{statusLine.textContent="";navigateChapter("gift");});
  } else if(screen==="gift"){
    el("p","各可選 30 MB 內的照片，系統自動轉檔與壓縮。").className="hint";
    const price=input("實付金額","number"),gift=input("禮物照片","file"),proof=input("私人購買證明","file");
    const register=button("登記禮物",async()=>{
      register.disabled=true;
      try {await sendPhotos("gift",{price:price.value===""?null:Number(price.value)},[["photo",gift.files[0],"gift"],["proof",proof.files[0],"proof"]]);}
      finally{register.disabled=false;}
    });
    register.after(statusLine);
    if(players[who]?.ready)button("返回遊戲大廳",()=>{statusLine.textContent="";navigateChapter("lobby");});
  }
  if(isHost && ((!r && screen==="lobby") || screen==="gifts")){
    if(screen==="gifts")button("返回本局",()=>navigateChapter(live));
    for(const {id,risky} of state.order || Object.keys(players).map(id=>({id}))) {
      const p=players[id];
      if(risky)el("p",p.name+" 的禮物可能留下自己配自己的末局，可先選其他禮物。");
      if(!state.awards[id])button((p.ready?"選禮物・":"待登記・")+p.name,()=>api("start",{id}));
    }
  }
  if(r && chapters.includes(screen) && screen!==live){
    if(screen==="rank")el("h3",r.winner?"得獎者・"+name(r.winner):"最接近・"+r.closest.map(name).join("、"));
    if(screen==="price")el("h3","實付 "+r.price+" 元");
    if(screen==="guesses")for(const [id,v] of Object.entries(r.guesses))el("p",name(id)+" 猜 "+v+" 元");
    button("返回本局",()=>navigateChapter(live));
  }
  let hostStage=null;
  if(r && screen===live){
    const stage=el("p",["現在・猜幾元？","① 大家的猜價","② 實付揭曉","③ 誰猜得最準？","④ 盤子飛不飛？"][r.stage]);
    stage.className="round-stage";stage.dataset.stage=String(r.stage);if(isHost)hostStage=stage;
    el("h3",name(r.owner)+" 的禮物");if(r.stage===0){const giftPhoto=el("img","");giftPhoto.src=r.photo;giftPhoto.alt=name(r.owner)+" 的禮物照片";giftPhoto.className="round-photo";}
    const exceptions=isHost?document.createElement("details"):null;
    if(exceptions){
      el("summary","例外處理",exceptions);
      if(r.stage<4 && !r.winner)exceptions.append(button("暫略這份禮物",()=>api("skip_round")));
      if(r.winner)exceptions.append(button("撤銷本回合結算",()=>api("undo")));
    }
    if(r.stage===0){
      el("p",(r.guessClosed?"猜價已關閉・":"")+"已猜 "+r.submitted.length+" 人");
      if(isHost){
        const waiting=Object.keys(players).filter(id=>id!==r.owner&&!r.submitted.includes(id));
        el("p",waiting.length?"尚未提交・"+waiting.map(name).join("、"):"本局猜價已全數收到");
        if(!r.guessClosed)for(const id of r.submitted)exceptions.append(button("解鎖・"+name(id),()=>api("unlock",{id})));
        if(!r.guessClosed)button("關閉猜價",()=>api("close_guesses"));
        if(r.guessClosed)button("亮出所有猜價",()=>api("guesses"));
      }
    }
    if(r.stage===1){
      for(const [id,v] of Object.entries(r.guesses))el("p",name(id)+" 猜 "+v+" 元");
      if(isHost)button("揭曉實付",()=>api("price"));
    }
    if(r.stage===2)el("h3","實付 "+r.price+" 元").className="price-flip";
    if(isHost && [2,3].includes(r.stage) && !r.winner){
      const revised=input("修正已揭曉實付","number",exceptions);
      exceptions.append(button("確認修正實付",()=>api("correct",{price:revised.value===""?null:Number(revised.value)})));
    }
    if(r.stage===2 && isHost)button("揭曉最接近人選",()=>api("rank"));
    if(r.stage===3){
      if(!r.winner)el("p",r.closest.length>1?"猜拳決勝・"+r.closest.map(name).join("、"):r.closest.length?"最接近・"+name(r.closest[0]):"沒有符合資格且能完成剩餘配對的人選");
      if(!r.winner && r.blocked?.length)el("p","配對衝突："+r.blocked.map(name).join("、")+" 仍是最接近的合格者。頒給此人會留下只能領自己禮物的玩家。主持人可暫略此回合換順序，或明確手動指定其他合格者。");
      if(r.duel && !r.winner) {
        if(r.duel.victor)el("p","猜拳勝出・"+name(r.duel.victor));
        else {
          el("p","第 "+r.duel.turn+" 次猜拳・已出拳 "+r.duel.voted.length+" 人");
          if(r.duel.players.includes(who) && !r.duel.voted.includes(who))
            for(const hand of ["剪刀","石頭","布"])button(hand,()=>api("rps",{hand,turn:r.duel.turn}));
        }
      }
      if(r.stage===3 && r.winner) { el("h3","得獎者・"+name(r.winner)); if(isHost){button("揭曉平均與盤子王",()=>api("average"));} }
      if(isHost && r.stage===3 && !r.winner) for(const id of r.feasible){
        const manual=!r.closest.includes(id) || (r.duel && r.duel.victor!==id);
        const awardButton=button((manual?"手動指定・":"確認得獎・")+name(id),()=>{
          if(!manual || confirm("確定由主持人手動指定 "+name(id)+" 得獎？"))return api("award",{id,manual:!!manual});
        });
        if(manual)exceptions.append(awardButton);
      }
    }
    if(r.stage===4){
      el("h3","得獎者・"+name(r.winner));const displayAverage=r.average===null?"沒有有效猜價":"平均 NT$"+new Intl.NumberFormat("zh-TW",{maximumFractionDigits:2}).format(r.average);const result=el("h3",displayAverage+"・"+(r.king?"盤子王登場！":"安全下莊～"));result.className="reveal-result";
      if(r.king){el("p","請戴上粉紅色盤子，準備迎接盤子羽球賽！");const art=el("img","");art.src="art/party-reveal.webp";art.alt="仔仔戴上淺粉紅龍鳳盤";art.className="winner-art";}
      if(isHost){if(state.order?.length)button("選下一份禮物",()=>navigateChapter("gifts"));}
      if(who===r.owner){
        const file=input("另選已遮蔽收據","file");
        button("確認公開遮蔽版本",()=>sendPhotos("receipt",{confirm:true},[["replacement",file.files[0],"proof"]]));
      }
      if(r.receipt)el("img","").src=r.receipt;
    }
    if(exceptions && exceptions.childElementCount>1)card.append(exceptions);
  }
  if(r && screen===live && r.stage>=2)button(["","","回看猜價","回看實付","回看得主"][r.stage],()=>navigateChapter(chapters[r.stage-1])).classList.add("stage-review");
  if(isHost && screen==="console"){
    if(state.avatarSeats){
      const seats=el("details","");seats.dataset.dollPanel="";seats.open=Boolean(keepDollPanel);el("summary","公仔席位",seats);
      const taken=state.avatarSeats.filter(slot=>slot.taken);
      el("p",taken.length+"／"+state.avatarSeats.length+" 隻已領取",seats);
      for(const slot of taken){
        const line=el("p",slot.name,seats);
        if(slot.releasable)button("解除・"+slot.name,()=>{
          if(confirm("確定解除 "+slot.name+" 的公仔席位？"))return api("release_avatar",{id:slot.id});
        },line);
      }
    }
    const details=el("details","");el("summary","操作紀錄",details);
    for(const l of state.log)el("p",(l.at?new Date(l.at).toLocaleTimeString("zh-TW")+"　":"")+(l.actor==="host"?"主持人":name(l.actor))+"・"+({pause:"暫停",resume:"繼續",open:"開放",close:"關閉",close_guesses:"關閉猜價",open_guesses:"開放猜價",gift:"登記禮物",start:"開局",guess:"提交猜價",unlock:"解鎖",release_avatar:"解除公仔席位",price:"揭曉實付",guesses:"亮出猜價",rank:"公布最近人選",average:"揭曉平均",skip_round:"暫略禮物",rps:"出拳",correct:"修正實付",reopen:"重新開放猜價",award:"頒獎",undo:"撤銷",receipt:"公開遮蔽收據"}[l.action])+(l.action==="award"&&l.id?"・"+name(l.id)+(l.manual?"（手動指定）":""):l.action==="release_avatar"&&l.id?"・"+(state.avatarSeats?.find(slot=>slot.id===l.id)?.name??l.id):""),details);
  }
  if(hostStage){
    const next=Array.from(card.children).slice(Array.from(card.children).indexOf(hostStage)+1);
    const columns=el("div","",card);columns.className="host-columns";
    const overview=el("section","",columns);overview.className="host-overview";overview.setAttribute("aria-label","本幕資訊");
    const actions=el("section","",columns);actions.className="host-actions";actions.setAttribute("aria-label","主持操作");
    overview.append(hostStage);
    const controls=next.filter(node=>node.tagName==="BUTTON"||node.tagName==="DETAILS");
    for(const node of next.filter(node=>!controls.includes(node)))overview.append(node);
    const title=el("h3","下一步",actions);title.className="host-next";
    for(const node of controls)actions.append(node);
    const main=actions.querySelector(":scope > button:not(.stage-review)");
    if(main)main.classList.add("host-primary");
    else title.after(el("p",r.stage===4?"這場禮物分完了。":r.duel&&!r.duel.victor?"等球友出拳，再確認得主。":"請查看本幕資訊與例外處理。",actions));
  }
  for(const label of card.querySelectorAll("label")){
    const previous=fields.get(label.firstChild.textContent);
    if(previous){const current=label.querySelector("input");if(current.type!=="file")current.value=previous.field.value;if(previous.focus)current.focus({preventScroll:true});}
  }
}
function dollKey(room){
  const key="plateDollKey:"+room;
  let value=sessionStorage.getItem(key);
  if(!value){value=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,"0")).join("");sessionStorage.setItem(key,value);}
  return value;
}
function dollArtwork(parent,id,variant){
  if(!/^doll(?:[1-9]|1[0-6])$/.test(id))return null;
  const face=el("img","",parent);face.src="art/dolls/"+id+".webp";face.alt="";
  face.className="doll-art "+variant;face.width=176;face.height=190;
  face.decoding="async";return face;
}
function renderSidekick(isHost,screen,r){
  const avatar=state?.myAvatar;
  const name=state?.players[state.who]?.name;
  sidekick.hidden=isHost||!/^doll(?:[1-9]|1[0-6])$/.test(avatar??"")||!name;
  if(sidekick.hidden)return;
  const sentence=({
    gift:"把你的禮物和收據放好就行～",
    lobby:"準備好啦，等主持人開局！",
    guess:r?.owner===state.who?"這是你的禮物，先看球友怎麼猜。":r?.submitted.includes(state.who)?"價牌掛好啦，等揭曉！":"想個價格，掛到吊牌上。",
    guesses:"一起看看大家的猜價！",
    price:"實付金額翻開啦！",
    rank:"看看禮物要送給誰～",
    result:"這一輪完成，等下一份禮物！"
  })[screen];
  if(!sentence){sidekick.hidden=true;return;}
  const current=[avatar,name,sentence].join("/");
  if(sidekick.dataset.reply===current)return;
  sidekick.dataset.reply=current;sidekick.replaceChildren();
  const icon=el("span","",sidekick);icon.setAttribute("aria-hidden","true");dollArtwork(icon,avatar,"companion");
  const bubble=el("p","",sidekick);el("strong",name,bubble);
  el("span",sentence,bubble);
}
function renderDollShelf(data){
  document.body.classList.add("doll-shelf");sidekick.hidden=true;
  card.replaceChildren();card.dataset.chapter="dolls";delete card.dataset.role;
  const banner=el("p","公仔彩排・示意圖",card);banner.className="doll-banner";
  const heading=el("h2","找找你的公仔！",card);heading.className="doll-heading";
  el("p",data.open?"點有你暱稱的那一隻。":"這場暫時不能入場。",card).className="doll-intro";
  const grid=el("div","",card);grid.className="doll-grid";
  function choose(slot,index){
    grid.hidden=true;
    const confirmation=el("div","",card);confirmation.className="doll-confirm";
    const icon=el("span","",confirmation);icon.setAttribute("aria-hidden","true");dollArtwork(icon,slot.id,"confirm");
    el("h3","你是「"+slot.name+"」嗎？",confirmation);
    const confirmBtn=button("選這隻，進派對！",async()=>{
      confirmBtn.disabled=true;await api("claim_avatar",{avatar_id:slot.id});
      if(!state){confirmation.remove();await readDollShelf(false);}
    },confirmation);
    confirmBtn.className="doll-claim";
    button("返回重選",()=>{confirmation.remove();grid.hidden=false;grid.querySelectorAll("button")[index]?.focus();},confirmation);
    confirmation.querySelector("h3").tabIndex=-1;confirmation.querySelector("h3").focus();
  }
  for(const [index,slot] of data.avatars.entries()){
    const cell=button("",()=>choose(slot,index),grid);cell.className="doll-choice";cell.dataset.slot=slot.id;
    const face=el("span","",cell);face.setAttribute("aria-hidden","true");dollArtwork(face,slot.id,"shelf");
    el("strong",slot.name,cell);
    cell.disabled=slot.taken||!data.open;
    if(slot.taken)el("small","已領取",cell);
  }
}
let shelfLoading=false;
async function readDollShelf(clear=true){
  if(shelfLoading)return;shelfLoading=true;
  if(clear)statusLine.textContent="";
  try{
    const room=invite.toUpperCase();
    const headers={"Content-Type":"application/json","x-game-session":dollKey(room)};
    if(window.PLATE_PUBLISHABLE_KEY)headers.apikey=window.PLATE_PUBLISHABLE_KEY;
    const response=await fetch(endpoint,{method:"POST",headers,body:JSON.stringify({action:"avatar_list",room})});
    const result=await response.json();
    if(!response.ok||!result.avatars?.length)throw Error(result.error||"這一房沒有公仔席位");
    if(result.mine && !state){await api("claim_avatar",{avatar_id:result.mine});if(state)return;}
    renderDollShelf(result);
  }catch(e){
    document.body.classList.add("doll-shelf");
    card.replaceChildren();card.dataset.chapter="dolls";delete card.dataset.role;
    el("h2","暫時找不到公仔",card);
    button("再試一次",()=>readDollShelf(),card);
    statusLine.textContent=e.message||"連線失敗，請重試";
  }finally{shelfLoading=false;}
}
const hasSavedRoom=()=>Boolean(sessionStorage.room && (!invite || invite===sessionStorage.room));
if(hasSavedRoom())api("view");
else if(dollInvite)void readDollShelf();
else if(invite && window.PLATE_API==="/functions/v1/plate-game")api("view",{},true);
setInterval(()=>{if(!document.hidden && (state || (hasSavedRoom() && statusLine.dataset.network==="true")))api("view");},1500);
window.addEventListener("offline",()=>{statusLine.dataset.network="true";statusLine.textContent="已離線，請連線後重送";});
window.addEventListener("online",()=>api("view"));
