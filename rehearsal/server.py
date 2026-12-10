"""限制在 loopback 的隔離彩排服務。"""
import argparse
import base64
import hashlib
import json
import secrets
import sys
import signal
from ipaddress import IPv4Address, IPv4Network
import subprocess
from threading import Lock
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit, parse_qs
from reportlab.graphics.barcode.qrencoder import QRCode, QRErrorCorrectLevel
import re
from io import BytesIO
from PIL import Image, ImageOps
from rules import evaluate

ROOT = Path(__file__).resolve().parents[1]
ASSETS = {"/":"index.html", "/styles.css":"styles.css", "/app.js":"app.js", "/photo.js":"photo.js", "/court.svg":"court.svg", "/art/party-hero.webp":"art/party-hero.webp", "/art/party-entry-full.webp":"art/party-entry-full.webp", "/art/entry-letter-heading.webp":"art/entry-letter-heading.webp", "/art/entry-letter-join.webp":"art/entry-letter-join.webp", "/art/party-reveal.webp":"art/party-reveal.webp", "/art/peek-zaizai.webp":"art/peek-zaizai.webp", "/art/peek-chow.webp":"art/peek-chow.webp", "/art/gift-bow.webp":"art/gift-bow.webp", "/art/huninn-party.ttf":"art/huninn-party.ttf", "/vendor/qrcode.js":"vendor/qrcode.js", "/game-config.js":"game-config.js"}
ASSETS.update({f"/art/dolls/doll{i}.webp": f"art/dolls/doll{i}.webp" for i in range(1,17)})


def require(ok, message):
    if not ok:
        raise ValueError(message)


def picture(value):
    data = base64.b64decode(value, validate=True)
    require(len(data) <= 2000000, "圖片過大")
    with Image.open(BytesIO(data)) as image:
        require(image.width * image.height <= 12000000, "圖片解析度過高")
        image = ImageOps.exif_transpose(image).convert("RGB")
        image.thumbnail((900, 900))
        out = BytesIO()
        image.save(out, "JPEG", quality=80)
    return "data:image/jpeg;base64," + base64.b64encode(out.getvalue()).decode()


def amount(value):
    require(type(value) is int and 0 <= value <= 10000000, "請填有效整數金額")
    return value


def result(g, r):
    remaining = [p for p in g["players"] if p != r["owner"] and p not in g["awards"]]
    available = set(g["players"]) - set(g["awards"].values())
    return evaluate(g["players"][r["owner"]]["price"], r["guesses"], r["owner"], remaining, available)


def view(g, who):
    r = g["round"]
    state = dict(room=g["room"], who=who, paused=g["paused"], open=g["open"], awards=g["awards"],
                 players={k:dict(name=v["name"],ready="price" in v) for k,v in g["players"].items()})
    if who == "host":
        state["log"] = g["log"]
    if r:
        gift = g["players"][r["owner"]]
        public = dict(owner=r["owner"], stage=r["stage"], photo=gift["photo"], submitted=list(r["guesses"]))
        if r["stage"] >= 1:
            public["price"] = gift["price"]
        if r["stage"] >= 2:
            public.update(guesses=r["guesses"], closest=r["closest"], feasible=r["feasible"], blocked=[p for p in r["closest"] if p not in r["feasible"]], winner=r.get("winner"))
        if r["stage"] == 2 and r.get("duel"):
            duel = r["duel"]
            public["duel"] = dict(players=duel["players"], turn=duel["turn"],
                                  voted=list(duel["votes"]), victor=duel.get("victor"))
        if r["stage"] == 3:
            public.update(average=r["average"], king=r["king"], receipt=r.get("public_receipt"))
        state["round"] = public
    return state


def mutate(g, who, b):
    a = b["action"]
    r = g["round"]
    host = who == "host"
    if a == "view":
        return
    if a in ("pause","resume","open","close"):
        require(host,"限主持人")
        if a in ("pause","resume"):
            g["paused"] = a == "pause"
        else:
            g["open"] = a == "open"
    else:
        require(not g["paused"],"遊戲已暫停")
        if a == "gift":
            require(not host and g["open"] and not g["started"],"登記已關閉")
            g["players"][who].update(price=amount(b["price"]),photo=picture(b["photo"]),original=picture(b["proof"]))
        elif a == "start":
            p = b["id"]
            require(host and (not r or r["stage"] == 3) and p in g["players"] and p not in g["awards"],"無法開局")
            require(all("price" in v for v in g["players"].values()),"尚有禮物未登記")
            g.update(started=True,open=False)
            g["round"] = dict(owner=p,stage=0,guesses={},id=secrets.token_hex(8))
        else:
            require(r and b.get("round_id") == r["id"], "回合已變更，請重新整理")
            stage = r["stage"]
            if a == "guess":
                require(not host and who != r["owner"] and stage == 0,"目前不能猜價")
                v = amount(b["price"])
                require(who not in r["guesses"] or r["guesses"][who] == v,"猜價已鎖定")
                r["guesses"][who] = v
            elif a == "unlock":
                require(host and stage == 0,"無法解鎖")
                r["guesses"].pop(b["id"],None)
            elif a == "price":
                require(host and stage == 0,"無法揭曉")
                r["stage"] = 1
            elif a == "guesses":
                require(host and stage == 1,"請先揭曉實付")
                avg, closest, feasible = result(g,r)
                r.update(stage=2,closest=closest,feasible=sorted(feasible),average=float(avg) if avg is not None else None,
                         king=avg is not None and avg < g["players"][r["owner"]]["price"])
                r["duel"] = dict(players=closest,votes={},turn=1) if len(closest)>1 else None
            elif a == "rps":
                duel = r.get("duel")
                require(stage == 2 and duel and not r.get("winner") and not duel.get("victor") and who in duel["players"],"目前無法出拳")
                hand = b["hand"]
                require(hand in ("剪刀","石頭","布") and b.get("turn") == duel["turn"],"請更新猜拳局次")
                require(who not in duel["votes"] or duel["votes"][who] == hand,"本次已出拳")
                duel["votes"][who] = hand
                if len(duel["votes"]) == len(duel["players"]):
                    hands = set(duel["votes"].values())
                    if len(hands) == 2:
                        beats = {"剪刀":"布","布":"石頭","石頭":"剪刀"}
                        duel["players"] = [p for p,h in duel["votes"].items() if beats[h] in hands]
                    if len(duel["players"]) == 1:
                        duel["victor"] = duel["players"][0]
                    duel.update(votes={},turn=duel["turn"]+1)
            elif a == "award":
                p = b["id"]
                require(host and stage == 2 and not r.get("winner") and p in r["feasible"],"得獎資格或剩餘配對不成立")
                duel = r.get("duel")
                require(b.get("manual") is True or (p in r["closest"] and (not duel or duel.get("victor") == p)), "請明確確認手動指定")
                r.update(winner=p)
                g["awards"][r["owner"]] = p
            elif a == "average":
                require(host and stage == 2 and r.get("winner"),"請先確認得獎者")
                r["stage"] = 3
            elif a == "skip_round":
                require(host and stage in (0,1,2) and not r.get("winner"),"此局已有得獎者")
                g["round"] = None
            elif a == "reopen":
                require(host and stage in (1,2) and not r.get("winner"),"請先撤銷結算")
                r["stage"] = 0
            elif a == "correct":
                require(host and stage in (1,2) and not r.get("winner"),"揭曉後才可修正實付")
                g["players"][r["owner"]]["price"] = amount(b["price"])
                r["stage"] = 1
            elif a == "undo":
                require(host and stage in (2,3) and r.get("winner"),"無可撤銷的結算")
                del g["awards"][r["owner"]]
                r.pop("public_receipt",None)
                r.pop("winner",None)
                r["stage"] = 2
            elif a == "receipt":
                require(who == r["owner"] and stage == 3 and b.get("confirm") is True,"限主人確認遮蔽版本")
                replacement = picture(b["replacement"])
                require(replacement != g["players"][who]["original"],"請另選已遮蔽版本")
                r["public_receipt"] = replacement
            else:
                raise ValueError("未知操作")
    g["log"].append({"actor":who,"action":a})


class Handler(BaseHTTPRequestHandler):
    def send(self, status, data, mime, cookie=None):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Cache-Control","no-store")
        self.send_header("X-Content-Type-Options","nosniff")
        if cookie:
            self.send_header("Set-Cookie","session="+cookie+"; Path=/; HttpOnly; SameSite=Strict")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if urlsplit(self.path).path == "/join-qr":
            code = parse_qs(urlsplit(self.path).query).get("room",[""])[0]
            if not re.fullmatch(r"[0-9A-F]{6}",code):
                return self.send_error(400)
            qr = QRCode(None,QRErrorCorrectLevel.M)
            qr.addData(f"{self.server.join_origin}/?room={code}")
            qr.make()
            n = qr.getModuleCount()
            path = "".join(f"M{x+4} {y+4}h1v1h-1z" for y in range(n) for x in range(n) if qr.isDark(y,x))
            svg = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {n+8} {n+8}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d="{path}"/></svg>'
            return self.send(200,svg.encode(),"image/svg+xml")
        target = ASSETS.get(urlsplit(self.path).path)
        if target and (ROOT/target).exists():
            mime = {".html":"text/html; charset=utf-8",".js":"application/javascript",".css":"text/css",".svg":"image/svg+xml",".webp":"image/webp",".ttf":"font/ttf"}[Path(target).suffix]
            return self.send(200,(ROOT/target).read_bytes(),mime)
        self.send_error(404)

    def store(self, **message):
        child = self.server.database
        child.stdin.write(json.dumps(message)+"\n")
        child.stdin.flush()
        response = json.loads(child.stdout.readline())
        require("error" not in response,"資料庫操作失敗")
        return response

    def do_POST(self):
        try:
            require(self.path == "/api" and self.headers.get_content_type() == "application/json","請求格式錯誤")
            size = int(self.headers.get("Content-Length",0))
            require(0 < size <= 4500000,"資料過大")
            b = json.loads(self.rfile.read(size))
            cookie = SimpleCookie(self.headers.get("Cookie",""))
            token = cookie["session"].value if "session" in cookie else ""
            fresh = None
            a = b["action"]
            with self.server.lock:
                code = b.get("room","")
                if a == "create":
                    code = secrets.token_hex(3).upper()
                    g = dict(room=code,players={},tokens={},awards={},log=[],round=None,open=True,started=False,paused=False)
                    who = "host"
                else:
                    row = self.store(code=code)["state"]
                    require(row,"找不到房間")
                    g = json.loads(row)
                    if a == "join":
                        name = str(b["name"]).strip()
                        require(g["open"] and not g["started"] and not g["paused"] and 0 < len(name) <= 24,"目前無法加入")
                        who = secrets.token_hex(6)
                        g["players"][who] = dict(name=name)
                    else:
                        who = g["tokens"].get(hashlib.sha256(token.encode()).hexdigest())
                        require(who,"請重新加入")
                        mutate(g,who,b)
                if a in ("create","join"):
                    fresh = secrets.token_urlsafe(32)
                    g["tokens"][hashlib.sha256(fresh.encode()).hexdigest()] = who
                if a != "view":
                    self.store(code=code,state=json.dumps(g))
                data = view(g,who)
                if g["round"]:
                    data["round"]["id"] = g["round"]["id"]
            self.send(200,json.dumps(data).encode(),"application/json",fresh)
        except (ValueError,KeyError,TypeError,OSError) as e:
            self.send(400,json.dumps({"error":str(e) if type(e) is ValueError else "資料格式無效"}).encode(),"application/json")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--database",required=True)
    parser.add_argument("--port",type=int,default=8172)
    parser.add_argument("--bind",default="127.0.0.1")
    args = parser.parse_args()
    addr = IPv4Address(args.bind)
    if not (addr.is_loopback or any(addr in IPv4Network(net) for net in ("10.0.0.0/8","172.16.0.0/12","192.168.0.0/16"))):
        parser.error("請選本機或私人區網位址")
    server = ThreadingHTTPServer((args.bind,args.port),Handler)
    server.join_origin = f"http://{args.bind}:{args.port}"
    server.lock = Lock()
    with subprocess.Popen(["node",str(ROOT/"rehearsal/store.mjs"),args.database],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True) as child:
        server.database = child
        signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
        try:
            server.serve_forever()
        finally:
            child.stdin.close()
            child.wait()
