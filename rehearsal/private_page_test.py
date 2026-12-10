"""Actual game page, private gate, local PostgreSQL-compatible backend and synthetic image writes."""
import hashlib
import json
import os
import secrets
import subprocess
import tempfile
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.request import urlopen
from playwright.sync_api import sync_playwright
from browser_test import ROOT, image

URL="http://127.0.0.1:8176/christmas-badminton-game/"
def run(engine,folder):
    tokens=[secrets.token_hex(32) for _ in range(3)]
    manifest=folder/"seats.json"
    manifest.write_text(json.dumps({"expires":(datetime.now(timezone.utc)+timedelta(minutes=15)).isoformat(),"seats":[{"digest":hashlib.sha256(t.encode()).hexdigest()} for t in tokens]}))
    proc=subprocess.Popen(["node",str(ROOT/"rehearsal/integration.mjs"),"8176",str(folder/"data")],env={**os.environ,"PLATE_PRIVATE_SEATS":str(manifest)})
    try:
        for _ in range(300):
            if proc.poll() is not None:raise RuntimeError("backend unavailable")
            try:
                with urlopen(URL):break
            except OSError:time.sleep(.1)
        browser=engine.launch()
        pages=[browser.new_page(viewport={"width":1024 if i==0 else 390,"height":844}) for i in range(3)]
        seen=[]
        def click(page,text):page.get_by_role("button",name=text,exact=True).click()
        def post(page,body):
            return page.evaluate("""async b=>{const r=await fetch('/functions/v1/plate-game',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)});return [r.status,await r.json()]}""",body)
        for i,page in enumerate(pages):
            page.on("request",lambda req:seen.append(req.url))
            page.goto(URL if i==0 else URL+"?room="+room)
            page.get_by_label("限時通行證").wait_for()
            assert page.get_by_text("主持人開房",exact=True).count()==0
            assert page.request.get(URL+"app.js").status==403
            for action in ["create","join","gift","guess","award","receipt"]:
                assert post(page,{"action":action})[0]==403
            page.get_by_label("限時通行證").fill(tokens[i])
            with page.expect_response(lambda r:r.url=="http://127.0.0.1:8176/pair") as result:click(page,"配對裝置")
            assert result.value.status==303,("pair",result.value.status)
            assert page.request.get(URL+"app.js").status==200,"paired asset denied"
            page.get_by_text("主持人開房",exact=True).wait_for()
            if i==0:
                click(page,"主持人開房");page.get_by_text("主持平板",exact=True).wait_for()
                room=page.evaluate("()=>sessionStorage.room")
            else:assert page.locator("#room-code").input_value()==room
        host,owner,player=pages
        assert post(player,{"action":"create"})[0]==403
        for page in [owner,player]:
            page.get_by_label("玩家名字").fill("合成球友")
            page.locator("#join-btn").click()
            page.get_by_label("實付金額").fill("500")
            for label,color in [("禮物照片","green"),("私人購買證明","red")]:
                page.get_by_label(label,exact=True).set_input_files({"name":"fixture.png","mimeType":"image/png","buffer":image(color)})
            click(page,"登記禮物")
            page.wait_for_function("()=>state?.players[state.who]?.ready")
        # A fresh context gets the signed cookie, but not the old tab’s sessionStorage.
        reopened_context=browser.new_context(storage_state=player.context.storage_state())
        resumed=reopened_context.new_page()
        resumed.goto(URL+"?room="+room)
        resumed.get_by_role("heading",name="🎄 遊戲大廳").wait_for()
        assert resumed.evaluate("()=>state.who")==player.evaluate("()=>state.who")
        assert resumed.get_by_label("玩家名字").count()==0
        reopened_context.close()
        click(host,"選禮物・彩排球友 01")
        player.get_by_label("我的猜價").fill("480");click(player,"我猜這個價！")
        player.wait_for_function("()=>state.round.submitted.includes(state.who)")
        for page in pages:
            code,data=post(page,{"action":"view"})
            assert code==200 and "price" not in data["round"] and "guesses" not in data["round"]
        click(host,"關閉猜價");click(host,"亮出所有猜價");click(host,"揭曉實付");click(host,"揭曉最接近人選")
        click(host,"確認得獎・彩排球友 02");click(host,"揭曉平均與盤子王")
        host.wait_for_function("()=>state.round?.stage===4")
        assert host.evaluate("()=>state.round.king && state.round.average===480")
        owner.get_by_label("另選已遮蔽收據",exact=True).set_input_files({"name":"fixture.png","mimeType":"image/png","buffer":image("blue")})
        click(owner,"確認公開遮蔽版本")
        player.wait_for_function("()=>state?.round?.receipt?.startsWith('data:image/jpeg;')")
        assert len(list((folder/"data/private").glob("*/*/original/*")))==2
        assert len(list((folder/"data/private").glob("*/*/redacted/*")))==1
        for p in pages:
            assert p.evaluate("()=>!sessionStorage.plateSession && !localStorage.length && !document.cookie")
            assert all(k not in u for k in tokens for u in seen)
        browser.close()
        print("PASS",engine.name,"private game page, unauthenticated assets and six writes denied, host/player roles, two uploads, 4 stages, actual 500 > mean 480, redacted consent",flush=True)
    finally:proc.terminate();proc.wait()
with sync_playwright() as pw:
    for engine in (pw.chromium,pw.webkit):
        with tempfile.TemporaryDirectory() as tmp:run(engine,Path(tmp))
