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
      for(const field of ["photo"]){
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
    if(action!=="view")statusLine.textContent = action==="gift"?"✓ 禮物已登記，等主持人開局！":"";
    if (JSON.stringify(data) !== signature) {
      signature = JSON.stringify(data);
      render();
    }
  } catch (e) {
    if(dollInvite && action==="view" && e.message==="請重新加入"){
      sessionStorage.removeItem("room");sessionStorage.removeItem("plateSession");
      state=undefined;syncAudioControls();document.body.classList.remove("in-game");void readDollShelf(false);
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
let audioContext,themeSource,themeGain,musicOn=false,themeLevel=null;
const themePlaylist=["audio/mirrorball-mistletoe.mp3","audio/snowglobe-shenanigans.mp3","audio/elves-in-the-pantry.mp3","audio/gingerbread-giggles.mp3"];
const themeFiles=new Map(); // Cache compressed bytes, not both full decoded tracks.
let themeRun=0,themeTrack=0;
const soundBar=document.createElement("aside");
soundBar.className="party-audio-controls";soundBar.hidden=true;
soundBar.setAttribute("aria-label","這台裝置的遊戲聲音");
document.querySelector(".shell").append(soundBar);
const musicToggle=button("背景音樂關閉",async()=>{
  musicToggle.disabled=true;
  try{
    if(musicOn){
      musicOn=false;
      ++themeRun;
      const source=themeSource;themeSource=null;
      fadeTheme();
      source?.stop(audioContext.currentTime+.16);
    }else{
      if(!await enableAudio())return;
      musicOn=true;
      const run=++themeRun;
      try{await playThemeTrack(0,run);}
      catch(e){if(run===themeRun){musicOn=false;throw e;}}
    }
  }finally{musicToggle.disabled=false;syncAudioControls();}
},soundBar);
const effectsToggle=button("音效關閉",async()=>{
  effectsToggle.disabled=true;
  try{
    if(!sound&&!await enableAudio())return;
    sound=!sound;
    if(sound)playChime(1);
  }finally{effectsToggle.disabled=false;syncAudioControls();}
},soundBar);
musicToggle.setAttribute("aria-label","背景音樂");
effectsToggle.setAttribute("aria-label","揭曉音效");
async function enableAudio(){
  const Ctx=window.AudioContext||window.webkitAudioContext;
  if(!Ctx){statusLine.textContent="這個瀏覽器不能播放遊戲聲音，不影響遊戲。";return false;}
  audioContext??=new Ctx();
  await audioContext.resume();
  if(audioContext.state!=="running"){statusLine.textContent="聲音尚未啟用，請再點一次。";return false;}
  return true;
}
function fadeTheme(){
  if(!themeGain)return;
  const reveal=(state?.round?.stage??0)>0;
  const target=(!musicOn||!state||document.hidden) ? 0 : (reveal||state.paused) ? .045 : .15;
  if(themeLevel===target)return;
  themeLevel=target;
  const now=audioContext.currentTime;
  themeGain.gain.cancelScheduledValues(now);
  themeGain.gain.setTargetAtTime(target,now,.055);
}
function syncAudioControls(){
  soundBar.hidden=!state;
  for(const [b,label,on] of [[musicToggle,"背景音樂",musicOn],[effectsToggle,"音效",sound]]){
    b.textContent=label+"："+(on?"開":"關");
    b.setAttribute("aria-pressed",String(on));
  }
  fadeTheme();
}
document.addEventListener("visibilitychange",fadeTheme);
function themeFile(index){
  if(!themeFiles.has(index)){
    const url=themePlaylist[index];
    const task=(async()=>{
      if(url.startsWith("data:audio/mpeg;base64,")){
        return Uint8Array.from(atob(url.slice(url.indexOf(",")+1)),ch=>ch.charCodeAt(0)).buffer;
      }
      const response=await fetch(url);
      if(!response.ok)throw new Error("背景音樂載入失敗，請再試一次。");
      return response.arrayBuffer();
    })().catch(()=>{themeFiles.delete(index);throw new Error("背景音樂載入失敗，請再試一次。");});
    themeFiles.set(index,task);
  }
  return themeFiles.get(index);
}
async function playThemeTrack(index,run){
  const bytes=await themeFile(index);
  if(run!==themeRun||!musicOn)return;
  let buffer;
  try{buffer=await audioContext.decodeAudioData(bytes.slice(0));}
  catch{themeFiles.delete(index);throw new Error("背景音樂無法播放，遊戲仍可繼續。");}
  if(run!==themeRun||!musicOn)return;
  const source=audioContext.createBufferSource(),gain=audioContext.createGain();
  source.buffer=buffer;gain.gain.value=0;
  source.connect(gain);gain.connect(audioContext.destination);
  const next=(index+1)%themePlaylist.length;
  source.onended=()=>{
    source.disconnect();gain.disconnect();
    if(themeSource!==source||run!==themeRun||!musicOn)return;
    themeSource=null;themeGain=null;
    void playThemeTrack(next,run).catch(e=>{
      if(run!==themeRun)return;
      musicOn=false;themeLevel=0;syncAudioControls();statusLine.textContent=e.message;
    });
  };
  source.start();
  themeSource=source;themeGain=gain;themeTrack=index;themeLevel=null;
  fadeTheme();
  void themeFile(next).catch(()=>{}); // Load ahead; retry if needed at transition.
}
// Only a deliberate tap on a game button gets a short tick. The local
// effects toggle controls both the tick and vibration where available.
document.addEventListener("click",event=>{
  if(!event.isTrusted||!sound||document.hidden)return;
  const control=event.target instanceof Element ? event.target.closest("button") : null;
  if(!control||control.disabled||soundBar.contains(control))return;
  navigator.vibrate?.(12);
  if(audioContext?.state!=="running")return;
  const tone=audioContext.createOscillator(),gain=audioContext.createGain(),t=audioContext.currentTime;
  tone.frequency.setValueAtTime(900,t);
  tone.frequency.exponentialRampToValueAtTime(680,t+.045);
  gain.gain.setValueAtTime(.0001,t);
  gain.gain.exponentialRampToValueAtTime(.024,t+.007);
  gain.gain.exponentialRampToValueAtTime(.0001,t+.055);
  tone.connect(gain);gain.connect(audioContext.destination);
  tone.onended=()=>{tone.disconnect();gain.disconnect();};
  tone.start(t);tone.stop(t+.06);
},true);
function playChime(stage){
  if(!audioContext || audioContext.state!=="running" || document.hidden)return;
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
    camera.onchange=()=>{if(camera.files.length){node.files=camera.files;node.dispatchEvent(new Event("change"));}};
    fields={node,camera};photoFields.set(label,fields);
  }
  wrap.append(fields.node);
  card.append(fields.camera);
  button("拍攝"+label,()=>fields.camera.click()).className="camera-choice";
  return fields.node;
}
function mountPhotoCheck(node,parent){
  const fields=photoFields.get("禮物照片");
  const panel=el("section","",parent);panel.className="photo-check";panel.hidden=true;
  function draw(){
    panel.replaceChildren();
    const file=node.files?.[0];panel.hidden=!file;
    if(!file)return;
    if(fields.selection?.file!==file)fields.selection={file,edges:[0,0,0,0]};
    const selection=fields.selection;
    el("h3","看看大家會看到什麼",panel);
    const msg=el("p","正在準備照片…",panel);msg.setAttribute("role","status");
    PlatePhoto.prepare(file,"gift").then(async blob=>{
      if(!panel.isConnected||fields.selection!==selection)return;
      const url=URL.createObjectURL(blob);
      const img=new Image();
      try{
        await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=reject;img.src=url;});
        if(!panel.isConnected||fields.selection!==selection)return;
        const cropBox=el("div","",panel);cropBox.className="photo-crop-frame";
        const cvs=el("canvas","",cropBox);cvs.setAttribute("aria-label","禮物照片預覽");
        const scale=Math.min(1,750/Math.max(img.naturalWidth,img.naturalHeight));
        cvs.width=Math.max(1,Math.round(img.naturalWidth*scale));
        cvs.height=Math.max(1,Math.round(img.naturalHeight*scale));
        const ctx=cvs.getContext("2d");
        const popup=el("details","",panel);el("summary","裁掉截圖的邊緣（選用）",popup);
        el("p","可以在照片上拖出要保留的範圍，也可用下方滑桿。",popup);
        const frame=el("div","",popup);frame.className="photo-edge-grid";
        const sliders=["左","上","右","下"].map((label,i)=>{
          const wrap=el("label",label+"側",frame);
          const input=el("input","",wrap);input.type="range";input.min="0";input.max="92";input.step="1";
          input.value=selection.edges[i];input.setAttribute("aria-label","裁切"+label+"側");
          input.oninput=()=>{selection.edges[i]=Math.max(0,Math.min(92-selection.edges[(i+2)%4],Number(input.value)));refresh();};
          return input;
        });
        button("保留整張",()=>{selection.edges.fill(0);refresh();},popup);
        function refresh(){
          const [l,t,r,b]=selection.edges, {width:w,height:h}=cvs;
          ctx.drawImage(img,0,0,w,h);
          if(l||t||r||b){
            ctx.fillStyle="rgba(12,24,19,.61)";
            ctx.fillRect(0,0,w,h*t/100);ctx.fillRect(0,h*(100-b)/100,w,h*b/100);
            ctx.fillRect(0,h*t/100,w*l/100,h*(100-t-b)/100);
            ctx.fillRect(w*(100-r)/100,h*t/100,w*r/100,h*(100-t-b)/100);
            ctx.strokeStyle="#ffdb89";ctx.lineWidth=Math.max(2,Math.round(w/160));
            ctx.strokeRect(w*l/100,h*t/100,w*(100-l-r)/100,h*(100-t-b)/100);
          }
          for(let i=0;i<4;i++)sliders[i].value=selection.edges[i];
          msg.textContent=l||t||r||b?"只會上傳亮色範圍。送出前請確認照片沒有價格。":"目前保留整張。送出前請確認照片沒有價格。";
        }
        const point=e=>{const rect=cvs.getBoundingClientRect();return [Math.max(0,Math.min(100,100*(e.clientX-rect.left)/rect.width)),Math.max(0,Math.min(100,100*(e.clientY-rect.top)/rect.height))];};
        let start=null, prior;
        popup.ontoggle=()=>{cvs.classList.toggle("crop-active",popup.open);};
        cvs.onpointerdown=e=>{if(!popup.open||!e.isPrimary)return;e.preventDefault();start=point(e);prior=[...selection.edges];cvs.setPointerCapture(e.pointerId);};
        cvs.onpointermove=e=>{
          if(!start||!cvs.hasPointerCapture(e.pointerId))return;
          const [x,y]=point(e),[sx,sy]=start;
          if(Math.abs(x-sx)<8||Math.abs(y-sy)<8)return;
          const edges=[Math.min(x,sx),Math.min(y,sy),100-Math.max(x,sx),100-Math.max(y,sy)].map(Math.round);
          edges[2]=Math.min(edges[2],92-edges[0]);edges[3]=Math.min(edges[3],92-edges[1]);
          selection.edges=edges;
          refresh();
        };
        cvs.onpointerup=e=>{if(!start)return;cvs.onpointermove(e);start=null;};
        cvs.onpointercancel=()=>{if(!start)return;selection.edges=prior;start=null;refresh();};
        if(selection.edges.some(x=>x>0))popup.open=true;
        refresh();
      }finally{URL.revokeObjectURL(url);}
    }).catch(e=>{if(panel.isConnected&&fields.selection===selection)msg.textContent=e.message||"讀不到這張照片，請重新選擇。";});
  }
  node.onchange=draw;draw();
  return ()=>node.files?.[0]&&fields.selection?.file===node.files[0]?[...fields.selection.edges]:null;
}
let preparingPhoto=false;
async function sendPhotos(action,fields,photos){
  if(preparingPhoto)return;
  preparingPhoto=true;
  try{
    statusLine.textContent="正在轉換照片，請保留這個畫面…";
    const extra={...fields,upload_id:crypto.randomUUID()};
    for(const [field,file,kind,edges] of photos) extra[field]=await PlatePhoto.base64(edges?.some(x=>x>0)?await PlatePhoto.crop(file,edges):file,kind);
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

let lobbyPhoto=null, lobbyWork=null;
function renderMyGiftPhoto(parent){
  if(!state?.myGiftVersion||state.who==="host"||!sessionStorage.plateSession)return;
  const {myGiftVersion:version,room,who}=state;
  const previewKey=[room,who,version].join("/");
  const row=el("figure","",parent);row.className="my-gift-preview";
  const photo=el("img","",row);photo.alt="我已登記的禮物照片";photo.hidden=true;
  const stateLabel=el("figcaption","讀取你的禮物照片…",row);
  const show=path=>{if(!row.isConnected)return;photo.src=path;photo.hidden=false;stateLabel.textContent="你的禮物照（開局前只有你看得到）";};
  if(lobbyPhoto?.key===previewKey){show(lobbyPhoto.url);return;}
  function load(){
    const headers={"Content-Type":"application/json","x-game-session":sessionStorage.plateSession};
    if(window.PLATE_PUBLISHABLE_KEY)headers.apikey=window.PLATE_PUBLISHABLE_KEY;
    if(lobbyWork?.key!==previewKey){
      const promise=(async()=>{
        const resp=await fetch(endpoint,{method:"POST",headers,body:JSON.stringify({room,action:"gift_preview"})});
        const data=await resp.json();
        if(!resp.ok||data.version!==version||typeof data.photo!=="string"||!data.photo.startsWith("data:image/jpeg;base64,"))throw Error("照片暫時無法預覽");
        if(state?.myGiftVersion===version&&state?.who===who&&state?.room===room)lobbyPhoto={key:previewKey,url:data.photo};
        return data.photo;
      })();
      lobbyWork={key:previewKey,promise};
      promise.then(()=>{if(lobbyWork?.promise===promise)lobbyWork=null;},()=>{if(lobbyWork?.promise===promise)lobbyWork=null;});
    }
    lobbyWork.promise.then(show,()=>{
      if(!row.isConnected)return;
      stateLabel.textContent="禮物照暫時讀不到，不影響已完成的登記。";
      button("重試照片預覽",()=>{stateLabel.textContent="讀取你的禮物照片…";load();},stateLabel);
    });
  }
  load();
}
function renderGiftOwner(parent,r){
  const ownerLabel=el("span","",parent);ownerLabel.className="round-owner-id";
  const portrait=el("span","",ownerLabel);portrait.setAttribute("aria-hidden","true");
  if(!dollArtwork(portrait,r.ownerAvatar,"companion"))portrait.remove();
  el("strong","禮物主人・"+(state.players[r.owner]?.name??"球友"),ownerLabel);
}
const stageAmount=new Intl.NumberFormat("zh-TW");
function revealTag(parent,nickname,amount){
  const tag=el("div","",parent);tag.className="hanging-price-tag";
  const art=el("img","",tag);art.src="art/reveal-tag.webp";art.alt="";
  const label=el("div","",tag);label.className="hanging-price-label";
  el("span",nickname,label);
  el("strong","$"+stageAmount.format(amount),label);
  return tag;
}
function showGuessTree(round,name){
  const section=el("section","");section.className="guess-tree-section";
  const headline=el("h2","猜價亮相！",section);headline.className="guess-tree-title";
  const guesses=Object.entries(round.guesses??{});
  el("p","實付先保密。"+(guesses.length?" "+guesses.length+" 張猜價吊牌":" 這輪沒有人提交猜價。"),section).className="guess-tree-caption";
  for(let start=0;start<guesses.length;start+=15)mountGuessTree(section,guesses.slice(start,start+15),name);
}
function mountGuessTree(section,guesses,name){
  const tree=el("ul","",section);tree.className="guess-tree";
  tree.setAttribute("aria-label","本回合猜價");
  if(guesses.length===1)tree.classList.add("guess-tree-solo");
  const capacity=[1,2,3,4,5];
  const heights=[14,31,48,65,82];
  // Keep a sparse set near the center; fill the whole tree for a full table.
  const centerRows=guesses.length<=3?[2]:guesses.length<=7?[2,3]:[4,3,2,1,0];
  const activeRows=[];let remaining=guesses.length;
  for(const i of centerRows){
    if(!remaining)break;
    const fit=Math.min(capacity[i],remaining);activeRows.push([i,fit]);remaining-=fit;
  }
  activeRows.sort(([a],[b])=>a-b);
  let index=0;
  for(const [row,fit] of activeRows)for(let col=0;col<fit;col++){
    const [id,amount]=guesses[index++];
    const item=el("li","",tree);
    item.style.left=(50+20*(col-(fit-1)/2))+"%";
    item.style.top=heights[row]+"%";
    revealTag(item,name(id),amount);
  }
}
function revealPanel(kind,title){
  const panel=el("section","");panel.className="act-panel act-"+kind;
  el("h2",title,panel).className="act-title";
  return panel;
}
function showPaid(r,name){
  const panel=revealPanel("paid","實付揭曉！");
  const tag=revealTag(panel,name(r.owner),r.price);
  tag.classList.add("paid-tag");tag.setAttribute("aria-hidden","true");
  el("h3","實付 "+stageAmount.format(r.price)+" 元",panel).className="paid-confirmation";
}
function showWinner(r,name){
  const panel=revealPanel("winner",r.winner?"禮物有新主人啦！":"誰猜得最準？");
  if(!r.winner){el("p","等得主確認後，再頒出這份禮物。",panel);return;}
  const stand=el("div","",panel);stand.className="winner-stand";
  // The confirmed winner, not the gift owner or this device's player.
  if(!dollArtwork(stand,r.winnerAvatar,"winner-doll")){
    const icon=el("span","🏆",stand);icon.className="winner-medal";icon.setAttribute("aria-hidden","true");
  }
  el("h3","得獎者・"+name(r.winner),panel).className="winner-name";
}
const meanAmount=new Intl.NumberFormat("zh-TW",{maximumFractionDigits:2});
function showJudgment(r,name){
  const values=Object.values(r.guesses??{});
  const hasGuesses=r.average!==null&&values.length>0;
  const panel=revealPanel("judgment",!hasGuesses?"本輪不判定":r.king?"盤子王登場！":"安全過關！");
  panel.dataset.verdict=hasGuesses?(r.king?"king":"safe"):"none";
  const machine=el("div","",panel);machine.className="party-register";
  const trim=el("div","",machine);trim.className="register-slot";trim.setAttribute("aria-hidden","true");
  const display=el("div","",machine);display.className="register-display";
  const formula=el("p",hasGuesses?"猜價合計 NT$"+stageAmount.format(values.reduce((a,b)=>a+b,0))+" ÷ "+values.length+" 人":"本輪沒有有效猜價",display);
  formula.className="register-formula";
  const summary=el("h3",hasGuesses?"平均 NT$"+meanAmount.format(r.average)+"・"+(r.king?"盤子王登場！":"安全過關！"):"未計算平均",display);
  summary.className="reveal-result";
  const keys=el("div","",machine);keys.className="register-keys";keys.setAttribute("aria-hidden","true");
  for(let k=0;k<8;k++)el("span","",keys);
  if(hasGuesses){
    const note=el("p","實付 NT$"+stageAmount.format(r.price)+"　",panel);note.className="register-note";
    if(r.winner)el("span","得獎者・"+name(r.winner),note);
    if(r.king){
      const plate=el("img","",panel);plate.src="art/party-reveal.webp";plate.alt="仔仔戴著粉紅龍鳳盤";plate.className="verdict-plate winner-art";
      el("p",name(r.owner)+"，請戴上粉紅色盤子，準備打羽球！",panel).className="verdict-badge";
    }else el("p","精打細算小天才",panel).className="verdict-badge";
  }
}
function showGiftTag(r,who,previous){
  const title=el("h2","",card);title.className="tag-title";title.setAttribute("aria-label","替禮物掛價牌");
  for(const character of "替禮物掛價牌")el("span",character,title).setAttribute("aria-hidden","true");
  const scene=el("div","",card);scene.className="gift-scene theatre-gift-scene";
  const scenery=el("img","",scene);scenery.alt="";scenery.src="art/gift-stage.webp";
  scenery.className="theatre-scenery";scenery.width=1448;scenery.height=1086;
  const photo=el("img","",scene);photo.src=r.photo;photo.alt="本回合的禮物照片";photo.className="tag-gift-photo";
  renderGiftOwner(scene,r);
  if(r.guessClosed || who===r.owner || r.submitted.includes(who)){
    const note=el("p",who===r.owner?"這是你的禮物，等大家掛好價牌。":r.submitted.includes(who)?"價牌掛好了，等主持揭曉。":"猜價已關閉，等主持揭曉。");
    note.className="tag-wait";if(!sidekick.hidden)note.after(sidekick);return;
  }
  const form=el("form","",card);form.className="tag-form";
  const bow=el("img","",form);bow.className="tag-bow";bow.alt="";bow.src="art/gift-bow.webp";bow.setAttribute("aria-hidden","true");
  const tag=el("label","我的猜價",form);tag.className="paper-tag";
  const row=el("span","",tag);row.className="tag-amount";
  el("span","NT$",row);
  const price=el("input","",row);price.type="text";price.inputMode="numeric";price.pattern="[0-9]+";price.required=true;price.placeholder="輸入金額";price.setAttribute("aria-label","我的猜價");
  price.autocomplete="off";
  if(previous){price.value=previous.field.value;if(previous.focus)price.focus({preventScroll:true});}
  if(!sidekick.hidden)form.append(sidekick);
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
  card.classList.remove("illustrated-doll-card");
  const keepDollPanel=key===formKey&&card.querySelector("[data-doll-panel]")?.open;
  const fields=new Map();
  if(key===formKey)for(const label of card.querySelectorAll("label")){
    const field=label.querySelector("input");
    if(field)fields.set(label.firstChild.textContent,{field,focus:document.activeElement===field});
  }
  if(key!==formKey)photoFields.clear();
  formKey=key;
  document.body.classList.add("in-game");
  card.after(statusLine);statusLine.after(sidekick);
  card.replaceChildren();
  card.dataset.chapter=screen;
  const name=id=>players[id]?.name || id;
  card.dataset.role=isHost?"host":"player";
  renderSidekick(isHost,screen,r);
  syncAudioControls();
  if(!isHost && screen==="guess"){
    showGiftTag(r,who,fields.get("我的猜價"));
    return;
  }
  el("h2",isHost?"主持平板":({gift:"登記你的禮物",lobby:"球友集合",guess:"替禮物掛價牌",price:"揭曉實付",guesses:"大家的猜價",rank:"揭曉得主",result:"盤子王揭曉"}[screen]));
  el("p",eventLabel+"房號 "+room+"　"+(state.paused?"休息一下":"派對進行中"));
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
    const browserHint=el("p","");
    browserHint.className="hint join-browser-hint";
    el("span","Android 建議用 Chrome，支援的手機可短震。",browserHint);
    el("span","iPhone 用 Safari 即可，有點按聲、不震動。",browserHint);
    qr.setAttribute("aria-describedby","join-browser-hint");
    browserHint.id="join-browser-hint";
  }
  if(!r && !isHost && players[who]?.ready && screen==="lobby"){
    el("h3","🎄 遊戲大廳");
    const waiting=el("p","禮物已登記，可在開局前重新送出修正。");
    waiting.before(statusLine);
    renderMyGiftPhoto(card);
    el("p",state.paused?"中場休息一下～":"等主持人開局，這頁會自動更新。");
    if(state.open)button("修改禮物資料",()=>{statusLine.textContent="";navigateChapter("gift");});
  } else if(screen==="gift"){
    el("p","可選 30 MB 內的照片，系統自動轉檔與壓縮。").className="hint";
    const price=input("實付金額","number"),gift=input("禮物照片","file");
    const selectedCrop=mountPhotoCheck(gift,card);
    const register=button("登記禮物",async()=>{
      register.disabled=true;
      try {await sendPhotos("gift",{price:price.value===""?null:Number(price.value)},[["photo",gift.files[0],"gift",selectedCrop()]]);}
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
    if(screen==="rank")showWinner(r,name);
    if(screen==="price")showPaid(r,name);
    if(screen==="guesses")showGuessTree(r,name);
    button("返回本局",()=>navigateChapter(live));
  }
  let hostStage=null;
  if(r && screen===live){
    const stage=el("p",["現在・猜幾元？","① 大家的猜價","② 實付揭曉","③ 誰猜得最準？","④ 盤子飛不飛？"][r.stage]);
    stage.className="round-stage";stage.dataset.stage=String(r.stage);if(isHost)hostStage=stage;
    el("h3",name(r.owner)+" 的禮物");if(r.stage===0){const giftPhoto=el("img","");giftPhoto.src=r.photo;giftPhoto.alt=name(r.owner)+" 的禮物照片";giftPhoto.className="round-photo";renderGiftOwner(card,r);}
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
      showGuessTree(r,name);
      if(isHost)button("揭曉實付",()=>api("price"));
    }
    if(r.stage===2)showPaid(r,name);
    if(isHost && [2,3].includes(r.stage) && !r.winner){
      const revised=input("修正已揭曉實付","number",exceptions);
      exceptions.append(button("確認修正實付",()=>api("correct",{price:revised.value===""?null:Number(revised.value)})));
    }
    if(r.stage===2 && isHost)button("揭曉最接近人選",()=>api("rank"));
    if(r.stage===3){
      showWinner(r,name);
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
      if(r.winner && isHost)button("揭曉平均與盤子王",()=>api("average"));
      if(isHost && r.stage===3 && !r.winner) for(const id of r.feasible){
        const manual=!r.closest.includes(id) || (r.duel && r.duel.victor!==id);
        const awardButton=button((manual?"手動指定・":"確認得獎・")+name(id),()=>{
          if(!manual || confirm("確定由主持人手動指定 "+name(id)+" 得獎？"))return api("award",{id,manual:!!manual});
        });
        if(manual)exceptions.append(awardButton);
      }
    }
    if(r.stage===4){
      showJudgment(r,name);
      if(isHost){if(state.order?.length)button("選下一份禮物",()=>navigateChapter("gifts"));}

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
    for(const l of state.log)el("p",(l.at?new Date(l.at).toLocaleTimeString("zh-TW")+"　":"")+(l.actor==="host"?"主持人":name(l.actor))+"・"+({pause:"暫停",resume:"繼續",open:"開放",close:"關閉",close_guesses:"關閉猜價",open_guesses:"開放猜價",gift:"登記禮物",start:"開局",guess:"提交猜價",unlock:"解鎖",release_avatar:"解除公仔席位",price:"揭曉實付",guesses:"亮出猜價",rank:"公布最近人選",average:"揭曉平均",skip_round:"暫略禮物",rps:"出拳",correct:"修正實付",reopen:"重新開放猜價",award:"頒獎",undo:"撤銷"}[l.action])+(l.action==="award"&&l.id?"・"+name(l.id)+(l.manual?"（手動指定）":""):l.action==="release_avatar"&&l.id?"・"+(state.avatarSeats?.find(slot=>slot.id===l.id)?.name??l.id):""),details);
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
let portraitRender=0;
function dollArtwork(parent,id,variant){
  if(!/^doll(?:[1-9]|1[0-6])$/.test(id))return null;
  if(id==="doll6"&&variant!=="shelf"){
    const avatar=el("img","",parent);avatar.src="art/dolls/portrait06-approved.png";
    avatar.alt="";avatar.className="doll-art "+variant;avatar.dataset.portrait=id;return avatar;
  }
  const i=Number(id.slice(4))-1;
  const cols=[68,354,625,904,1220,88,361,627,897,1219];
  const widths=[259,259,277,301,250,254,236,268,307,228];
  if(i>=cols.length)return null;
  const ns="http://www.w3.org/2000/svg";
  const face=document.createElementNS(ns,"svg");
  face.setAttribute("class","doll-art "+variant);face.setAttribute("aria-hidden","true");
  face.dataset.portrait=id;
  const shelfFrames=[
    [72,16,248,316],[359,59,251,274],[627,44,271,319],
    [908,37,295,312],[1228,19,222,334],[95,486,240,343],
    [365,485,230,301],[634,510,255,291],[901,505,305,328],[1227,490,223,333]
  ];
  const frame=variant==="shelf"?shelfFrames[i]:[cols[i],i<5?12:488,widths[i],i<5?432:454];
  face.setAttribute("viewBox",frame.join(" "));
  face.setAttribute("preserveAspectRatio","xMidYMid meet");
  face.setAttribute("overflow","hidden");
  const art=document.createElementNS(ns,"image");
  art.setAttribute("href","art/dolls/transparent-portraits.png");
  art.setAttribute("width","1536");art.setAttribute("height","1024");
  const clip=document.createElementNS(ns,"clipPath");
  const clipId="private-portrait-"+ ++portraitRender;clip.id=clipId;
  const rect=document.createElementNS(ns,"rect");
  ["x","y","width","height"].forEach((k,j)=>rect.setAttribute(k,frame[j]));
  rect.setAttribute("rx","24");clip.append(rect);
  art.setAttribute("clip-path","url(#"+clipId+")");
  face.append(clip,art);parent.append(face);return face;
}
function renderSidekick(isHost,screen,r){
  const avatar=state?.myAvatar;
  const name=state?.players[state.who]?.name;
  sidekick.hidden=isHost||!/^doll(?:[1-9]|1[0-6])$/.test(avatar??"")||!name;
  if(sidekick.hidden)return;
  const sentence=({
    gift:"把你的禮物登記好就行～",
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
  const illustrated=data.avatars.length===10;
  const banner=el("p","公仔預覽",card);banner.className="doll-banner";
  const heading=el("h2","找找你的公仔！",card);heading.className="doll-heading";
  const intro=el("p",data.open?"認出自己了嗎？點你的公仔！":"這場暫時不能入場。",card);
  intro.className="doll-intro";
  const scene=el("div","",card);scene.className=illustrated?"doll-scene":"";
  const grid=el("div","",scene);grid.className="doll-grid";
  const welcome=el("div","",card);welcome.className="doll-welcome";
  if(illustrated){
    card.classList.add("illustrated-doll-card");
    banner.hidden=true;heading.classList.add("doll-sr-only");
    if(data.open)intro.classList.add("doll-sr-only");
    welcome.hidden=true;
    const board=document.createElement("img");board.className="doll-board-image";
    board.alt="";board.src="art/dolls/illustrated-board.png";board.width=853;board.height=1843;
    const detail=document.createElement("img");detail.className="doll-board-image doll-board-detail06";
    detail.alt="";detail.setAttribute("aria-hidden","true");
    detail.width=853;detail.height=1843;detail.src="art/dolls/illustrated-board-detail06.png";
    scene.prepend(board,detail);
  }else{
    card.classList.remove("illustrated-doll-card");
    el("p","找到你啦，一起進派對！",welcome).className="doll-welcome-line";
    const cast=el("div","",welcome);cast.className="doll-welcome-cast";cast.setAttribute("aria-hidden","true");
    const cat=el("img","",cast);cat.src="art/peek-zaizai.webp";cat.alt="";
    el("span","✦",cast);
    const dog=el("img","",cast);dog.src="art/peek-chow.webp";dog.alt="";
  }
  const tapZones=[
    [2,15,24,15],[26,16,24,14],[50,16,23.5,14],[73.5,15,25.5,15],
    [1,32,25,17],[26,32,24,17],[50,32,23.5,17],[73.5,33,25.5,16],
    [17,50,33,19],[50,50,32,19]
  ];
  function choose(slot,index){
    scene.hidden=true;welcome.hidden=true;
    const confirmation=el("div","",card);confirmation.className="doll-confirm";
    const icon=el("span","",confirmation);icon.setAttribute("aria-hidden","true");dollArtwork(icon,slot.id,"confirm");
    el("h3","就選這隻嗎？",confirmation);
    const confirmBtn=button("選這隻，進派對！",async()=>{
      confirmBtn.disabled=true;await api("claim_avatar",{avatar_id:slot.id});
      if(!state){confirmation.remove();await readDollShelf(false);}
    },confirmation);
    confirmBtn.className="doll-claim";
    button("返回重選",()=>{confirmation.remove();scene.hidden=false;welcome.hidden=illustrated;grid.querySelectorAll("button")[index]?.focus();},confirmation);
    confirmation.querySelector("h3").tabIndex=-1;confirmation.querySelector("h3").focus();
  }
  for(const [index,slot] of data.avatars.entries()){
    const cell=button("",()=>choose(slot,index),grid);cell.className="doll-choice";cell.dataset.slot=slot.id;
    if(illustrated){
      const z=tapZones[index];
      for(const [j,prop] of ["left","top","width","height"].entries())cell.style[prop]=z[j]+"%";
    }else{
      const face=el("span","",cell);face.setAttribute("aria-hidden","true");dollArtwork(face,slot.id,"shelf");
    }
    cell.setAttribute("aria-label","公仔 "+(index+1)+(slot.taken?"，已領取":""));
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
