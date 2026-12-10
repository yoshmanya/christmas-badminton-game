export class RuleError extends Error {}
export function requireRule(value, message) { if (!value) throw new RuleError(message); }
const has=(o,k)=>Object.hasOwn(o,k);
function amount(n) { requireRule(Number.isSafeInteger(n)&&n>=0&&n<=10000000,"請填有效整數金額"); return n; }
const demoAliases=["松果","星星","栗子","柚子","鈴鐺","小鹿","雪團","雪球","莓果","可可","小羽","布丁","小柑","奶糖","阿松","豆豆"];
export function room(code, joinMode) {
  const g={revealVersion:4,room:code,players:{},tokens:{},awards:{},log:[],round:null,open:true,paused:false,started:false};
  if(joinMode==="avatar_demo")g.avatars=demoAliases.map((name,i)=>({id:"doll"+(i+1),name}));
  return g;
}
export function avatarList(g){
  return (g.avatars??[]).map(slot=>({
    id:slot.id,name:slot.name,taken:Object.values(g.players).some(p=>p.avatar===slot.id)
  }));
}
export function claimAvatar(g,slot){
  requireRule(g.open&&!g.started&&!g.paused&&Array.isArray(g.avatars),"目前無法選公仔");
  const entry=g.avatars.find(item=>item.id===slot);
  requireRule(entry,"找不到這隻公仔");
  requireRule(!Object.values(g.players).some(p=>p.avatar===slot),"這隻公仔剛被領走了，請重新選擇");
  const id=crypto.randomUUID();
  g.players[id]={name:entry.name,avatar:entry.id};
  return id;
}

// With exactly one gift per person and the sole forbidden edge being self,
// two or more remaining gifts always admit a perfect matching (Hall's theorem).
function safeAfter(g, owner, recipient) {
  const gifts=Object.keys(g.players).filter(p=>p!==owner&&!has(g.awards,p));
  const used=new Set([...Object.values(g.awards),recipient]);
  const available=Object.keys(g.players).filter(p=>!used.has(p));
  if(gifts.length!==available.length)return false;
  if(!gifts.some(id=>g.deferred?.[id]?.guessClosed))return gifts.length!==1 || gifts[0]!==available[0];
  // A deferred, locked gift can only go to someone who already submitted.
  const assigned=new Map();
  function match(gift,visited){
    const frozen=g.deferred?.[gift];
    for(const player of available){
      if(player===gift || visited.has(player) || (frozen?.guessClosed && !has(frozen.guesses,player)))continue;
      visited.add(player);
      if(!assigned.has(player)||match(assigned.get(player),visited)){
        assigned.set(player,gift);return true;
      }
    }
    return false;
  }
  return gifts.every(gift=>match(gift,new Set()));
}
function candidates(g,owner) {
  const prior=new Set(Object.values(g.awards));
  return Object.keys(g.players).filter(p=>p!==owner&&!prior.has(p));
}
function settle(g,r) {
  const price=g.players[r.owner].price;
  const eligible=candidates(g,r.owner).filter(p=>has(r.guesses,p));
  const distance=Math.min(...eligible.map(p=>Math.abs(r.guesses[p]-price)));
  r.closest=eligible.filter(p=>Math.abs(r.guesses[p]-price)===distance);
  r.feasible=eligible.filter(p=>safeAfter(g,r.owner,p));
  r.blocked=r.closest.filter(p=>!r.feasible.includes(p));
  r.duel=r.closest.length>1?{players:[...r.closest],turn:1,votes:{}}:null;
  r.stage=3;
}
export function requireFourActs(g){requireRule(g.revealVersion===4,"此房使用舊版揭曉，請回原入口完成活動");}
export function uploadAllowed(g,who,b) {
  requireFourActs(g);
  requireRule(!g.paused,"遊戲已暫停");
  if(b.action==="gift") requireRule(has(g.players,who)&&g.open&&!g.started,"登記已關閉");
  else requireRule(b.action==="receipt" && g.round?.stage===4 && g.round.id===b.round_id && g.round.owner===who && b.confirm===true,"限主人確認公開已遮蔽版本");
}
export function apply(g,who,b,media={}) {
  requireFourActs(g);
  const a=b.action, r=g.round, host=who==="host", p=b.id;
  if(a==="view")return;
  if(["pause","resume","open","close"].includes(a)){
    requireRule(host,"限主持人");
    if(a==="pause"||a==="resume")g.paused=a==="pause";
    else {requireRule(!g.started,"活動已開始");g.open=a==="open";}
  } else if(a==="release_avatar"){
    requireRule(host&&g.open&&!g.started&&Array.isArray(g.avatars),"只有主持人能在開局前解除誤選");
    const player=Object.entries(g.players).find(([,v])=>v.avatar===p);
    requireRule(player&&!has(player[1],"price"),"已登記禮物，不能解除這個席位");
    delete g.players[player[0]];
    for(const [digest,actor] of Object.entries(g.tokens))if(actor===player[0])delete g.tokens[digest];
  } else {
    requireRule(!g.paused,"遊戲已暫停");
    if(a==="gift"){uploadAllowed(g,who,b);Object.assign(g.players[who],{price:amount(b.price),...media});}
    else if(a==="start"){
      requireRule(host&&(!r||r.stage===4)&&has(g.players,p)&&!has(g.awards,p)&&Object.values(g.players).every(x=>has(x,"price")),"無法開局，請核對登記及回合");
      requireRule(candidates(g,p).some(id=>safeAfter(g,p,id)),"這份禮物沒有可行人選，請先選其他禮物");
      g.started=true;g.open=false;
      g.round=g.deferred?.[p]??{id:crypto.randomUUID(),owner:p,guesses:{},stage:0};
      if(g.deferred?.[p]){delete g.deferred[p];g.round.id=crypto.randomUUID();}
      if(g.round.stage===3)settle(g,g.round);
    } else {
      requireRule(r&&r.id===b.round_id,"回合已變更，請重新整理");
      switch(a){
        case "guess": requireRule(!host&&who!==r.owner&&r.stage===0&&!r.guessClosed,"目前不能猜價");
          requireRule(!has(r.guesses,who)||r.guesses[who]===b.price,"猜價已鎖定");r.guesses[who]=amount(b.price);break;
        case "unlock": requireRule(host&&r.stage===0&&!r.guessClosed,"已關猜，無法解鎖");delete r.guesses[p];break;
        case "close_guesses":
          requireRule(host&&r.stage===0&&!r.guessClosed,"目前不能關猜");
          requireRule(candidates(g,r.owner).some(id=>has(r.guesses,id)&&safeAfter(g,r.owner,id)),"尚無可完成分配的有效猜價，請等待或暫略");
          r.guessClosed=true;break;
        case "guesses":requireRule(host&&r.stage===0&&r.guessClosed,"請先關閉猜價");r.stage=1;break;
        case "price":requireRule(host&&r.stage===1,"請先亮出猜價");r.stage=2;break;
        case "rank":requireRule(host&&r.stage===2,"請先揭曉實付");settle(g,r);break;
        case "rps": {
          const d=r.duel, beats={"剪刀":"布","布":"石頭","石頭":"剪刀"};
          requireRule(r.stage===3&&!r.winner&&d&&!d.victor&&d.players.includes(who)&&d.turn===b.turn&&has(beats,b.hand),"目前無法出拳");
          requireRule(!has(d.votes,who)||d.votes[who]===b.hand,"本次已出拳");d.votes[who]=b.hand;
          if(Object.keys(d.votes).length===d.players.length){
            const hands=new Set(Object.values(d.votes));
            if(hands.size===2)d.players=d.players.filter(p=>hands.has(beats[d.votes[p]]));
            if(d.players.length===1)d.victor=d.players[0];
            d.votes={};d.turn++;
          }break;
        }
        case "award": requireRule(host&&r.stage===3&&!r.winner&&r.feasible.includes(p),"此人選無法完成分配，請換回合順序");
          requireRule(r.closest.includes(p)||b.manual===true,"請明確確認手動指定");
          requireRule(!r.duel||r.duel.victor===p||b.manual===true,"請先猜拳或確認手動指定");
          r.winner=p;g.awards[r.owner]=p;break;
        case "average":requireRule(host&&r.stage===3&&r.winner,"請先確認得獎者");r.stage=4;break;
        case "skip_round":requireRule(host&&r.stage<4&&!r.winner,"此局已有得獎者");(g.deferred??={})[r.owner]=r;g.round=null;break;
        case "correct":
          requireRule(host&&[2,3].includes(r.stage)&&!r.winner,"目前不能修正實付");
          g.players[r.owner].price=amount(b.price);
          if(r.stage===3)settle(g,r);
          break;
        case "undo":requireRule(host&&r.winner,"無可撤銷的結算");delete g.awards[r.owner];delete r.winner;delete r.receipt;r.stage=3;break;
        case "receipt":uploadAllowed(g,who,b);requireRule(media.digest!==g.players[who].proofDigest,"請另選已遮蔽版本");r.receipt=media.replacement;break;
        default:throw new RuleError("未知操作");
      }
    }
  }
  g.log.push({actor:who,action:a,id:a==="award"||a==="release_avatar"?p:undefined,manual:a==="award"&&b.manual===true,at:new Date().toISOString()});
}
export function priceVerdict(actual, guesses){
  const count=guesses.length;
  if(!count)return {average:null,king:false};
  const sum=guesses.reduce((a,b)=>a+b,0);
  // Do not round before deciding: only an actual overpayment counts.
  return {average:sum/count,king:actual*count>sum};
}
export function project(g,who,{legacyRehearsalReceipt=false}={}){
  requireFourActs(g);
  const host=who==="host";
  const out={revealVersion:4,room:g.room,who,open:g.open,paused:g.paused,awards:g.awards,players:Object.fromEntries(Object.entries(g.players).map(([id,p])=>[id,{name:p.name,ready:has(p,"price")}]))};
  if(g.avatars){
    out.avatarMode=true;
    if(!host&&g.players[who]?.avatar)out.myAvatar=g.players[who].avatar;
    if(host)out.avatarSeats=avatarList(g).map(seat=>({...seat,releasable:seat.taken&&!g.started&&g.open&&!Object.values(g.players).some(p=>p.avatar===seat.id&&has(p,"price"))}));
  }
  if(host){
    out.log=g.log;
    out.order=Object.keys(g.players).filter(p=>!has(g.awards,p)).map(id=>{
      const eligible=candidates(g,id), risky=eligible.filter(p=>!safeAfter(g,id,p));
      return {id,risky:risky.length,eligible:eligible.length};
    }).sort((a,b)=>a.risky-b.risky);
  }
  const r=g.round;if(!r)return out;
  const gift=g.players[r.owner];
  const pub=out.round={id:r.id,owner:r.owner,stage:r.stage,guessClosed:r.stage>0||r.guessClosed===true,photo:gift.photo,submitted:Object.keys(r.guesses)};
  if(r.stage>=1)pub.guesses=r.guesses;
  if(r.stage>=2)pub.price=gift.price;
  if(r.stage>=3)Object.assign(pub,{closest:r.closest,feasible:r.feasible,blocked:r.blocked,winner:r.winner});
  if(r.stage===3&&r.duel){const d=r.duel;pub.duel={players:d.players,turn:d.turn,voted:Object.keys(d.votes),victor:d.victor};}
  if(r.stage===4){
    Object.assign(pub,priceVerdict(gift.price,Object.values(r.guesses)));
    if(legacyRehearsalReceipt)pub.receipt=r.receipt??null;
  }
  return out;
}
