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
URL = "http://127.0.0.1:8173/christmas-badminton-game/"


def image(color):
    buf = io.BytesIO()
    Image.new("RGB",(8,8),color).save(buf,"PNG")
    return buf.getvalue()


def visual_gift():
    buf=io.BytesIO()
    with Image.open(ROOT/"art"/"party-hero.webp") as im:
        im.crop((0,606,242,788)).save(buf,"PNG")
    return buf.getvalue()


def run(browser, include_overpay):
    clients = []
    def tab(tablet=False):
        context = browser.new_context(viewport=dict(width=1024 if tablet else 390,height=844))
        clients.append(context)
        page = context.new_page()
        page.goto(URL)
        return page

    host = tab(True)
    visual_dir = os.environ.get("PLATE_VISUAL_DIR") if include_overpay and browser.browser_type.name == "chromium" else None
    def shot(page, name, art=None):
        if not visual_dir:
            return
        if art:
            page.locator(art).evaluate("img=>img.decode()")
        page.evaluate("()=>document.fonts.ready")
        Path(visual_dir).mkdir(parents=True,exist_ok=True)
        page.screenshot(path=str(Path(visual_dir)/name),full_page=True,animations="disabled")
    if visual_dir:
        entry=tab()
        assert entry.locator("h1").bounding_box()["height"]>40
        shot(entry,"01-手機入口.png",".court-art")
    host.get_by_text("主持人開房",exact=True).click()
    host.get_by_text("主持平板",exact=True).wait_for()
    room = host.evaluate("()=>sessionStorage.room")
    def request(page, action, **extra):
        return page.evaluate("""async b=>{const res=await fetch(PLATE_API,{method:'POST',headers:{'Content-Type':'application/json','x-game-session':sessionStorage.plateSession},body:JSON.stringify(b)});return [res.status,await res.json()] }""",dict(room=room,action=action,**extra))
    def state(page):
        code, data = request(page,"view")
        assert code == 200, data
        return data
    players = []
    ids = []
    for name in ["主人","上輪得主","小林","小陳","毛球一號"]:
        page = tab()
        page.locator("#room-code").fill(room)
        page.get_by_label("玩家名字").fill(name)
        page.locator("#join-btn").click()
        page.get_by_label("私人購買證明").wait_for()
        if not players:
            for width,height in [(360,800),(390,844),(768,1024),(1024,844)]:
                page.set_viewport_size(dict(width=width,height=height))
                assert page.get_by_label("私人購買證明").is_visible()
                assert page.evaluate("()=>document.documentElement.scrollWidth<=innerWidth")
            page.set_viewport_size(dict(width=390,height=844))
        if not players:
            assert page.locator('input[type=file]:visible').count()==2
            page.evaluate("""()=>window.testPicker=document.querySelector('input[type=file][capture]')""")
            assert request(host,"pause")[0]==200
            page.get_by_text("休息一下",exact=False).wait_for()
            assert page.evaluate("""()=>window.testPicker===document.querySelector('input[type=file][capture]')""")
            assert request(host,"resume")[0]==200
            page.get_by_text("派對進行中",exact=False).wait_for()
            shot(page,"02-玩家登記.png")
        page.get_by_label("實付金額").fill("500")
        for label,color in [("禮物照片","green"),("私人購買證明","red")]:
            sample=dict(name="合成.png",mimeType="image/png",buffer=visual_gift() if visual_dir and label=="禮物照片" else image(color))
            if label=="禮物照片":
                with page.expect_file_chooser() as picker:
                    page.get_by_role("button",name="拍攝禮物照片",exact=True).click()
                assert picker.value.element.get_attribute("capture")=="environment"
                picker.value.set_files(sample)
            else:
                page.get_by_label(label,exact=True).set_input_files(sample)
        page.get_by_text("登記禮物",exact=True).click()
        page.wait_for_function("()=>!busy && !preparingPhoto")
        players.append(page)
        ids.append(state(page)["who"])
    # 先由小陳出禮，上輪得主取得第一份禮物。
    def start(i):
        assert request(host,"start",id=ids[i])[0] == 200
        return state(host)["round"]["id"]
    assert host.locator('img[alt="彩排加入碼"]').evaluate("img=>img.complete && img.naturalWidth>0")
    shot(host,"03-主持平板.png")
    host.add_script_tag(path=str(ROOT/"rehearsal/node_modules/jsqr/dist/jsQR.js"))
    decoded=host.evaluate("""()=>{const img=document.querySelector('.join-qr'),c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);return jsQR(ctx.getImageData(0,0,c.width,c.height).data,c.width,c.height)?.data}""")
    assert decoded==URL+"?room="+room
    for width,height in [(360,800),(390,844),(768,1024),(1024,844)]:
        host.set_viewport_size(dict(width=width,height=height))
        assert host.evaluate("()=>document.documentElement.scrollWidth<=innerWidth"),width
    assert request(host,"pause")[0] == 200
    assert request(host,"start",id=ids[3])[0] == 400
    assert request(host,"resume")[0] == 200
    first = start(3)
    assert request(players[1],"guess",round_id=first,price=500)[0]==200
    # The two independent actors race on the same revision. Only a guess
    # committed before the close may be included in the published snapshot.
    raced=host.evaluate("""async ([room,id,guest])=>{
      const send=async(session,action,extra={})=>(await fetch(PLATE_API,{method:"POST",headers:{"content-type":"application/json","x-game-session":session},body:JSON.stringify({room,round_id:id,action,...extra})})).status;
      return Promise.all([send(sessionStorage.plateSession,"close_guesses"),send(guest,"guess",{price:700})]);
    }""",[room,first,players[4].evaluate("sessionStorage.plateSession")])
    assert raced[0]==200 and raced[1] in (200,400)
    code,first_act=request(host,"guesses",round_id=first)
    assert code==200 and (ids[4] in first_act["round"]["guesses"])==(raced[1]==200)
    assert request(players[4],"guess",round_id=first,price=600)[0]==400
    for action,extra in [("price",{}),("rank",{}),("award",{"id":ids[1]}),("average",{})]:
        assert request(host,action,round_id=first,**extra)[0]==200
    current = start(0)
    original_media=state(players[1])["round"]
    assert original_media["photo"].startswith("data:image/jpeg;")
    result,thin=request(players[1],"view",known_media=original_media["media_versions"])
    assert result==200 and "photo" not in thin["round"] and "receipt" not in thin["round"]
    assert thin["round"]["media_versions"]==original_media["media_versions"]
    def act(page, action, **kw):
        return request(page,action,round_id=current,**kw)
    assert act(players[0],"guess",price=500)[0] == 400
    for i,v in enumerate([500,480,520]+([300] if include_overpay else []),1):
        assert act(players[i],"guess",price=v)[0] == 200
        assert act(players[i],"guess",price=v)[0] == 200
    assert act(host,"unlock",id=ids[1])[0] == 200
    assert act(players[1],"guess",price=500)[0] == 200
    for page in [host,*players]:
        r = state(page)["round"]
        assert not {"price","guesses","receipt","original","average"} & r.keys()
    host.reload()
    assert act(players[2],"close_guesses")[0] == 400
    host.get_by_text("關閉猜價",exact=True).click()
    host.wait_for_function("()=>state?.round?.guessClosed")
    assert act(host,"unlock",id=ids[2])[0] == 400
    assert act(players[2],"guess",price=480)[0] == 400
    for page in [host,*players]:
        r = state(page)["round"]
        assert r["guessClosed"] and r["stage"] == 0 and "price" not in r
    assert act(host,"open_guesses")[0]==400
    host.get_by_text("亮出所有猜價",exact=True).click()
    host.wait_for_function("()=>state?.round?.stage===1")
    for page in [host,*players]:
        r=state(page)["round"]
        assert set(r["guesses"])==set(ids[1:1+len(r["guesses"])])
        assert not {"price","closest","feasible","blocked","duel","winner","average","king","receipt"} & r.keys()
    for action in ["reopen","open_guesses","unlock"]:
        assert act(host,action,id=ids[1])[0]==400
    host.get_by_text("揭曉實付",exact=True).click()
    host.wait_for_function("()=>state?.round?.stage===2")
    for page in [host,*players]:
        r=state(page)["round"]
        assert r["price"]==500 and not {"closest","feasible","blocked","duel","winner","average","king","receipt"} & r.keys()
    assert act(host,"correct",price=500)[0]==200
    host.get_by_text("揭曉最接近人選",exact=True).click()
    host.wait_for_function("()=>state?.round?.stage===3")
    r = state(host)["round"]
    assert set(r["closest"]) == set(ids[2:4]) and "average" not in r
    assert act(players[2],"rps",turn=1,hand="布")[0] == 200
    assert "布" not in str(state(host)["round"]["duel"])
    assert act(players[3],"rps",turn=1,hand="石頭")[0] == 200
    assert state(host)["round"]["duel"]["victor"] == ids[2]
    assert act(host,"award",id=ids[1])[0] == 400
    host.get_by_text("確認得獎・小林",exact=True).click()
    host.wait_for_function("()=>!!state?.round?.winner")
    assert act(host,"award",id=ids[2])[0] == 400
    host.get_by_text("揭曉平均與盤子王",exact=True).click()
    host.get_by_text("例外處理",exact=True).click()
    host.get_by_text("撤銷本回合結算",exact=True).wait_for()
    for page in [host,*players]:
        r = state(page)["round"]
        assert r["king"] == include_overpay and r["average"] == (450 if include_overpay else 500)
        assert r["receipt"] is None
    if visual_dir:
        players[0].locator(".winner-art").wait_for()
        shot(players[0],"04-盤子王揭曉.png",".winner-art")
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
    assert players[-1].locator('[data-chapter="result"]').is_visible()
    assert act(host,"undo")[0] == 200
    assert state(host)["round"]["stage"] == 3
    assert act(host,"award",id=ids[2])[0] == 200
    assert act(host,"average")[0] == 200
    for owner,winner in [(1,0),(2,4),(4,3)]:
        end = start(owner)
        for page,action,kw in [(players[winner],"guess",dict(price=500)),(host,"close_guesses",{}),(host,"guesses",{}),(host,"price",{}),(host,"rank",{}),(host,"award",dict(id=ids[winner])),(host,"average",{})]:
            assert request(page,action,round_id=end,**kw)[0] == 200,(owner,winner,action)
    awards = state(host)["awards"]
    assert len(set(awards.values())) == 5 and all(k != v for k,v in awards.items())
    for c in clients: c.close()
    print("PASS", "平均450・盤子王" if include_overpay else "平均500・安全","五份禮物均完成", flush=True)


def conflict(browser):
    contexts=[browser.new_context() for _ in range(4)]
    pages=[c.new_page() for c in contexts]
    for page in pages: page.goto(URL)
    host,a,b,c=pages
    def call(page,action,**args):
        return page.evaluate("""async ([action,args])=>{const res=await fetch(PLATE_API,{method:'POST',headers:{'content-type':'application/json','x-game-session':sessionStorage.plateSession||''},body:JSON.stringify({action,...args})});const data=await res.json();if(data.session){sessionStorage.plateSession=data.session;sessionStorage.room=data.room;}return [res.status,data]}""",[action,args])
    _,game=call(host,"create")
    room=game["room"]
    def ok(page,action,**args):
        code,data=call(page,action,room=room,**args)
        assert code==200,(action,data)
        return data
    ids=[]
    for page,name in zip([a,b,c],["甲","乙","丙"]):
        ids.append(ok(page,"join",name=name)["who"])
        ok(page,"gift",price=500,proof=base64.b64encode(image("red")).decode(),photo=base64.b64encode(image("green")).decode())
    first=ok(host,"start",id=ids[0])["round"]["id"]
    ok(b,"guess",round_id=first,price=500)
    for action in ["close_guesses","guesses","price","rank","award","average"]:
        ok(host,action,round_id=first,id=ids[1])
    plan=ok(host,"view")["order"]
    assert plan[0]["id"]==ids[2] and plan[0]["risky"]==0
    second=ok(host,"start",id=ids[1])["round"]["id"]
    ok(a,"guess",round_id=second,price=500)
    ok(c,"guess",round_id=second,price=550)
    for action in ["close_guesses","guesses","price"]:ok(host,action,round_id=second)
    r=ok(host,"rank",round_id=second)["round"]
    assert r["closest"]==[ids[0]] and r["blocked"]==[ids[0]] and r["feasible"]==[ids[2]]
    assert call(host,"award",room=room,round_id=second,id=ids[2])[0]==400
    host.reload()
    host.get_by_text("配對衝突：",exact=False).wait_for()
    manual_button=host.get_by_text("手動指定・丙",exact=True)
    assert manual_button.count()==1 and not manual_button.is_visible()
    host.get_by_text("例外處理",exact=True).click()
    assert manual_button.is_visible()
    host.get_by_text("暫略這份禮物",exact=True).click()
    host.get_by_text("選禮物・丙",exact=True).wait_for()
    assert ok(host,"view")["awards"]=={ids[0]:ids[1]}
    restored=ok(host,"start",id=ids[1])["round"]
    assert restored["guesses"]=={ids[0]:500,ids[2]:550} and restored["blocked"]==[ids[0]]
    manual=ok(host,"award",id=ids[2],manual=True,round_id=restored["id"])
    assert manual["log"][-1]["manual"] and manual["awards"][ids[1]]==ids[2]
    for ctx in contexts:ctx.close()
    print("PASS 衝突保留最近者、建議順序、禁止默選次近者、暫略不頒獎",flush=True)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder:
        pgdir=os.environ.get("PG_BIN")
        if pgdir:
            cluster=folder+"/native"
            subprocess.run([pgdir+"/initdb","-D",cluster,"--no-locale","-U","plate_test","-A","trust"],check=True,stdout=subprocess.DEVNULL)
            subprocess.run([pgdir+"/pg_ctl","-D",cluster,"-l",cluster+"/test.log","-o","-h 127.0.0.1 -p 55439 -c unix_socket_directories=''","-w","start"],check=True)
            os.environ["PLATE_NATIVE_TEST"]="1"
        proc = subprocess.Popen(["node",str(ROOT/"rehearsal/integration.mjs"),"8173",folder])
        try:
            for _ in range(1600):
                if proc.poll() is not None: raise RuntimeError("彩排服務啟動失敗")
                try:
                    with urlopen(URL): break
                except OSError: time.sleep(.05)
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"),args=["--no-sandbox"])
                run(browser,True)
                run(browser,False)
                conflict(browser)
                browser.close()
                originals=list((Path(folder)/"private").glob("*/*/original/*"))
                assert len(originals)==13
                for proof in originals:
                    with Image.open(proof) as im:
                        red, green, blue = im.convert("RGB").getpixel((0,0))
                        assert red>240 and green<12 and blue<12
                print("PASS 13 份合成原始證明私密保存、QR 解碼與四種視窗尺寸",flush=True)
            if os.environ.get("PLATE_16")=="1":
                subprocess.run([sys.executable,str(ROOT/"rehearsal/large_test.py")],check=True)
        finally:
            proc.terminate()
            proc.wait()
            if pgdir: subprocess.run([pgdir+"/pg_ctl","-D",cluster,"-m","fast","stop"],check=True)
