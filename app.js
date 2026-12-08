const roomInput = document.querySelector("#room-code");
const card = document.querySelector(".entry-card");
const hint = document.querySelector("#entry-hint");
const host = document.createElement("button");
host.textContent = "主持人開房";
card.append(host);
roomInput.value = new URL(location.href).searchParams.get("room") || sessionStorage.room || "";
let state, busy = false, signature = "", sound = false;
const statusLine = document.createElement("p");
card.after(statusLine);
statusLine.setAttribute("role","status");
function el(tag, text, parent=card) {
  const node = document.createElement(tag);
  node.textContent = text;
  parent.append(node);
  return node;
}
async function api(action, extra={}) {
  if (busy) return;
  busy = true;
  try {
    const res = await fetch("/api",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({room:state?.room || roomInput.value.trim().toUpperCase(),round_id:state?.round?.id,action,...extra})});
    const data = await res.json();
    if (!res.ok) throw Error(data.error);
    state = data;
    sessionStorage.room = data.room;
    statusLine.textContent = "";
    if (JSON.stringify(data) !== signature) {
      signature = JSON.stringify(data);
      render();
    }
  } catch (e) { statusLine.textContent = navigator.onLine ? (e.message || "連線失敗，請重試") : "已離線，請連線後重送"; }
  finally { busy=false; }
}
function button(label, fn) {
  const b = el("button",label);
  b.onclick = async()=>{try {await fn();} catch(e){statusLine.textContent=e.message;}};
  return b;
}
function input(label,type) {
  const wrap=el("label",label);
  const node=el("input","",wrap);
  node.type=type;
  if(type==="file") node.accept="image/jpeg,image/png,image/webp";
  return node;
}
function photo(file) {
  return new Promise((resolve,reject)=>{
    if(!file || file.size>1500000) return reject(Error("請選擇 1.5 MB 以內圖片"));
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result.split(",")[1]);
    reader.onerror=()=>reject(Error("無法讀取圖片"));
    reader.readAsDataURL(file);
  });
}
const nameField=input("玩家名字","text");
document.querySelector("#join-btn").onclick=()=>api("join",{name:nameField.value});
host.onclick=()=>api("create");
hint.textContent="隔離彩排・輸入代碼加入";
function render(){
  card.replaceChildren();
  const {who,players,round:r,room}=state;
  const isHost=who==="host";
  const name=id=>players[id]?.name || id;
  el("h2",isHost?"主持平板":"玩家・"+name(who));
  el("p","彩排房號 "+room+"　"+(state.paused?"已暫停":"進行中"));
  button(sound?"音效開啟":"音效關閉",()=>{
    sound=!sound;
    if(sound){const ctx=new AudioContext(),osc=ctx.createOscillator(),gain=ctx.createGain();gain.gain.value=.05;osc.connect(gain);gain.connect(ctx.destination);osc.start();osc.stop(ctx.currentTime+.12);osc.onended=()=>ctx.close();}
    render();
  });
  if(isHost){
    button(state.paused?"繼續":"暫停",()=>api(state.paused?"resume":"pause"));
    if(!r) button(state.open?"關閉登記":"開放登記",()=>api(state.open?"close":"open"));
    const qr=el("img",""); qr.src="/join-qr?room="+room; qr.alt="本機彩排加入碼"; qr.style.maxWidth="10rem";
    el("p","本機彩排加入連結 "+location.origin+"/?room="+room);
  }
  if(!r && !isHost && state.open){
    const price=input("實付金額","number"),gift=input("禮物照片","file"),proof=input("私人購買證明","file");
    button("登記禮物",async()=>api("gift",{price:price.value===""?null:Number(price.value),photo:await photo(gift.files[0]),proof:await photo(proof.files[0])}));
  }
  if(isHost && (!r || r.stage===3)){
    for(const [id,p] of Object.entries(players)) {
      if(!state.awards[id])button((p.ready?"選禮物・":"待登記・")+p.name,()=>api("start",{id}));
    }
  }
  if(r){
    el("h3",name(r.owner)+" 的禮物");el("img","").src=r.photo;
    if(isHost && r.stage<3 && !r.winner)button("暫略這份禮物",()=>api("skip_round"));
    if(r.stage===0){
      el("p","已猜 "+r.submitted.length+" 人");
      if(isHost){
        for(const id of r.submitted) button("解鎖・"+name(id),()=>api("unlock",{id}));
        button("結束猜價並揭曉實付",()=>api("price"));
      } else if(who!==r.owner && !r.submitted.includes(who)){
        const price=input("我的猜價","number");button("提交猜價",()=>api("guess",{price:price.value===""?null:Number(price.value)}));
      }
    }
    if(r.stage>=1)el("h3","實付 "+r.price+" 元");
    if(isHost && [1,2].includes(r.stage) && !r.winner){
      const revised=input("修正已揭曉實付","number");
      button("確認修正實付",()=>api("correct",{price:revised.value===""?null:Number(revised.value)}));
      button("重新開放猜價",()=>api("reopen"));
    }
    if(r.stage===1 && isHost)button("揭曉猜價",()=>api("guesses"));
    if(r.stage>=2){
      for(const [id,v] of Object.entries(r.guesses))el("p",name(id)+" 猜 "+v+" 元");
      el("p",r.closest.length>1?"猜拳決勝・"+r.closest.map(name).join("、"):r.closest.length?"最接近・"+name(r.closest[0]):"沒有符合資格且能完成剩餘配對的人選");
      if(r.duel && !r.winner) {
        if(r.duel.victor)el("p","猜拳勝出・"+name(r.duel.victor));
        else {
          el("p","第 "+r.duel.turn+" 次猜拳・已出拳 "+r.duel.voted.length+" 人");
          if(r.duel.players.includes(who) && !r.duel.voted.includes(who))
            for(const hand of ["剪刀","石頭","布"])button(hand,()=>api("rps",{hand,turn:r.duel.turn}));
        }
      }
      if(r.stage===2 && r.winner) { el("h3","得獎者・"+name(r.winner)); if(isHost){button("揭曉平均與盤子王",()=>api("average"));button("撤銷本回合結算",()=>api("undo"));} }
      if(isHost && r.stage===2 && !r.winner) for(const id of r.feasible)button("確認得獎・"+name(id),()=>api("award",{id}));
    }
    if(r.stage===3){
      el("h3","得獎者・"+name(r.winner));const result=el("h3","平均 "+r.average+" 元・"+(r.king?"盤子王":"安全"));result.className="reveal-result";
      if(isHost)button("撤銷本回合結算",()=>api("undo"));
      if(who===r.owner){
        const file=input("另選已遮蔽收據","file");
        button("確認公開遮蔽版本",async()=>api("receipt",{confirm:true,replacement:await photo(file.files[0])}));
      }
      if(r.receipt)el("img","").src=r.receipt;
    }
  }
  if(isHost){
    const details=el("details","");el("summary","操作紀錄",details);
    for(const l of state.log)el("p",(l.actor==="host"?"主持人":name(l.actor))+"・"+({pause:"暫停",resume:"繼續",open:"開放",close:"關閉",gift:"登記禮物",start:"開局",guess:"提交猜價",unlock:"解鎖",price:"揭曉實付",guesses:"揭曉猜價",average:"揭曉平均",skip_round:"暫略禮物",rps:"出拳",correct:"修正實付",reopen:"重新開放猜價",award:"頒獎",undo:"撤銷",receipt:"公開遮蔽收據"}[l.action]),details);
  }
}
if(sessionStorage.room)api("view");
setInterval(()=>{if(state && !document.hidden)api("view");},1500);
window.addEventListener("offline",()=>{statusLine.textContent="已離線，請連線後重送";});
window.addEventListener("online",()=>api("view"));
