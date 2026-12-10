// Each seat is issued independently; the gateway checks its role and expiry on every call.
(async()=>{
  const code=new URL(location.href).searchParams.get("room") || "121002";
  const cases={"121001":"plate-check-1210","121002":"plate-owner-1210"};
  const box=document.querySelector(".entry-card"), saved=box.cloneNode(true);
  const samples=await (await fetch("./samples.json")).json();
  const slot="plate.trial."+code;
  const endpoint="https://ykrfipdvpfvnqyagpgew.supabase.co/functions/v1/"+cases[code];
  const card=document.createElement("section");
  card.className="entry-card";box.replaceWith(card);
  if(!Object.hasOwn(cases,code)){card.textContent="彩排房號無效";return;}
  const title=document.createElement("h2");title.textContent="限時彩排";
  const form=document.createElement("form"), label=document.createElement("label"), input=document.createElement("input"), go=document.createElement("button"), status=document.createElement("p");
  label.textContent="席位通行碼";input.type="password";input.autocomplete="off";label.append(input);go.textContent="驗證席位";form.append(label,go);card.append(title,form,status);
  async function call(key,body){
    return fetch(endpoint,{method:"POST",credentials:"omit",cache:"no-store",referrerPolicy:"no-referrer",headers:{"content-type":"application/json","x-rehearsal-pass":key},body:JSON.stringify(body)});
  }
  async function pair(key){
    if(!/^[0-9a-f]{64}$/.test(key)){status.textContent="通行碼格式不符";return;}
    let check;
    for(let attempt=0;attempt<3;attempt++){
      try{check=await call(key,{action:"seat"});if(check.status<500)break;}catch(e){if(attempt===2)throw e;}
    }
    if(!check)throw Error("連線失敗");
    if(!check.ok){sessionStorage.removeItem(slot);status.textContent="席位無效或彩排已關閉";return;}
    const seat=await check.json();
    if(seat.enrolled)sessionStorage.plateTrialRoom=code;else sessionStorage.removeItem("plateTrialRoom");
    sessionStorage.setItem(slot,key);input.value="";
    card.replaceWith(saved);window.PLATE_API=endpoint;
    const fields={photo:[0,128,0],proof:[255,0,0],replacement:[0,0,255]};
    async function canonical(value,field){
      const img=new Image();img.src="data:image/jpeg;base64,"+value;await img.decode();
      if(img.width!==8||img.height!==8)throw Error("請使用彩排合成圖片");
      const canvas=document.createElement("canvas");canvas.width=canvas.height=8;const ctx=canvas.getContext("2d");ctx.drawImage(img,0,0);
      const pixels=ctx.getImageData(0,0,8,8).data;
      if(pixels.some((v,i)=>i%4!==3&&Math.abs(v-fields[field][i%4])>6))throw Error("請使用彩排合成圖片");
      return samples[field];
    }
    window.plateTrialSend=async(body)=>{
      const b=JSON.parse(body);
      for(const k of ["room","name","known_revision","known_media","upload_id"])delete b[k];
      if(["view","start","create","join","gift","pause","resume","open","close"].includes(b.action))delete b.round_id;
      for(const field of Object.keys(fields))if(Object.hasOwn(b,field))b[field]=await canonical(b[field],field);
      return call(key,b);
    };
    const help=document.createElement("details"),summary=document.createElement("summary");summary.textContent="本次合成測資與操作";help.append(summary);
    const msg=document.createElement("p");msg.textContent="僅限合成資料。輸入實付 500，猜價可選 450、480、500、520、550、700。下載下列圖片再選檔，或使用對應的合成圖按鈕。";help.append(msg);
    for(const [k,t] of Object.entries({photo:"禮物照",proof:"購買證明",replacement:"遮蔽版"})){
      const a=document.createElement("a");a.download=k+".png";a.href="data:image/png;base64,"+samples[k];a.textContent="下載"+t+"　";help.append(a);
    }
    saved.before(help);
    const script=document.createElement("script");script.src="./app.js";script.onload=()=>{
      document.querySelector("#room-code").value=code;
      if(seat.actor!=="host")document.querySelector(".host-entry")?.remove();
      else document.querySelector("#join-btn")?.remove();
      const auto=document.querySelector('[aria-label="玩家名字"]');if(auto)auto.value="合成球友";
      const labels={"禮物照片":"photo","私人購買證明":"proof","另選已遮蔽收據":"replacement"};
      function add(){
        for(const lab of document.querySelectorAll(".entry-card label")){
          const field=labels[lab.firstChild?.textContent],target=lab.querySelector('input[type="file"]');
          if(!field||!target||lab.nextElementSibling?.dataset.fixture===field)continue;
          const btn=document.createElement("button");btn.type="button";btn.dataset.fixture=field;btn.textContent="選用合成"+lab.firstChild.textContent;
          btn.onclick=()=>{const data=Uint8Array.from(atob(samples[field]),c=>c.charCodeAt(0));const dt=new DataTransfer();dt.items.add(new File([data],field+".png",{type:"image/png"}));target.files=dt.files;target.dispatchEvent(new Event("change",{bubbles:true}));};lab.after(btn);
        }
      }
      new MutationObserver(add).observe(saved,{subtree:true,childList:true});add();
    };document.body.append(script);
  }
  form.onsubmit=async e=>{e.preventDefault();go.disabled=true;try{await pair(input.value.trim());}catch{status.textContent="連線失敗，請再試一次";}finally{go.disabled=false;}};
  if(sessionStorage.getItem(slot))try{await pair(sessionStorage.getItem(slot));}catch{status.textContent="連線失敗，請再試一次";}
})();
