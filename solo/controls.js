document.querySelector("#entry-fields").hidden=true;
host.remove();
hint.textContent="不用填資料，直接替禮物掛上你的價牌。";
const soloStart=document.querySelector("#join-btn");
soloStart.textContent="開始單人試玩";
soloStart.onclick=()=>api("join",{});
const label=document.querySelector(".eyebrow");
label.textContent="單人試玩／合成資料";
const mark=document.createElement("p");
mark.className="hint";mark.textContent=label.textContent;
card.before(mark);
function guide(){
  card.querySelector("[data-solo-step]")?.remove();
  const r=state?.round;
  if(!r || card.dataset.chapter!==chapters[r.stage])return;
  let title;
  if(r.stage===4)title="再玩一次";
  else if((r.stage>0 || r.guessClosed) && (r.stage!==3 || r.winner))
    title=["亮出大家的猜價","揭曉實付","看看誰猜得最準","揭曉盤子王"][r.stage];
  if(title){
    const next=button(title,()=>api(r.stage===4?"again":"next",{stage:r.stage}));
    next.dataset.soloStep="true";
  }
}
const playerRender=render;
render=()=>{playerRender();guide();};
