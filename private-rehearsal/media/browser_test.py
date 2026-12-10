"""Real private entry and actual branch UI resuming the completed hosted game."""
import base64
from contextlib import ExitStack
from datetime import datetime,timedelta,timezone
import hashlib
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
import tempfile
import time
from urllib.request import urlopen
from playwright.sync_api import sync_playwright

root=Path(__file__).resolve().parent
stage=Path(sys.argv[1])
fresh=os.environ.get("PLATE_MEDIA_CASE")=="ui"
samples=json.loads((root/"samples.json").read_text())
url="http://127.0.0.1:8177/christmas-badminton-game/"
with ExitStack() as stack:
    folder=Path(stack.enter_context(tempfile.TemporaryDirectory()))
    tokens=[secrets.token_hex(32) for _ in range(17)]
    manifest=folder/"seats.json"
    manifest.write_text(json.dumps({"expires":(datetime.now(timezone.utc)+timedelta(minutes=25)).isoformat(),"seats":[{"digest":hashlib.sha256(t.encode()).hexdigest()} for t in tokens]}))
    proc=subprocess.Popen(["node",root/"loopback.mjs",stage,manifest])
    stack.callback(proc.wait)
    stack.callback(proc.terminate)
    for _ in range(100):
        if proc.poll() is not None:raise RuntimeError("private entry unavailable")
        try:
            with urlopen(url):break
        except OSError:time.sleep(.1)
    pw=stack.enter_context(sync_playwright())
    browser=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH","/usr/bin/chromium"),args=["--no-sandbox"])
    stack.callback(browser.close)
    def page_for(actor,width):
        page=browser.new_page(viewport={"width":width,"height":844})
        page.set_default_timeout(90000)
        page.on("dialog",lambda d:d.accept())
        page.goto(url if actor=="host" else url+"?room=120800")
        assert page.request.get(url+"app.js").status==403
        page.get_by_label("限時通行證").fill(tokens[0 if actor=="host" else int(actor[1:])])
        page.get_by_role("button",name="配對裝置").click()
        if actor=="host":page.get_by_role("button",name="主持人開房").click()
        else:
            page.get_by_label("玩家名字").fill("合成球友")
            page.locator("#join-btn").click()
        page.wait_for_function("()=>state?.who!==undefined")
        assert page.evaluate("()=>state.who")==actor
        print("Paired",actor,flush=True)
        return page
    if fresh:
        host=page_for("host",1024)
        owner=page_for("P001",390)
        player=page_for("P002",390)
        for page in (owner,player):
            page.get_by_label("實付金額").fill("500")
            for label,kind in [("禮物照片","photo"),("私人購買證明","proof")]:
                page.get_by_label(label,exact=True).set_input_files({"name":"synthetic.png","mimeType":"image/png","buffer":base64.b64decode(samples[kind])})
            page.get_by_role("button",name="登記禮物").click()
            page.wait_for_function("()=>state.players[state.who].ready")
        host.get_by_role("button",name="選禮物・彩排球友 001").click()
        player.get_by_label("我的猜價").fill("450")
        player.get_by_role("button",name="我猜這個價！").click()
        player.wait_for_function("()=>state.round.submitted.includes(state.who)")
        winner="002"
    else:
        host=page_for("host",1024)
        owner=page_for("P016",390)
        winner="001"
    def click(label):host.get_by_role("button",name=label,exact=True).click()
    if not fresh:
        host.get_by_text("例外處理",exact=True).click()
        click("撤銷本回合結算")
        host.get_by_text("例外處理",exact=True).click()
        click("例外：重開猜價")
    click("關閉猜價")
    host.wait_for_function("()=>state.round.guessClosed && state.round.stage===0")
    assert host.evaluate("()=>!('price' in state.round) && !('guesses' in state.round)")
    click("揭曉實付")
    host.wait_for_function("()=>state.round.stage===1")
    assert host.evaluate("()=>state.round.price===500 && !('guesses' in state.round)")
    click("揭曉猜價")
    click("確認得獎・彩排球友 "+winner)
    click("揭曉平均與盤子王")
    owner.get_by_label("另選已遮蔽收據").set_input_files({"name":"synthetic.png","mimeType":"image/png","buffer":base64.b64decode(samples["replacement"])})
    owner.get_by_role("button",name="確認公開遮蔽版本").click()
    host.wait_for_function("()=>state.round.receipt?.startsWith('data:image/png;')")
    assert host.evaluate("()=>state.round.king && state.round.average===450")
    assert host.evaluate("()=>Object.keys(state.awards).length")==(1 if fresh else 16)
    print("PASS actual private Chromium UI, hosted guesses closed, three reveals, consent and Storage display;", "fresh creation, joins and uploads" if fresh else "undo/reopen and all 16 final awards")
