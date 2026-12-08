"""Explicit opt-in smoke test of the single synthetic rehearsal endpoint."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen
import json
import sys
import time

base=Path(sys.argv[1])
mode=sys.argv[2]
endpoint="https://ykrfipdvpfvnqyagpgew.supabase.co/functions/v1/plate-trial-1208"
actors=["host",*(f"P{i:03}" for i in range(1,17))]
def request(actor,action,expected=200,**fields):
    headers={"Content-Type":"application/json","Authorization":"Bearer "+(base/"gateway").read_text().strip()}
    if actor: headers["x-rehearsal-pass"]=(base/"passes"/actor).read_text().strip()
    for attempt in range(2):
        try:
            with urlopen(Request(endpoint,data=json.dumps(dict(action=action,**fields)).encode(),headers=headers),timeout=30) as result:
                status=result.status
                data=json.load(result)
        except HTTPError as exc:
            status=exc.code
            data={}
        if status==429 and attempt==0 and expected!=429:
            time.sleep(61)
            continue
        if status!=expected: raise RuntimeError(f"{action}: expected {expected}, received {status}")
        return data
    raise RuntimeError("request limit")
if mode in ("closed","before"):
    request(None,"view",403)
    request("host","create",403)
    print("PASS closed: JWT alone and issued host pass denied")
elif mode=="run":
    request(None,"view",403)
    request(actors[1],"create",403)
    request("host","create")
    request("host","create",409)
    with ThreadPoolExecutor(max_workers=5) as pool:
        list(pool.map(lambda a:request(a,"join"),actors[1:]))
        list(pool.map(lambda a:request(a,"gift",price=500),actors[1:]))
        for number in range(16):
            owner=actors[number+1]
            winner=actors[1+(number+1)%16]
            game=request("host","start",id=owner)
            r=game["round"]["id"]
            voters=[a for a in actors[1:] if a!=owner]
            list(pool.map(lambda a:request(a,"guess",price=500 if a==winner else 550,round_id=r),voters))
            snapshots=list(pool.map(lambda a:request(a,"view"),actors))
            assert all(len(s["round"]["submitted"])==15 and "price" not in s["round"] and "guesses" not in s["round"] for s in snapshots)
            request(owner,"receipt",400,round_id=r,confirm=True)
            request("host","price",round_id=r)
            shown=request("host","guesses",round_id=r)["round"]
            assert shown["closest"]==[winner] and "average" not in shown
            request("host","award",round_id=r,id=winner)
            request("host","award",400,round_id=r,id=winner)
            last=request("host","average",round_id=r)
            assert last["round"]["king"] and last["round"]["receipt"] is None
            assert request(owner,"receipt",round_id=r,confirm=True)["round"]["receipt"]=="fixture:approved-redaction"
            print(f"PASS round {number+1}/16",flush=True)
    assert len(set(last["awards"].values()))==16
    print("PASS 16 players; 240 guesses; 272 masked reads; 16 unique awards; 16 replay denials")
else: raise SystemExit("expected before, run, or closed")
