"""Explicit opt-in smoke test of the single synthetic rehearsal endpoint."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import httpx
import json
import sys
import time

base=Path(sys.argv[1])
mode=sys.argv[2]
endpoint="https://ykrfipdvpfvnqyagpgew.supabase.co/functions/v1/plate-trial-1208"
client=httpx.Client(timeout=50,limits=httpx.Limits(max_connections=20,max_keepalive_connections=20,keepalive_expiry=120))
actors=["host",*(f"P{i:03}" for i in range(1,17))]
def request(actor,action,expected=200,**fields):
    headers={"Content-Type":"application/json","Authorization":"Bearer "+(base/"gateway").read_text().strip()}
    if actor: headers["x-rehearsal-pass"]=(base/"passes"/actor).read_text().strip()
    for attempt in range(3):
        try:
            response=client.post(endpoint,json=dict(action=action,**fields),headers=headers)
            status=response.status_code
            data=response.json() if status==200 else {}
        except httpx.TransportError:
            if action in ("view","guess") and attempt<2:continue
            raise RuntimeError(f"{action}: transport interrupted; resume after checking room state") from None
        if status==429 and attempt==0 and expected!=429:
            time.sleep(61)
            continue
        if status!=expected: raise RuntimeError(f"{action}: expected {expected}, received {status}")
        return data
    raise RuntimeError("request limit")
if mode in ("closed","before"):
    request(None,"view",403)
    request("host","create",403)
    request("P001","view",403)
    print("PASS closed: JWT alone, host create and player view denied")
elif mode in ("run","resume"):
    request(None,"view",403)
    request(actors[1],"create",403)
    if mode=="run":request("host","create")
    request("host","create",409)
    with ThreadPoolExecutor(max_workers=5) as pool:
        if mode=="run":
            list(pool.map(lambda a:request(a,"join"),actors[1:]))
            list(pool.map(lambda a:request(a,"gift",price=500),actors[1:]))
        for number in range(16):
            owner=actors[number+1]
            winner=actors[1+(number+1)%16]
            game=request("host","view")
            current=game.get("round")
            if owner in game["awards"] and (not current or current["owner"]!=owner):
                assert game["awards"][owner]==winner
                continue
            if not current or current["owner"]!=owner:
                current=request("host","start",id=owner)["round"]
            r=current["id"]
            if current["stage"]==0:
                voters=[a for a in actors[1:] if a!=owner and a not in current["submitted"]]
                list(pool.map(lambda a:request(a,"guess",price=500 if a==winner else 550,round_id=r),voters))
                snapshots=list(pool.map(lambda a:request(a,"view"),actors))
                assert all(len(s["round"]["submitted"])==15 and "price" not in s["round"] and "guesses" not in s["round"] for s in snapshots)
                request(owner,"receipt",400,round_id=r,confirm=True)
                current=request("host","price",round_id=r)["round"]
            if current["stage"]==1:
                current=request("host","guesses",round_id=r)["round"]
            if current["stage"]==2:
                assert current["closest"]==[winner] and "average" not in current
                if not current.get("winner"):request("host","award",round_id=r,id=winner)
                request("host","award",400,round_id=r,id=winner)
                current=request("host","average",round_id=r)["round"]
            assert current["average"] > 500 and current["king"] is False
            if current["receipt"] is None:
                assert request(owner,"receipt",round_id=r,confirm=True)["round"]["receipt"]=="fixture:approved-redaction"
            print(f"PASS round {number+1}/16",flush=True)
    last=request("host","view")
    assert len(set(last["awards"].values()))==16
    print("PASS 16 players; 240 guesses; 272 masked reads; 16 unique awards; 16 replay denials")
else: raise SystemExit("expected before, run, or closed")
