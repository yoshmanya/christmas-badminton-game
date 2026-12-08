"""Synthetic format and timed retry tests; device profiles are browser emulations."""
import base64
import io
import os
import re
import subprocess
import tempfile
import time
from pathlib import Path
from urllib.request import urlopen

from PIL import Image, ImageDraw
import pillow_heif
from playwright.sync_api import sync_playwright
from browser_test import ROOT, URL

def fixture(kind, rotate=False):
    image = Image.new("RGB", (2600, 1550), "#fcf9f2")
    image.paste(Image.effect_noise((2600, 550), 89).convert("RGB"), (0, 1000))
    draw = ImageDraw.Draw(image)
    for offset in range(60, 900, 35):
        draw.text((120, offset), "SYNTHETIC PRICE PROOF 2026-12 TOTAL 1250 NT", fill="black", font_size=27)
    out = io.BytesIO()
    if kind in ("heic", "heif"):
        pillow_heif.from_pillow(image).save(out, quality=86)
    else:
        exif = image.getexif()
        if rotate:
            exif[274] = 6
        image.save(out, {"jpeg":"JPEG", "png":"PNG", "webp":"WEBP"}[kind], exif=exif, quality=94)
    return dict(name="synthetic."+kind, mimeType="image/"+kind, buffer=out.getvalue())

def check(browser, profile):
    context = browser.new_context(**profile)
    page = context.new_page()
    errors=[]
    page.on("pageerror",lambda e: errors.append(str(e)))
    fallback = os.environ.get("HEIC_IIFE_TEST_ASSET")
    if fallback:
        page.route("https://cdn.jsdelivr.net/npm/heic-to@1.6.7/dist/iife/heic-to.js",
                   lambda route: route.fulfill(path=fallback, content_type="text/javascript", headers={"access-control-allow-origin":"*"}))
    page.goto(URL)
    for kind in (() if os.getenv("PLATE_SKIP_FORMAT") else ("heic","heif","jpeg","png","webp")):
        f = fixture(kind, rotate=kind=="jpeg")
        result = page.evaluate("""async f=>{
          const file=new File([Uint8Array.from(atob(f.data),x=>x.charCodeAt(0))],f.name,{type:f.mime});
          const output={};
          for(const kind of ["gift","proof"]){
            const blob=await PlatePhoto.prepare(file,kind);
            const im=await createImageBitmap(blob);
            output[kind]=[blob.size,blob.type,im.width,im.height];im.close();
          }
          return output;
        }""",dict(name=f["name"],mime=f["mimeType"],data=base64.b64encode(f["buffer"]).decode()))
        assert 0<result["gift"][0]<=500_000 and 0<result["proof"][0]<=2_000_000, result
        assert result["proof"][0]>result["gift"][0] and result["proof"][1]=="image/jpeg", result
        assert (result["gift"][2]<result["gift"][3]) == (kind=="jpeg"), result
        print("PASS",kind,result,flush=True)
    assert page.evaluate("""async()=>{try{await PlatePhoto.prepare(new File([new Uint8Array(30000001)],'over.jpg'),'gift')}catch(e){return e.message.includes('30 MB')}}""")
    owner=browser.new_context(viewport={"width":1024,"height":844})
    tab=owner.new_page()
    tab.goto(URL)
    tab.get_by_role("button",name="主持人開房").click()
    tab.wait_for_function("()=>!!sessionStorage.room")
    room=tab.evaluate("()=>sessionStorage.room")
    assert re.fullmatch(r"[0-9A-F]{6}",room), (room,tab.locator("[role=status]").text_content(),tab.evaluate("()=>JSON.stringify(state)"))
    page.goto(URL+"?room="+room)
    page.get_by_label("玩家名字").evaluate("el=>el.value='合成測試'")
    assert page.locator("#room-code").input_value()==room
    page.locator("#join-btn").click()
    page.wait_for_function("()=>!busy")
    assert page.get_by_label("實付金額").count(), (errors,page.locator("[role=status]").text_content(),page.locator(".entry-card").text_content(),page.evaluate("()=>JSON.stringify(state)"))
    page.get_by_label("實付金額").evaluate("el=>el.value='500'")
    page.get_by_label("禮物照片",exact=True).set_input_files(fixture("heic"))
    page.get_by_label("私人購買證明",exact=True).set_input_files(fixture("jpeg",True))
    ids=[]
    def flaky(route):
        body=route.request.post_data_json
        if body.get("action") != "gift":
            return route.continue_()
        ids.append(body["upload_id"])
        result=route.fetch(timeout=15000)
        if not result.ok:
            raise AssertionError((result.status,result.text()[:200]))
        if len(ids)==1:
            assert result.ok
            route.abort("failed") # Stored successfully, but browser did not receive the response.
        else:
            route.fulfill(response=result)
    page.route("**/functions/v1/plate-game",flaky)
    page.get_by_role("button",name="登記禮物").click()
    page.wait_for_function('()=>[...document.querySelectorAll(".entry-card p")].some(p=>p.textContent.startsWith("禮物已登記")) || (!busy&&!preparingPhoto&&document.querySelector("[role=status]").textContent)',timeout=30000)
    assert page.get_by_text("禮物已登記，可在開局前重新送出修正。").count(), (ids,page.locator("[role=status]").text_content(),errors)
    assert len(ids)==2 and ids[0]==ids[1],ids
    assert page.evaluate("""async()=>{
      const data=await fetch(PLATE_API,{method:"POST",headers:{"content-type":"application/json","x-game-session":sessionStorage.plateSession},body:JSON.stringify({action:"view",room:sessionStorage.room})}).then(x=>x.json());
      return data.revision===2;
    }"""),"Retry must not commit a second upload"
    print("PASS validates retry after committed upload without duplicate database change",flush=True)
    context.close()
    owner.close()

if __name__=="__main__":
    with tempfile.TemporaryDirectory() as folder:
        proc=subprocess.Popen(["node",str(ROOT/"rehearsal/integration.mjs"),"8173",folder])
        try:
            for _ in range(450):
                if proc.poll() is not None: raise RuntimeError("isolated backend exited")
                try:
                    with urlopen(URL,timeout=2): break
                except OSError: time.sleep(.1)
            with sync_playwright() as pw:
                engines=[("chromium","Pixel 7"),("webkit","iPhone 13")]
                for engine,device in engines:
                    if os.getenv("PLATE_ENGINE") not in (None,engine):continue
                    print(f"{engine} / {device} profile (emulated)",flush=True)
                    browser=getattr(pw,engine).launch(executable_path=os.getenv("CHROMIUM_PATH") if engine=="chromium" else None)
                    try:check(browser,pw.devices[device])
                    finally:browser.close()
        finally:
            proc.terminate()
            proc.wait(timeout=20)
