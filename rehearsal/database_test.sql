-- Fixture database only. All setup below rolls back.
begin;
grant usage on schema storage to anon, authenticated;
grant select,insert on storage.objects to anon, authenticated;
create policy fixture_other_buckets on storage.objects for all to anon,authenticated using(true) with check(true);
insert into storage.objects(bucket_id) values('plate-private'),('fixture-other');
set local role anon;
do $$begin
  if (select count(*) from storage.objects) <> 1 or exists(select from storage.objects where bucket_id='plate-private')
  then raise exception 'unexpected object visibility'; end if;
  begin
    insert into storage.objects(bucket_id) values ('plate-private');
    raise exception 'unexpected private upload';
  exception when insufficient_privilege then null; end;
end$$;
set local role authenticated;
do $$begin
  if exists(select from storage.objects where bucket_id='plate-private') then raise exception 'unexpected private read'; end if;
  begin
    perform public.plate_read('FFFFFF');
    raise exception 'unexpected room RPC';
  exception when insufficient_privilege then null; end;
end$$;
set local role service_role;
do $$begin
  if not public.plate_commit('FFFFFF',-1,'{"round":1}') then raise exception 'create failed'; end if;
  if not public.plate_commit('FFFFFF',0,'{"round":2}') then raise exception 'first update failed'; end if;
  if public.plate_commit('FFFFFF',0,'{"round":3}') then raise exception 'stale write accepted'; end if;
  if public.plate_read('FFFFFF')->'state' <> '{"round":2}'::jsonb then raise exception 'unexpected state'; end if;
end$$;
rollback;
