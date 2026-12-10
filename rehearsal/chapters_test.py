"""Click through one local room using a tablet host and two separate phones."""
import os
import subprocess
import tempfile
import time
from pathlib import Path
from urllib.request import urlopen
from playwright.sync_api import sync_playwright
from browser_test import ROOT,image,visual_gift

URL="http://127.0.0.1:8173/christmas-badminton-game/"
with tempfile.TemporaryDirectory() as tmp:
    server=subprocess.Popen(["node",ROOT/"rehearsal/integration.mjs","8173",tmp])
    try:
        for _ in range(300):
            if server.poll() is not None:raise RuntimeError("loopback server stopped")
            try:
                with urlopen(URL):break
            except OSError:time.sleep(.1)
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"),args=["--no-sandbox"])
            def page(width,url):
                p=browser.new_page(viewport={"width":width,"height":768 if width>=900 else 844},locale="zh-TW")
                p.goto(url);return p
            def click(p,label):p.get_by_role("button",name=label,exact=True).click()
            def chapter(p,name):p.wait_for_selector(f'[data-chapter="{name}"]')
            def shot(p,name):
                if os.environ.get("CHAPTER_SHOTS"):
                    dest=Path(os.environ["CHAPTER_SHOTS"]);dest.mkdir(parents=True,exist_ok=True)
                    p.evaluate("document.fonts.ready");p.screenshot(path=dest/name)
            host=page(1024,URL);click(host,"主持人開房");chapter(host,"lobby")
            invite=host.get_by_role("link",name="開啟玩家加入頁").get_attribute("href")
            click(host,"主持工具");chapter(host,"console");host.go_back();chapter(host,"lobby")
            phones=[]
            for title in ("松果","栗子"):
                p=page(390,invite)
                if not phones:shot(p,"entry.png")
                p.get_by_label("玩家名字").fill(title);p.locator("#join-btn").click();chapter(p,"gift")
                p.get_by_label("實付金額").fill("500")
                for label,color in [("禮物照片","green"),("私人購買證明","red")]:
                    p.get_by_label(label,exact=True).set_input_files({"name":"sample.png","mimeType":"image/png","buffer":visual_gift() if label=="禮物照片" else image(color)})
                click(p,"登記禮物");chapter(p,"lobby");phones.append(p)
            owner,guest=phones
            click(guest,"修改禮物資料");chapter(guest,"gift");guest.go_back();chapter(guest,"lobby")
            guest.go_forward();chapter(guest,"gift");click(guest,"返回遊戲大廳");chapter(guest,"lobby")
            click(host,"選禮物・松果");chapter(guest,"guess")
            assert host.locator(".host-actions .host-primary").is_visible()
            host_col_widths=host.locator(".host-columns").evaluate("el=>Array.from(el.children).map(x=>x.getBoundingClientRect().left)")
            assert host_col_widths[1]>host_col_widths[0]
            host.set_viewport_size({"width":744,"height":1024})
            assert host.locator(".host-columns").evaluate("el=>Array.from(el.children).map(x=>x.getBoundingClientRect().left).every((x,_,a)=>x===a[0])")
            host.set_viewport_size({"width":1024,"height":768})
            shot(host,"host-landscape.png")
            guest.locator(".tag-bow").evaluate("bow=>bow.decode()")
            guest.set_viewport_size({"width":320,"height":480})
            assert guest.evaluate("()=>document.documentElement.scrollWidth===innerWidth")
            guest.get_by_label("我的猜價").focus()
            submit=guest.get_by_role("button",name="我猜這個價！",exact=True)
            submit.scroll_into_view_if_needed()
            assert submit.bounding_box()["height"]>=44
            assert guest.evaluate("()=>document.activeElement.getAttribute('inputmode')==='numeric'")
            guest.set_viewport_size({"width":390,"height":844})
            guest.locator(".tag-sticker").evaluate_all("async pets=>Promise.all(pets.map(p=>p.decode()))")
            assert guest.get_by_role("heading",name="替禮物掛價牌").is_visible()
            assert guest.evaluate("()=>document.documentElement.scrollWidth===innerWidth")
            assert guest.evaluate("async()=> (await document.fonts.load('400 18px PartyRound','猜')).length===1")
            who=guest.evaluate("state.who")
            seen_bootstrap_failure=[]
            def skip_first_bootstrap(route):
                if route.request.method=="POST" and not seen_bootstrap_failure:
                    seen_bootstrap_failure.append(True);route.abort()
                else:route.continue_()
            guest.route("**/functions/v1/plate-game",skip_first_bootstrap)
            guest.reload();chapter(guest,"guess");assert guest.evaluate("state.who")==who
            assert seen_bootstrap_failure
            guest.unroute("**/functions/v1/plate-game",skip_first_bootstrap)
            guest.get_by_label("我的猜價").fill("450");assert guest.get_by_role("button").count()==1;shot(guest,"guess.png");click(guest,"我猜這個價！")
            guest.wait_for_function("()=>state.round.submitted.includes(state.who)")
            guest.get_by_text("價牌掛好了，等主持揭曉。",exact=True).wait_for()
            click(host,"關閉猜價");host.wait_for_function("()=>state.round.guessClosed")
            assert all(p.evaluate("()=>!('price' in state.round) && !('closest' in state.round)") for p in (host,guest))
            click(host,"亮出所有猜價");chapter(guest,"guesses")
            assert guest.evaluate("Object.values(state.round.guesses)[0]===450 && !('price' in state.round)")
            click(host,"揭曉實付");chapter(guest,"price")
            assert not host.get_by_label("修正已揭曉實付").is_visible()
            host.get_by_text("例外處理",exact=True).click();assert host.get_by_label("修正已揭曉實付").is_visible()
            host.get_by_text("例外處理",exact=True).click()
            assert guest.evaluate("state.round.price===500 && !('closest' in state.round)")
            click(host,"揭曉最接近人選");chapter(guest,"rank")
            click(guest,"回看實付");chapter(guest,"price");guest.reload();chapter(guest,"price");click(guest,"返回本局");chapter(guest,"rank")
            click(host,"確認得獎・栗子");click(host,"揭曉平均與盤子王");chapter(guest,"result")
            assert guest.evaluate("state.round.king && state.round.average===450")
            assert not guest.get_by_text("栗子 猜 450 元",exact=True).count()
            guest.context.set_offline(True);guest.get_by_role("status").filter(has_text="已離線").wait_for()
            guest.context.set_offline(False);guest.wait_for_function("()=>!document.querySelector('[role=status]').textContent.includes('離線')")
            click(host,"選下一份禮物");chapter(host,"gifts");click(host,"返回本局");chapter(host,"result")
            first_id=host.evaluate("state.round.id")
            click(host,"選下一份禮物");chapter(host,"gifts")
            click(host,"選禮物・栗子");chapter(owner,"guess")
            assert owner.evaluate("state.round.id")!=first_id
            owner.get_by_label("我的猜價").fill("600");click(owner,"我猜這個價！")
            owner.wait_for_function("()=>state.round.submitted.includes(state.who)")
            print("PASS tablet host + two phones; entry/gift/lobby/guess/four reveals; history back/forward, reload identity, hidden correction, projected fields, recovered status and real second-round submission",flush=True)
            browser.close()
    finally:server.terminate();server.wait()
