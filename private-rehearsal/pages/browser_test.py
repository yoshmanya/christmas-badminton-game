"""From the real Pages site, use only this run's synthetic check seats."""
import os,sys
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

stage=Path(sys.argv[1]); url="https://yoshmanya.github.io/christmas-badminton-game/device-rehearsal/"
endpoint="https://ykrfipdvpfvnqyagpgew.supabase.co/functions/v1/plate-check-1210"
with sync_playwright() as pw:
    proxy=os.getenv("https_proxy")
    browser=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"),args=["--no-sandbox"],proxy={"server":proxy} if proxy else None)
    def fresh(width):
        page=browser.new_page(viewport={"width":width,"height":844},ignore_https_errors=bool(os.getenv("PLATE_PROXY_CA")))
        page.set_default_timeout(90000)
        return page
    def click(p,t):p.get_by_role("button",name=t,exact=True).click()
    def pair(page,actor):
        page.get_by_label("席位通行碼").fill((stage/"passes"/actor).read_text().strip())
        click(page,"驗證席位")
        for attempt in range(3):
            page.wait_for_function("""()=>document.querySelector('#room-code') || document.querySelector('form button:not(:disabled)')""",timeout=100000)
            if page.locator("#room-code").count():
                page.wait_for_function("()=>typeof api==='function' && typeof window.plateTrialSend==='function'");break
            if attempt==2:raise RuntimeError("Pair failed for "+actor+": "+page.locator(".entry-card p").inner_text())
            click(page,"驗證席位")
        print("paired",actor,flush=True)
    start=url+"?room=121001"
    host=fresh(1024)
    page_response=host.goto(start,timeout=90000)
    assert page_response.status==200,page_response.status
    host.get_by_label("席位通行碼").wait_for()
    for action in ("create","join","view","gift","award"):
        code=host.evaluate("""async ([url,action])=>(await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action})})).status""",[endpoint,action])
        assert code==403,(action,code)
    print("PASS public Pages path in clean browser; five uncredentialed actions denied",flush=True)
    pair(host,"host")
    if not host.evaluate("sessionStorage.plateTrialRoom"):click(host,"主持人開房")
    host.get_by_text("主持平板",exact=True).wait_for()
    host.add_script_tag(path=Path(__file__).resolve().parents[2]/"rehearsal/node_modules/jsqr/dist/jsQR.js")
    decoded=host.evaluate("""async()=>{const i=document.querySelector('.join-qr');await i.decode();const c=document.createElement('canvas');c.width=i.naturalWidth;c.height=i.naturalHeight;const ctx=c.getContext('2d');ctx.drawImage(i,0,0);return jsQR(ctx.getImageData(0,0,c.width,c.height).data,c.width,c.height).data}""")
    assert decoded==start
    players=[]
    for actor in ("P001","P002"):
        page=fresh(390);page.goto(decoded);pair(page,actor)
        if not page.evaluate("sessionStorage.plateTrialRoom"):page.locator("#join-btn").click()
        page.wait_for_function("()=>typeof state!=='undefined' && !!state?.who")
        if page.evaluate("state.players[state.who].ready"):
            players.append(page);continue
        page.get_by_label("實付金額").fill("500")
        assert page.evaluate("state.who")==actor
        assert page.get_by_role("button",name="主持人開房").count()==0
        for label in ("禮物照片","私人購買證明"):
            click(page,"選用合成"+label)
        click(page,"登記禮物");page.wait_for_function("()=>state.players[state.who].ready")
        players.append(page)
    owner,guest=players
    click(host,"選禮物・彩排球友 001");guest.get_by_label("我的猜價").fill("450");click(guest,"提交猜價")
    guest.wait_for_function("()=>state.round.submitted.includes(state.who)")
    click(host,"關閉猜價");host.wait_for_function("()=>state.round.guessClosed && !('price' in state.round)")
    click(host,"揭曉實付");host.wait_for_function("()=>state.round.price===500 && !('guesses' in state.round)")
    click(host,"揭曉猜價");click(host,"確認得獎・彩排球友 002");click(host,"揭曉平均與盤子王")
    click(owner,"選用合成另選已遮蔽收據");click(owner,"確認公開遮蔽版本")
    guest.wait_for_function("()=>state.round.king && state.round.average===450 && state.round.receipt?.startsWith('data:image/png;')")
    print("PASS decoded public QR, host and two distinct guest contexts, two registered photo/proof pairs, staged 500/450 Plate King, owner consent and redacted image",flush=True)
    browser.close()
