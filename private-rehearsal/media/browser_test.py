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
        return page
    # Last gift belongs to P016, the sole remaining recipient is P001.
    host=page_for("host",1024)
    owner=page_for("P016",390)
    def click(label):host.get_by_role("button",name=label,exact=True).click()
    click("撤銷本回合結算")
    click("例外：重開猜價")
    click("關閉猜價")
    host.wait_for_function("()=>state.round.guessClosed && state.round.stage===0")
    assert host.evaluate("()=>!('price' in state.round) && !('guesses' in state.round)")
    click("揭曉實付")
    host.wait_for_function("()=>state.round.stage===1")
    assert host.evaluate("()=>state.round.price===500 && !('guesses' in state.round)")
    click("揭曉猜價")
    click("確認得獎・彩排球友 001")
    click("揭曉平均與盤子王")
    owner.get_by_label("另選已遮蔽收據").set_input_files({"name":"synthetic.png","mimeType":"image/png","buffer":base64.b64decode(samples["replacement"])})
    owner.get_by_role("button",name="確認公開遮蔽版本").click()
    host.wait_for_function("()=>state.round.receipt?.startsWith('data:image/png;')")
    assert host.evaluate("()=>state.round.king && state.round.average===450 && Object.keys(state.awards).length===16")
    print("PASS actual Chromium UI, tablet and phone contexts, hosted undo/reopen/lock/three reveals, consent upload and 16 final awards")
