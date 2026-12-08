"""Stage a self-contained CLI workdir off-repository. No network or deployment."""
from pathlib import Path
import shutil
import sys

src=Path(__file__).resolve().parent
dest=Path(sys.argv[1]).resolve()
if dest.is_relative_to(src.parent): raise SystemExit("請指定工作樹外的新目錄")
dest.mkdir(mode=0o700)
fn=dest/"supabase/functions/plate-trial-1208"
fn.mkdir(parents=True)
shutil.copy(src/"index.ts",fn)
engine=src.parent/"supabase/functions/plate-game/engine.mjs"
shutil.copy(engine,fn)
(fn/"access.mjs").write_text((src/"access.mjs").read_text().replace("../supabase/functions/plate-game/engine.mjs","./engine.mjs"))
(dest/"supabase/config.toml").write_text('project_id = "plate-trial-1208"\n[functions.plate-trial-1208]\nverify_jwt = true\n')
for name in ["install.sql","close.sql","remove.sql"]:
    shutil.copy(src/name,dest/name)
