"""Prepare a new local owner-only directory. No network, no tokens on stdout."""
import hashlib
import json
import os
from pathlib import Path
import secrets
import struct
import sys
import zlib
from datetime import datetime, timedelta, timezone

def sample(rgb):
    def chunk(kind, data):
        return struct.pack(">I",len(data))+kind+data+struct.pack(">I",zlib.crc32(kind+data))
    header=struct.pack(">IIBBBBB",8,8,8,2,0,0,0)
    pixels=(b"\0"+bytes(rgb)*8)*8
    return b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",header)+chunk(b"IDAT",zlib.compress(pixels))+chunk(b"IEND",b"")

def prepare(dest):
    dest=dest.resolve()
    if dest.is_relative_to(Path(__file__).resolve().parents[1]):
        raise SystemExit("請選工作樹外的全新私人目錄")
    os.umask(0o077);dest.mkdir(mode=0o700)
    seats=[]
    for label in ("host","owner","guesser"):
        token=secrets.token_hex(32)
        (dest/(label+".pass")).write_text(token)
        seats.append({"digest":hashlib.sha256(token.encode()).hexdigest()})
    expires=(datetime.now(timezone.utc)+timedelta(minutes=60)).isoformat()
    (dest/"seats.json").write_text(json.dumps({"expires":expires,"seats":seats}))
    for name,color in [("gift",(0,128,0)),("proof",(255,0,0)),("replacement",(0,0,255))]:
        (dest/(name+".png")).write_bytes(sample(color))

if __name__=="__main__":prepare(Path(sys.argv[1]))
