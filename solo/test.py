"""Click the generated standalone file directly at phone size."""
import os
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    for name in sys.argv[2:] or ["chromium"]:
        args={"executable_path":os.environ["CHROMIUM_PATH"]} if name=="chromium" and "CHROMIUM_PATH" in os.environ else {}
        browser=getattr(pw,name).launch(**args)
        p=browser.new_page(viewport={"width":390,"height":844},is_mobile=True,has_touch=True)
        remote=[];errors=[]
        p.on("request",lambda req:remote.append(req.url) if req.url.startswith(("http:","https:")) else None)
        p.on("pageerror",lambda err:errors.append(str(err)))
        p.goto(Path(sys.argv[1]).resolve().as_uri())
        def click(label):p.get_by_role("button",name=label,exact=True).click(timeout=6000)
        def chapter(id):p.locator('[data-chapter="'+id+'"]').wait_for(timeout=6000)
        click("開始單人試玩")
        for guess,winner,average,king in [(500,"你",490,True),(700,"栗子",590,False),(520,None,500,False)]:
            chapter("guess")
            p.get_by_label("我的猜價").fill(str(guess));click("我猜這個價！")
            p.reload();click("亮出大家的猜價");chapter("guesses")
            assert p.get_by_text(f"你 猜 {guess} 元",exact=True).is_visible()
            assert "實付 500 元" not in p.locator(".entry-card").inner_text()
            click("揭曉實付");chapter("price");p.reload();chapter("price")
            assert p.get_by_text("實付 500 元",exact=True).is_visible()
            assert "得獎者・" not in p.locator(".entry-card").inner_text()
            click("看看誰猜得最準");chapter("rank")
            if winner is None:
                for _ in range(40):
                    if not p.get_by_role("button",name="剪刀",exact=True).count():break
                    before=p.locator(".entry-card").inner_text()
                    click("剪刀")
                    p.wait_for_function("s=>document.querySelector('.entry-card').innerText!==s",arg=before)
            else:assert p.get_by_text("得獎者・"+winner,exact=True).is_visible()
            assert "平均 NT$" not in p.locator(".entry-card").inner_text()
            click("揭曉盤子王");chapter("result")
            assert f"平均 NT${average}" in p.locator(".reveal-result").inner_text()
            assert ("盤子王登場" in p.locator(".reveal-result").inner_text())==king
            click("再玩一次")
        assert not remote and not errors,(remote,errors)
        browser.close()
        print(name,"PASS 390px: cold start, typed guesses 500/700/520, tie, reload, four acts, replay; 0 external requests")
