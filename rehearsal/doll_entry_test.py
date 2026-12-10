"""Verify the optional synthetic doll shelf using real isolated room transactions."""
import os
import subprocess
import tempfile
import time
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from urllib.request import urlopen
from playwright.sync_api import sync_playwright
from browser_test import ROOT,image,visual_gift

URL="http://127.0.0.1:8173/christmas-badminton-game/"
with tempfile.TemporaryDirectory() as work:
    server=subprocess.Popen(["node",ROOT/"rehearsal/integration.mjs","8173",work])
    try:
        for _ in range(300):
            if server.poll() is not None:raise RuntimeError("loopback stopped")
            try:
                with urlopen(URL):break
            except OSError:time.sleep(.1)
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"),args=["--no-sandbox"])
            host=browser.new_page(viewport={"width":1024,"height":768});host.goto(URL)
            host.get_by_role("button",name="開啟公仔彩排房",exact=True).click()
            link=host.get_by_role("link",name="開啟玩家加入頁").get_attribute("href")
            room=parse_qs(urlsplit(link).query)["room"][0]
            assert parse_qs(urlsplit(link).query)["dolls"]==["1"]
            def guest():
                p=browser.new_page(viewport={"width":390,"height":844},has_touch=True,is_mobile=True);p.goto(link)
                p.get_by_role("heading",name="找找你的公仔！").wait_for(timeout=10000)
                assert p.locator(".doll-choice").count()==16
                return p
            p=guest();q=guest()
            for width in [320,390,430]:
                p.set_viewport_size({"width":width,"height":844})
                assert p.evaluate("()=>document.documentElement.scrollWidth===innerWidth")
                assert p.locator(".doll-choice").first.bounding_box()["width"]>=44
            p.set_viewport_size({"width":390,"height":844})
            p.evaluate("document.fonts.ready")
            assert p.locator(".doll-choice img.doll-art").count()==16
            assets=p.locator(".doll-choice img.doll-art").evaluate_all("async pics=>{await Promise.all(pics.map(i=>i.decode()));return pics.map(i=>({src:i.currentSrc,w:i.naturalWidth}));}")
            assert len({x["src"] for x in assets})==16 and all(x["w"]>0 for x in assets)
            shot=os.getenv("DOLL_SCREENSHOT")
            if shot:p.screenshot(path=shot,full_page=True,animations="disabled")
            def call(page,action,body={},key=None):
                return page.evaluate("""async ([action,data,session,room])=>{
                    const headers={'content-type':'application/json'};
                    if(session)headers['x-game-session']=session;
                    const res=await fetch(PLATE_API,{method:'POST',headers,body:JSON.stringify({room,action,...data})});
                    return [res.status,await res.json()];
                }""",[action,body,key,room])
            code, data=call(p,"avatar_list")
            assert code==200 and set(data)=={"avatars","mine","open"}
            assert all(set(x)=={"id","name","taken"} for x in data["avatars"])
            assert call(p,"join",{"name":"試圖填名字"})[0]==400
            def choose(page,label):page.get_by_role("button",name=label,exact=True).click()
            choose(p,"松果");p.get_by_role("heading",name="你是「松果」嗎？").wait_for()
            choose(p,"返回重選")
            assert p.get_by_role("button",name="松果",exact=True).is_visible()
            choose(p,"松果");choose(q,"松果")
            choose(p,"選這隻，進派對！");p.get_by_label("實付金額").wait_for()
            who=p.evaluate("state.who");assert p.evaluate("state.players[state.who].name")=="松果"
            choose(q,"選這隻，進派對！")
            q.get_by_text("這隻公仔剛被領走了，請重新選擇",exact=True).wait_for()
            assert q.get_by_role("button",name="松果 已領取",exact=True).is_disabled()
            p.reload();p.get_by_label("實付金額").wait_for()
            assert p.evaluate("state.who")==who
            race=p.evaluate("""async room=>{
                const send=()=>fetch(PLATE_API,{method:'POST',headers:{'content-type':'application/json','x-game-session':crypto.randomUUID().replaceAll('-','')+crypto.randomUUID().replaceAll('-','')},body:JSON.stringify({room,action:'claim_avatar',avatar_id:'doll8'})}).then(r=>r.status);
                return (await Promise.all([send(),send()])).sort();
            }""",room)
            assert race==[200,400],race
            choose(host,"主持工具")
            host.wait_for_function("()=>state.avatarSeats.find(slot=>slot.id===\'doll1\').taken")
            host.get_by_text("公仔席位",exact=True).click()
            host.once("dialog",lambda dialog:dialog.accept())
            choose(host,"解除・松果")
            host.wait_for_function("()=>!state.avatarSeats.find(slot=>slot.id==='doll1').taken")
            p.reload();p.get_by_role("heading",name="找找你的公仔！").wait_for()
            choose(p,"星星");choose(p,"選這隻，進派對！");p.get_by_label("實付金額").wait_for()
            assert p.evaluate("state.players[state.who].name")=="星星"
            if not host.get_by_role("button",name="解除・雪球",exact=True).is_visible():
                host.get_by_text("公仔席位",exact=True).click()
            host.once("dialog",lambda dialog:dialog.accept());choose(host,"解除・雪球")
            host.wait_for_function("()=>!state.avatarSeats.find(slot=>slot.id==='doll8').taken")
            q.reload();q.get_by_role("heading",name="找找你的公仔！").wait_for()
            choose(q,"栗子");choose(q,"選這隻，進派對！");q.get_by_label("實付金額").wait_for()
            def friend(text):
                p.get_by_role("complementary",name="你的公仔小助理").filter(has_text="星星").get_by_text(text,exact=True).wait_for()
            friend("把你的禮物和收據放好就行～")
            for page in (p,q):
                page.get_by_label("實付金額").fill("500")
                for label,data in (("禮物照片",visual_gift()),("私人購買證明",image("red"))):
                    page.get_by_label(label,exact=True).set_input_files({"name":"sample.png","mimeType":"image/png","buffer":data})
                choose(page,"登記禮物")
                page.locator('[data-chapter="lobby"]').wait_for()
            friend("準備好啦，等主持人開局！")
            choose(host,"返回本局");choose(host,"選禮物・栗子")
            friend("想個價格，掛到吊牌上。")
            assert p.locator(".doll-sidekick .doll-art").evaluate("async i=>{await i.decode();return i.currentSrc.endsWith(\"/doll2.webp\")}")
            assert not p.get_by_text("✓ 禮物已登記，等主持人開局！",exact=True).count() or not p.get_by_text("✓ 禮物已登記，等主持人開局！",exact=True).is_visible()
            companion_shot=os.getenv("DOLL_COMPANION_SHOT")
            if companion_shot:p.screenshot(path=companion_shot,full_page=True,animations="disabled")
            p.get_by_label("我的猜價").fill("450");choose(p,"我猜這個價！")
            friend("價牌掛好啦，等揭曉！")
            choose(host,"關閉猜價");choose(host,"亮出所有猜價");friend("一起看看大家的猜價！")
            choose(host,"揭曉實付");friend("實付金額翻開啦！")
            choose(host,"揭曉最接近人選");friend("看看禮物要送給誰～")
            choose(host,"確認得獎・星星");choose(host,"揭曉平均與盤子王");friend("這一輪完成，等下一份禮物！")
            assert host.get_by_role("complementary",name="你的公仔小助理").is_hidden()
            browser.close()
            print("PASS 16 labeled dolls and explicit confirmation; no name bypass; simultaneous claim one winner; same-tab resume; host pre-gift unlock; stale player reselects; mobile and public data boundaries; nickname companion spans gift, lobby, guess and all four reveals",flush=True)
    finally:server.terminate();server.wait()
