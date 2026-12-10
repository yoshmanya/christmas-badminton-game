const key="plate-solo-four-acts-v1";
const giftImage="GIFT_IMAGE";
let saved={};
try{saved=JSON.parse(window.sessionStorage.getItem(key)||"{}");}catch{}
const persist=()=>{try{window.sessionStorage.setItem(key,JSON.stringify(saved));}catch{}};
const appSession=saved.app??={};
function newGame(){
  const game=room("試玩");
  for(const [id,name] of [["owner","松果"],["npc","栗子"],["me","你"]]){
    game.players[id]={name};
    apply(game,id,{action:"gift",price:500},{photo:giftImage});
  }
  apply(game,"host",{action:"start",id:"owner"});
  apply(game,"npc",{action:"guess",round_id:game.round.id,price:480});
  return game;
}
function action(game,actor,type,extra={}){
  apply(game,actor,{action:type,round_id:game.round.id,...extra});
}
function confirmWinner(game){
  const r=game.round;
  const winner=r.duel?r.duel.victor:r.closest[0];
  if(winner)action(game,"host","award",{id:winner});
}
async function soloRequest(_,options){
  try{
    const b=JSON.parse(options.body);
    let game=saved.game;
    if(b.action==="join" || b.action==="again" && game?.round.stage===4){
      game=newGame();
    }else{
      if(!game)throw Error("請先開始試玩");
      if(b.action!=="view" && b.round_id!==game.round.id)throw Error("回合已更新");
      if(b.action==="guess"){
        action(game,"me","guess",{price:b.price});
        action(game,"host","close_guesses");
      }else if(b.action==="next" && b.stage===game.round.stage){
        const next=["guesses","price","rank","average"][b.stage];
        action(game,"host",next);
        if(next==="rank")confirmWinner(game);
      }else if(b.action==="rps"){
        action(game,"me","rps",{turn:b.turn,hand:b.hand});
        action(game,"npc","rps",{turn:b.turn,hand:["剪刀","石頭","布"][Math.floor(Math.random()*3)]});
        confirmWinner(game);
      }else if(b.action!=="view")throw Error("請依本幕提示操作");
    }
    saved.game=game;
    if(b.action!=="view"){appSession.room=game.room;persist();}
    return Response.json(project(game,"me"));
  }catch(error){return Response.json({error:error.message},{status:400});}
}
