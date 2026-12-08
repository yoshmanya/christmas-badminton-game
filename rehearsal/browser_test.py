"""以 Chromium 的獨立 cookie jar 驗證回合流程。"""
import base64
import io
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from urllib.request import urlopen
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
URL = "http://127.0.0.1:8173"


def image(color):
    buf = io.BytesIO()
    Image.new("RGB",(8,8),color).save(buf,"PNG")
    return buf.getvalue()


def run(browser, include_high):
    clients = []
    def tab(tablet=False):
        context = browser.new_context(viewport=dict(width=1024 if tablet else 390,height=844))
        clients.append(context)
        page = context.new_page()
        page.goto(URL)
        return page

    host = tab(True)
    host.get_by_text("主持人開房",exact=True).click()
    host.get_by_text("主持平板",exact=True).wait_for()
    room = host.evaluate("()=>sessionStorage.room")
    def request(page, action, **extra):
        return page.evaluate("""async b=>{const res=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)});return [res.status,await res.json()] }""",dict(room=room,action=action,**extra))
    def state(page):
        code, data = request(page,"view")
        assert code == 200, data
        return data
    players = []
    ids = []
    for name in ["主人","上輪得主","小林","小陳","冠芯"]:
        page = tab()
        page.locator("#room-code").fill(room)
        page.get_by_label("玩家名字").fill(name)
        page.locator("#join-btn").click()
        page.get_by_label("實付金額").fill("500")
        for label,color in [("禮物照片","green"),("私人購買證明","red")]:
            page.get_by_label(label).set_input_files(dict(name="合成.png",mimeType="image/png",buffer=image(color)))
        page.get_by_text("登記禮物",exact=True).click()
        page.wait_for_function("()=>!busy")
        players.append(page)
        ids.append(state(page)["who"])
    # 先由小陳出禮，上輪得主取得第一份禮物。
    def start(i):
        assert request(host,"start",id=ids[i])[0] == 200
        return state(host)["round"]["id"]
    assert host.locator('img[alt="本機彩排加入碼"]').evaluate("img=>img.complete && img.naturalWidth>0")
    assert request(host,"pause")[0] == 200
    assert request(host,"start",id=ids[3])[0] == 400
    assert request(host,"resume")[0] == 200
    first = start(3)
    for page,action,kw in [(players[1],"guess",dict(price=500)),(host,"price",{}),(host,"guesses",{}),(host,"award",dict(id=ids[1])),(host,"average",{})]:
        assert request(page,action,round_id=first,**kw)[0] == 200
    current = start(0)
    def act(page, action, **kw):
        return request(page,action,round_id=current,**kw)
    assert act(players[0],"guess",price=500)[0] == 400
    for i,v in enumerate([500,480,520]+([700] if include_high else []),1):
        assert act(players[i],"guess",price=v)[0] == 200
        assert act(players[i],"guess",price=v)[0] == 200
    assert act(host,"unlock",id=ids[1])[0] == 200
    assert act(players[1],"guess",price=500)[0] == 200
    for page in [host,*players]:
        r = state(page)["round"]
        assert not {"price","guesses","receipt","original","average"} & r.keys()
    host.reload()
    host.get_by_text("結束猜價並揭曉實付",exact=True).click()
    for page in [host,*players]:
        r = state(page)["round"]
        assert r["price"] == 500 and "guesses" not in r and "average" not in r
    assert act(host,"correct",price=500)[0] == 200
    host.get_by_text("揭曉猜價",exact=True).click()
    r = state(host)["round"]
    assert set(r["closest"]) == set(ids[2:4]) and "average" not in r
    assert act(players[2],"rps",turn=1,hand="布")[0] == 200
    assert "布" not in str(state(host)["round"]["duel"])
    assert act(players[3],"rps",turn=1,hand="石頭")[0] == 200
    assert state(host)["round"]["duel"]["victor"] == ids[2]
    assert act(host,"award",id=ids[1])[0] == 400
    host.get_by_text("確認得獎・小林",exact=True).click()
    assert act(host,"award",id=ids[2])[0] == 400
    host.get_by_text("揭曉平均與盤子王",exact=True).click()
    host.get_by_text("撤銷本回合結算",exact=True).wait_for()
    for page in [host,*players]:
        r = state(page)["round"]
        assert r["king"] == include_high and r["average"] == (550 if include_high else 500)
        assert r["receipt"] is None
    replacement = base64.b64encode(image("blue")).decode()
    assert act(host,"receipt",confirm=True,replacement=replacement)[0] == 400
    assert act(players[0],"receipt",confirm=True,replacement=base64.b64encode(image("red")).decode())[0] == 400
    assert act(players[0],"receipt",confirm=True,replacement=replacement)[0] == 200
    assert state(players[-1])["round"]["receipt"].startswith("data:image/jpeg;")
    players[-1].context.set_offline(True)
    players[-1].get_by_role("status").filter(has_text="已離線").wait_for()
    players[-1].context.set_offline(False)
    players[-1].reload()
    players[-1].get_by_text("得獎者・小林",exact=True).wait_for()
    assert act(host,"undo")[0] == 200
    assert state(host)["round"]["stage"] == 2
    assert act(host,"award",id=ids[2])[0] == 200
    assert act(host,"average")[0] == 200
    for owner,winner in [(1,0),(2,4),(4,3)]:
        end = start(owner)
        for page,action,kw in [(players[winner],"guess",dict(price=500)),(host,"price",{}),(host,"guesses",{}),(host,"award",dict(id=ids[winner])),(host,"average",{})]:
            assert request(page,action,round_id=end,**kw)[0] == 200,(owner,winner,action)
    awards = state(host)["awards"]
    assert len(set(awards.values())) == 5 and all(k != v for k,v in awards.items())
    for c in clients: c.close()
    print("PASS", "平均550・盤子王" if include_high else "平均500・安全","五份禮物均完成", flush=True)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder:
        proc = subprocess.Popen([sys.executable,str(ROOT/"rehearsal/server.py"),"--database",folder+"/test.db","--port","8173"],stderr=None)
        try:
            for _ in range(100):
                if proc.poll() is not None: raise RuntimeError("彩排服務啟動失敗")
                try:
                    with urlopen(URL): break
                except OSError: time.sleep(.05)
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"),args=["--no-sandbox"])
                run(browser,True)
                run(browser,False)
                browser.close()
        finally:
            proc.terminate()
            proc.wait()
