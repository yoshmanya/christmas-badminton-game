"""Private subprocess transport for the fixed, isolated hosted function."""
import json
import os
from pathlib import Path
import re
import sys
import httpx

stage=Path(sys.argv[1])
actor=sys.argv[2]
assert actor=="host" or re.fullmatch(r"P0(?:0[1-9]|1[0-6])",actor)
slot=os.environ.get("PLATE_MEDIA_CASE","media")
assert slot in ("media","ui")
response=httpx.post("https://ykrfipdvpfvnqyagpgew.supabase.co/functions/v1/plate-"+slot+"-1209",
    headers={"Authorization":"Bearer "+(stage/"gateway").read_text().strip(),
             "x-rehearsal-pass":(stage/"passes"/actor).read_text().strip()},
    json=json.load(sys.stdin),timeout=45)
print(json.dumps([response.status_code,response.json() if response.is_success else {}]))
