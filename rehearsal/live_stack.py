"""Run only against the ephemeral Supabase CLI defaults on loopback."""
import asyncio
import json
import os
import subprocess
import tempfile
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from PIL import Image
from io import BytesIO

from playwright.sync_api import sync_playwright
from browser_test import ROOT, run, conflict, image
from large_test import run as large_run

GATEWAY = "http://127.0.0.1:54321"
MODE = os.environ.get("PLATE_INTEGRATION_MODE", "edge-gateway")
assert MODE in ("edge-gateway", "deno-direct")
API = GATEWAY + "/functions/v1/plate-game" if MODE == "edge-gateway" else "http://127.0.0.1:8174/"
print("Integration mode:", MODE, flush=True)
ASSETS = ["index.html","styles.css","app.js","photo.js","court.svg","art/party-hero.webp","art/party-entry-full.webp","art/entry-letter-heading.webp","art/entry-letter-join.webp","art/party-reveal.webp","art/peek-zaizai.webp","art/peek-chow.webp","art/gift-bow.webp","art/huninn-party.ttf","vendor/qrcode.js"]
ASSETS += [f"art/dolls/doll{i}.webp" for i in range(1,17)]

def private_objects():
    status = json.loads(subprocess.check_output(["supabase","status","-o","json"],stderr=subprocess.DEVNULL))
    assert status["API_URL"].rstrip("/") == GATEWAY
    service = status["SERVICE_ROLE_KEY"]
    anon = status["ANON_KEY"]
    # Resolve synthetic fixtures from the isolated database without printing object keys.
    sql = "select name from storage.objects where bucket_id='plate-private' and split_part(name,'/',3)='gift'"
    paths = subprocess.check_output(["docker","exec","supabase_db_christmas-badminton-game","psql","-U","postgres","-d","postgres","-Atc",sql],text=True).splitlines()
    assert len(paths) >= 13, len(paths)
    no_receipts = sql.replace("='gift'","in ('original','redacted')")
    unexpected = subprocess.check_output(["docker","exec","supabase_db_christmas-badminton-game","psql","-U","postgres","-d","postgres","-Atc",no_receipts],text=True).splitlines()
    assert unexpected == []
    for path in paths:
        url = GATEWAY + "/storage/v1/object/authenticated/plate-private/" + path
        req = Request(url,headers={"apikey":service,"Authorization":"Bearer "+service})
        with urlopen(req) as response:
            with Image.open(BytesIO(response.read())) as im:
                assert im.width>0 and im.height>0
    for suffix in ["authenticated/plate-private/"+paths[0],"public/plate-private/"+paths[0]]:
        req = Request(GATEWAY+"/storage/v1/object/"+suffix,headers={"apikey":anon,"Authorization":"Bearer "+anon})
        try: urlopen(req)
        except HTTPError as err: assert err.code in (400,401,403,404)
        else: raise AssertionError("Unexpected private object access")
    print("PASS real Storage private gift photos only, stage projections and denied anonymous access")

if __name__=="__main__":
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp)/"christmas-badminton-game"
        for name in ASSETS:
            dest=root/name
            dest.parent.mkdir(parents=True,exist_ok=True)
            dest.write_bytes((ROOT/name).read_bytes())
        (root/"game-config.js").write_text("window.PLATE_API="+json.dumps(API)+";")
        server=ThreadingHTTPServer(("127.0.0.1",8173),partial(SimpleHTTPRequestHandler,directory=tmp))
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:
            with sync_playwright() as pw:
                chromium=pw.chromium.launch()
                run(chromium,True)
                run(chromium,False)
                conflict(chromium)
                chromium.close()
                webkit=pw.webkit.launch()
                run(webkit,True)
                webkit.close()
            asyncio.run(large_run())
            private_objects()
        finally: server.shutdown()
