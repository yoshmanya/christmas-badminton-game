"""Assemble a separate ephemeral Supabase fixture. Never deploy or activate."""
from pathlib import Path
import sys
src=Path(__file__).resolve().parent
root=src.parent.parent
slot=sys.argv[2] if len(sys.argv)>2 else "media"
if slot not in ("media","ui"):raise SystemExit("限本次的兩個隔離案例")
slug=f"plate-{slot}-1209"
schema=slug.replace("-","_")
dest=Path(sys.argv[1]).resolve()
if dest.is_relative_to(root): raise SystemExit("選擇工作樹外的新目錄")
dest.mkdir(mode=0o700)
fn=dest/"supabase/functions"/slug
fn.mkdir(parents=True)
def emit(name,source,changes=()):
    data=source.read_text()
    for old,new in changes:
        assert old in data
        data=data.replace(old,new)
    (fn/name).write_text(data)
engine="supabase/functions/plate-game/engine.mjs"
emit("engine.mjs",root/engine)
emit("access.mjs",src.parent/"access.mjs",[("../"+engine,"./engine.mjs")])
emit("storage.mjs",src/"storage.mjs",[("../../"+engine,"./engine.mjs"),("plate-media-1209",slug)])
emit("samples.json",src/"samples.json")
emit("index.ts",src.parent/"index.ts",[('import {privateApi}', 'import {syntheticMedia} from "./storage.mjs";\nimport {privateApi}'),('plate_trial_1208_access',schema+'_access'),('}));','},syntheticMedia(url,key)));')])
sql=(src.parent/"install.sql").read_text().replace("plate_trial_1208",schema)
guard="""do $$ begin
if exists(select 1 from pg_policies where schemaname='storage' and tablename in ('objects','buckets'))
or (select count(*) from pg_class where oid in ('storage.objects'::regclass,'storage.buckets'::regclass) and relrowsecurity)<>2
then raise exception 'Storage isolation cannot be confirmed'; end if; end $$;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('plate-media-1209','plate-media-1209',false,256,array['image/png']);
"""
(dest/"install.sql").write_text(sql.replace("commit;",guard.replace("plate-media-1209",slug)+"commit;"))
(dest/"close.sql").write_text((src.parent/"close.sql").read_text().replace("plate_trial_1208",schema))
