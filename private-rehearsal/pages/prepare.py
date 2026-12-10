from pathlib import Path
import shutil,sys
src=Path(__file__).resolve().parent
root=src.parents[1]
dest=Path(sys.argv[1]).resolve()
if dest.is_relative_to(root):raise SystemExit("stage outside repository")
dest.mkdir(mode=0o700)
site=dest/"site";site.mkdir()
for name in ["styles.css","photo.js","court.svg","art","vendor"]:
    path=root/name
    if path.is_dir():shutil.copytree(path,site/name)
    else:shutil.copy(path,site/name)
(site/"index.html").write_text((root/"index.html").read_text().replace('<script src="game-config.js"></script>','<meta name="referrer" content="no-referrer">').replace('<script src="app.js"></script>','<script src="gate.js"></script>'))
(site/"app.js").write_text((root/"app.js").read_text().replace('res=await fetch(endpoint,{method:"POST",headers,body,signal:controller.signal});','res=await window.plateTrialSend(body);').replace('sessionStorage.room','sessionStorage.plateTrialRoom').replace('sessionStorage.plateSession','sessionStorage.plateTrialSession'))
shutil.copy(src/"gate.js",site);shutil.copy(src.parent/"media/samples.json",site)
for kind,room in [("check","121001"),("owner","121002")]:
    slug="plate-"+kind+"-1210";schema=slug.replace("-","_")
    target=dest/kind;target.mkdir()
    fn=target/"function";fn.mkdir()
    shutil.copy(root/"supabase/functions/plate-game/engine.mjs",fn)
    shutil.copy(site/"samples.json",fn)
    (fn/"storage.mjs").write_text((src.parent/"media/storage.mjs").read_text().replace("../../supabase/functions/plate-game/engine.mjs","./engine.mjs").replace("plate-media-1209",slug))
    a=(src.parent/"access.mjs").read_text().replace("../supabase/functions/plate-game/engine.mjs","./engine.mjs").replace('room("120800")','room("'+room+'")').replace('create:[],join:[]','seat:[],create:[],join:[]').replace('let stored=false;','if(b.action==="seat")return reply(200,{actor:snap.actor,enrolled:!!snap.game && (snap.actor==="host" || Object.hasOwn(snap.game.players,snap.actor))});\n      let stored=false;')
    (fn/"access.mjs").write_text(a)
    (fn/"index.ts").write_text((src/"edge.ts").read_text().replace("TRIAL_RPC",schema+"_access"))
    sql=(src.parent/"install.sql").read_text().replace("plate_trial_1208",schema)
    if kind=="owner":sql=sql.replace("p.used>=600","p.used>=5500")
    gate="""do $$ begin
if exists(select 1 from pg_policies where schemaname='storage' and tablename in ('objects','buckets'))
or (select count(*) from pg_class where oid in ('storage.objects'::regclass,'storage.buckets'::regclass) and relrowsecurity)<>2
then raise exception 'Storage isolation unavailable'; end if; end $$;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('SLUG','SLUG',false,256,array['image/png']);
"""
    (target/"install.sql").write_text(sql.replace("commit;",gate.replace("SLUG",slug)+"commit;"))
    (target/"close.sql").write_text((src.parent/"close.sql").read_text().replace("plate_trial_1208",schema))
