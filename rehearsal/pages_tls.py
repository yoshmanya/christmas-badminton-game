"""Loopback HTTPS termination for the real Deno and Supabase CLI integration."""
import base64
import hashlib
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import ssl
import subprocess
import threading
import time
from urllib.error import HTTPError
from urllib.request import Request, urlopen

GATEWAY="http://127.0.0.1:54321"
def status():
    config=json.loads(subprocess.check_output(["supabase","status","-o","json"],stderr=subprocess.DEVNULL))
    assert config["API_URL"].rstrip("/")==GATEWAY
    return config

class EdgeTLS(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def forward(self):
        if self.path!="/functions/v1/plate-game":self.send_error(404);return
        with_conn=http.client.HTTPConnection("127.0.0.1",8174,timeout=30)
        try:
            body=self.rfile.read(int(self.headers.get("Content-Length",0)))
            headers={k:v for k,v in self.headers.items() if k.lower() in {"origin","content-type","apikey","x-game-session","x-host-pass","access-control-request-headers","access-control-request-method"}}
            with_conn.request(self.command,self.path,body,headers)
            res=with_conn.getresponse()
            self.send_response(res.status)
            for k,v in res.getheaders():
                if k.lower().startswith("access-control-") or k.lower() in ("content-type","cache-control","vary"):self.send_header(k,v)
            self.end_headers();self.wfile.write(res.read())
        finally:with_conn.close()
    do_OPTIONS=do_POST=forward

def start_stack(stack,server,folder,password):
    config=status()
    public=config["PUBLISHABLE_KEY"]
    assert public.startswith("sb_publishable_")
    cert,key=(str(Path(folder)/n) for n in ("cert.pem","key.pem"))
    subprocess.run(["openssl","req","-x509","-newkey","rsa:2048","-nodes","-days","1","-subj","/CN=127.0.0.1","-addext","subjectAltName=IP:127.0.0.1","-keyout",key,"-out",cert],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,check=True)
    pub=subprocess.check_output(["openssl","x509","-in",cert,"-pubkey","-noout"])
    der=subprocess.check_output(["openssl","pkey","-pubin","-outform","DER"],input=pub)
    pin=base64.b64encode(hashlib.sha256(der).digest()).decode()
    ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);ctx.load_cert_chain(cert,key)
    server.socket=ctx.wrap_socket(server.socket,server_side=True)
    origin=f"https://127.0.0.1:{server.server_port}"
    edge=stack.enter_context(ThreadingHTTPServer(("127.0.0.1",0),EdgeTLS))
    edge.socket=ctx.wrap_socket(edge.socket,server_side=True)
    proc=subprocess.Popen(["deno","run","--allow-env","--allow-read","--allow-net=127.0.0.1","supabase/functions/plate-game/index.ts"],env={**os.environ,"PLATE_LOOPBACK_TEST":"1","GAME_SITE_ORIGIN":origin,"PLATE_PUBLISHABLE_KEY":public,"PLATE_HOST_PASS":password,"SUPABASE_URL":GATEWAY,"SUPABASE_SERVICE_ROLE_KEY":config["SERVICE_ROLE_KEY"]})
    stack.callback(proc.wait);stack.callback(proc.terminate)
    for _ in range(300):
        if proc.poll() is not None:raise RuntimeError("Deno startup failed")
        try:
            with urlopen(Request("http://127.0.0.1:8174/",method="OPTIONS"),timeout=1):break
        except OSError:time.sleep(.15)
    else:raise RuntimeError("Deno readiness timeout")
    threading.Thread(target=edge.serve_forever,daemon=True).start();stack.callback(edge.shutdown)
    return origin,f"https://127.0.0.1:{edge.server_port}/functions/v1/plate-game",public,pin

def verify_storage(room,who):
    config=status()
    headers={"apikey":config["SERVICE_ROLE_KEY"],"authorization":"Bearer "+config["SERVICE_ROLE_KEY"]}
    for kind in ("gift","original","redacted"):
        prefix=f"{room}/{who}/{kind}"
        req=Request(GATEWAY+"/storage/v1/object/list/plate-private",data=json.dumps({"prefix":prefix}).encode(),headers={**headers,"content-type":"application/json"})
        with urlopen(req) as res:rows=json.load(res)
        if kind!="gift":
            assert rows==[], "Activity must never store purchase proof"
            continue
        assert len(rows)==1 and rows[0]["metadata"]["size"]>0
        path="plate-private/"+prefix+"/"+rows[0]["name"]
        with urlopen(Request(GATEWAY+"/storage/v1/object/authenticated/"+path,headers=headers)) as res:assert len(res.read())==rows[0]["metadata"]["size"]
        for route in ("authenticated","public"):
            anon=config["ANON_KEY"]
            try:
                with urlopen(Request(GATEWAY+"/storage/v1/object/"+route+"/"+path,headers={"apikey":anon,"authorization":"Bearer "+anon})):pass
            except HTTPError as error:assert error.code in (400,401,403,404)
            else:raise AssertionError("Private object was readable")
    print("PASS hosted-style HTTPS entry with real Deno index.ts, CLI publishable key, PostgREST and private gift photo only; direct reads denied",flush=True)
