"""Generate local credentials in a NEW private directory; never contact a service."""
import hashlib
import os
from pathlib import Path
import secrets
import sys

def issue(destination):
    destination=destination.resolve()
    if destination.is_relative_to(Path(__file__).resolve().parents[1]):
        raise SystemExit("通行證只能存放在工作樹外的全新私有目錄")
    os.umask(0o077)
    destination.mkdir(mode=0o700)
    statements = ["begin;", "lock table plate_trial_1208.control in exclusive mode;"]
    for actor in ["host", *(f"P{i:03}" for i in range(1,17))]:
        token = secrets.token_hex(32)
        (destination / actor).write_text(token)
        digest = hashlib.sha256(token.encode()).hexdigest()
        statements.append(f"insert into plate_trial_1208.passes(digest,actor) values ('{digest}','{actor}');")
    statements.extend(["update plate_trial_1208.control set enabled=true where singleton and expires>clock_timestamp();","commit;"])
    (destination / "activate.sql").write_text("\n".join(statements)+"\n")

if __name__ == "__main__":
    issue(Path(sys.argv[1]))
