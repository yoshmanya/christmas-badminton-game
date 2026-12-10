"""Exercise the Pages project path and a distinct loopback Edge origin."""
from contextlib import ExitStack
import json
import os
from pathlib import Path
import secrets
import subprocess
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit
from urllib.request import urlopen
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
PREFIX="/christmas-badminton-game/"
KEY="sb_publishable_loopback_fixture"
ASSETS={"index.html","game-config.js","app.js","photo.js","styles.css","court.svg","art/party-hero.webp","art/party-entry-full.webp","art/entry-letter-heading.webp","art/entry-letter-join.webp","art/party-reveal.webp","art/peek-zaizai.webp","art/peek-chow.webp","art/gift-bow.webp","art/huninn-party.ttf","vendor/qrcode.js"}
ASSETS.update(f"art/dolls/doll{i}.webp" for i in range(1,17))
class Pages(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def do_GET(self):
        path=urlsplit(self.path).path
        name=path[len(PREFIX):] or "index.html"
        if not path.startswith(PREFIX) or name not in ASSETS:
            self.send_error(404);return
        data=(ROOT/name).read_bytes()
        if name=="game-config.js":
            data=f"window.PLATE_API={json.dumps(api)};window.PLATE_PUBLISHABLE_KEY={json.dumps(KEY)};window.PLATE_RELEASE=true;".encode()
        self.send_response(200)
        self.send_header("Content-Type",{".js":"text/javascript",".html":"text/html;charset=utf-8",".css":"text/css",".svg":"image/svg+xml",".webp":"image/webp",".ttf":"font/ttf"}[Path(name).suffix])
        self.end_headers();self.wfile.write(data)

with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1",0),Pages) as server, ExitStack() as stack:
    origin=f"http://127.0.0.1:{server.server_port}"
    with ThreadingHTTPServer(("127.0.0.1",0),Pages) as reserve:api_port=reserve.server_port
    api=f"http://127.0.0.1:{api_port}/functions/v1/plate-game"
    password=secrets.token_urlsafe(32)
    launch_args=["--no-sandbox"]
    real=os.getenv("PLATE_HTTPS_STACK")=="1"
    if real:
        from pages_tls import start_stack
        origin,api,KEY,pin=start_stack(stack,server,folder,password)
        launch_args.append("--ignore-certificate-errors-spki-list="+pin)
    else:
        proc=subprocess.Popen(["node",ROOT/"rehearsal/integration.mjs",str(api_port),folder],env={**os.environ,"PLATE_TEST_PAGE_PORT":str(server.server_port),"PLATE_TEST_HOST_PASS":password})
        stack.callback(proc.wait);stack.callback(proc.terminate)
        for _ in range(300):
            if proc.poll() is not None:raise RuntimeError("API 啟動失敗")
            try:
                with urlopen(api.rsplit("/functions/",1)[0]+PREFIX):break
            except OSError:time.sleep(.1)
    thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
    try:
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"),args=launch_args)
            urls=set()
            def page(width):
                ctx=browser.new_context(viewport={"width":width,"height":844})
                ctx.on("request",lambda req:urls.add(req.url))
                return ctx.new_page()
            def create():
                p=page(1024);p.goto(origin+PREFIX)
                p.get_by_role("button",name="主持人開房").click()
                p.get_by_label("主持開房通行證").fill(password)
                p.get_by_role("button",name="主持人開房").click()
                p.get_by_text("主持平板",exact=True).wait_for()
                return p
            host=create()
            invite=host.get_by_role("link",name="開啟玩家加入頁").get_attribute("href")
            room=host.evaluate("state.room")
            assert invite==origin+PREFIX+"?room="+room
            # Decode the displayed QR pixels with the independent jsQR decoder.
            host.add_script_tag(path=ROOT/"rehearsal/node_modules/jsqr/dist/jsQR.js")
            decoded=host.evaluate("""async()=>{const i=document.querySelector('.join-qr');await i.decode();const c=document.createElement('canvas');c.width=i.naturalWidth;c.height=i.naturalHeight;const ctx=c.getContext('2d');ctx.drawImage(i,0,0);return jsQR(ctx.getImageData(0,0,c.width,c.height).data,c.width,c.height).data}""")
            assert decoded==invite
            guest=page(390);guest.goto(decoded)
            assert guest.get_by_role("button",name="主持人開房").count()==0
            assert guest.locator("#room-code").input_value()==room
            assert guest.locator("#room-code").is_hidden()
            assert guest.locator('label[for="room-code"]').is_hidden()
            assert guest.get_by_label("玩家名字").is_visible()
            assert guest.locator(".court-art").evaluate("img=>img.decode().then(()=>img.naturalWidth>0)")
            assert guest.evaluate("""()=>{const img=document.querySelector('.court-art'),card=document.querySelector('.entry-card');
                return getComputedStyle(img).position==='fixed' && img.getBoundingClientRect().width>=innerWidth-1 &&
                  getComputedStyle(card).backgroundColor==='rgba(0, 0, 0, 0)' && card.getBoundingClientRect().top<img.getBoundingClientRect().bottom;}""")
            assert guest.get_by_role("heading",name="聖誕猜猜誰是盤子王！").is_visible()
            assert guest.get_by_role("button",name="進派對！").is_visible()
            guest.locator(".entry-title-lettering,.entry-join-lettering").evaluate_all("imgs=>Promise.all(imgs.map(i=>i.decode()))")
            name_field=guest.get_by_label("玩家名字")
            join_action=guest.get_by_role("button",name="進派對！")
            for width,height in [(320,640),(390,844),(430,932)]:
                guest.set_viewport_size({"width":width,"height":height})
                n,j=name_field.bounding_box(),join_action.bounding_box()
                assert n["height"]>=44 and j["height"]>=44
                assert j["width"]<n["width"] and n["width"]<=width*.86
                assert guest.evaluate("()=>document.documentElement.scrollWidth===innerWidth")
            guest.set_viewport_size({"width":390,"height":844})
            assert guest.evaluate("""()=>['#join-btn','#entry-fields input[aria-label="玩家名字"]'].every(sel=>{
                 const c=getComputedStyle(document.querySelector(sel));
                 return c.borderTopWidth==="1px" && c.backgroundImage.includes("rgba") && c.borderTopLeftRadius==="999px";
            })""")
            assert guest.locator(".entry-join-lettering").evaluate(
                "img=>getComputedStyle(img).backgroundColor==='rgba(0, 0, 0, 0)'")
            shot=os.environ.get("PLATE_ENTRY_SHOT")
            if shot:
                guest.evaluate("document.fonts.ready");guest.screenshot(path=shot,full_page=True,animations="disabled")
            guest.get_by_label("玩家名字").fill("合成玩家")
            guest.locator("#join-btn").click()
            guest.get_by_label("實付金額").wait_for()
            who=guest.evaluate("state.who")
            assert who!="host"
            guest.reload();guest.get_by_label("實付金額").wait_for()
            assert guest.evaluate("state.who")==who and guest.evaluate("state.room")==room
            if real:
                from browser_test import image
                from pages_tls import verify_storage
                guest.get_by_label("實付金額").fill("500")
                for label,color in [("禮物照片","green"),("私人購買證明","red")]:
                    guest.get_by_label(label,exact=True).set_input_files({"name":"fixture.png","mimeType":"image/png","buffer":image(color)})
                guest.get_by_role("button",name="登記禮物").click()
                guest.wait_for_function("()=>state.players[state.who].ready")
                verify_storage(room,who)
            second=create(); other=second.evaluate("state.room")
            assert other!=room
            def denial(action,target):
                return guest.evaluate("""async ([action,room])=>{const r=await fetch(PLATE_API,{method:'POST',headers:{'content-type':'application/json',apikey:PLATE_PUBLISHABLE_KEY,'x-game-session':sessionStorage.plateSession},body:JSON.stringify({action,room})});return [r.status,Object.keys(await r.json())]}""",[action,target])
            assert guest.evaluate("""async ()=>{const r=await fetch(PLATE_API,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'join',room:state.room,name:'無入口設定'})});return r.status}""")==401
            assert denial("view",other)==[400,["error"]]
            assert denial("pause",room)==[400,["error"]]
            assert denial("create",room)==[403,["error"]]
            assert all(urlsplit(u).hostname=="127.0.0.1" for u in urls if u.startswith(("http:","https:")))
            browser.close()
            print("PASS decoded QR contains only Pages path and room; fresh guest joined without GitHub; same-tab reload restored identity; foreign room read, player pause and uncredentialed create denied")
    finally:
        server.shutdown()
