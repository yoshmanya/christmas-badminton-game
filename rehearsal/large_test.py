"""16 位普通玩家與主持平板，各自獨立 Chromium 工作階段。"""
import asyncio
import base64
import os
import time
from playwright.async_api import async_playwright
from browser_test import URL, image

async def run():
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"),args=["--no-sandbox"])
        contexts=[await browser.new_context(viewport={"width":1024 if i==0 else 390,"height":844}) for i in range(17)]
        pages=await asyncio.gather(*(ctx.new_page() for ctx in contexts))
        await asyncio.gather(*(p.goto(URL) for p in pages))
        host,*players=pages
        await host.get_by_text("主持人開房",exact=True).click()
        await host.get_by_text("主持平板",exact=True).wait_for()
        room=await host.evaluate("()=>state.room")
        async def join(page,i):
            await page.locator("#room-code").fill(room)
            await page.get_by_label("玩家名字").fill("冠芯" if i==0 else f"球友{i:02}")
            await page.locator("#join-btn").click()
            await page.get_by_label("私人購買證明").wait_for(timeout=60000)
            return await page.evaluate("()=>state.who")
        ids=await asyncio.gather(*(join(p,i) for i,p in enumerate(players)))
        assert len(set(ids))==16
        async def request(page,action,expected=200,**body):
            code,data=await page.evaluate("""async body=>{
              const res=await fetch(PLATE_API,{method:'POST',headers:{'Content-Type':'application/json','x-game-session':sessionStorage.plateSession},body:JSON.stringify(body)});
              return [res.status,await res.json()];
            }""",dict(room=room,action=action,**body))
            assert code==expected,(action,code,data.get("error"))
            return data
        photo=base64.b64encode(image("green")).decode()
        proof=base64.b64encode(image("red")).decode()
        await asyncio.gather(*(request(p,"gift",price=500,photo=photo,proof=proof) for p in players))
        submitted=0
        snapshots=0
        replay_rejections=0
        peaks=[]
        for owner in range(16):
            winner=(owner+1)%16
            game=await request(host,"start",id=ids[owner])
            rid=game["round"]["id"]
            if owner==7:
                await contexts[winner+1].set_offline(True)
                await players[winner].get_by_role("status").filter(has_text="已離線").wait_for()
                await contexts[winner+1].set_offline(False)
                await players[winner].reload()
                await players[winner].wait_for_function("()=>!!state?.round")
                assert (await request(players[winner],"view"))["who"]==ids[winner]
            start=time.monotonic()
            await asyncio.gather(*(request(p,"guess",round_id=rid,price=500 if i==winner else 550+i) for i,p in enumerate(players) if i!=owner))
            peaks.append(time.monotonic()-start)
            submitted+=15
            await request(players[winner],"guess",round_id=rid,price=500)
            views=await asyncio.gather(*(request(p,"view") for p in pages))
            snapshots+=len(views)
            assert all(len(s["round"]["submitted"])==15 and "guesses" not in s["round"] and "price" not in s["round"] for s in views)
            await request(host,"close_guesses",round_id=rid)
            one=(await request(host,"guesses",round_id=rid))["round"]
            assert len(one["guesses"])==15 and not {"price","closest","winner","average","king"} & one.keys()
            two=(await request(host,"price",round_id=rid))["round"]
            assert two["price"]==500 and not {"closest","winner","average","king"} & two.keys()
            game=await request(host,"rank",round_id=rid)
            assert game["round"]["closest"]==[ids[winner]] and len(game["round"]["guesses"])==15
            await request(host,"award",round_id=rid,id=ids[winner])
            await request(host,"award",400,round_id=rid,id=ids[winner])
            replay_rejections+=1
            game=await request(host,"average",round_id=rid)
            assert game["round"]["average"]>500 and game["round"]["king"] is False
        assert game["awards"]=={ids[i]:ids[(i+1)%16] for i in range(16)}
        assert sum(e["action"]=="award" for e in game["log"])==16
        await browser.close()
        print(f"PASS 17 browser contexts; joins 16/16; gifts 16/16; guesses {submitted}/240; synchronized reads {snapshots}/272; reconnect 1/1; awards 16 unique; replay rejects {replay_rejections}/16; duplicate awards 0; unexpected failures 0; slowest 15-submit burst {max(peaks):.2f}s",flush=True)

if __name__=="__main__":
    asyncio.run(run())
