begin;
-- Name collisions must abort the entire installation.
create schema plate_trial_1208;
revoke all on schema plate_trial_1208 from public, anon, authenticated, service_role;
create table plate_trial_1208.control (
  singleton boolean primary key check(singleton), enabled boolean not null default false,
  installed timestamptz not null default clock_timestamp(),
  expires timestamptz not null default statement_timestamp()+interval '2 hours',
  check(expires<=installed+interval '2 hours'),
  revision bigint not null default 0, game jsonb
);
insert into plate_trial_1208.control(singleton) values(true);
create table plate_trial_1208.passes (
  digest text primary key check(digest ~ '^[a-f0-9]{64}$'),
  actor text unique not null check(actor='host' or actor ~ '^P[0-9]{3}$'),
  used integer not null default 0,
  minute_at timestamptz not null default '-infinity', minute_used integer not null default 0
);
revoke all on all tables in schema plate_trial_1208 from public, anon, authenticated, service_role;
create function public.plate_trial_1208_access(pass_hash text, operation text, expected bigint default null, proposed jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c plate_trial_1208.control; p plate_trial_1208.passes; tick timestamptz;
begin
  select * into c from plate_trial_1208.control where singleton for update;
  tick:=clock_timestamp();
  if not found or not c.enabled or tick>=c.expires then return '{"status":403}'; end if;
  select * into p from plate_trial_1208.passes where digest=pass_hash;
  if not found then return '{"status":403}'; end if;
  if operation='admit' then
    if p.minute_at<=tick-interval '60 seconds' then p.minute_at:=tick; p.minute_used:=0; end if;
    if p.used>=600 or p.minute_used>=60 then return '{"status":429}'; end if;
    update plate_trial_1208.passes set used=used+1,minute_used=p.minute_used+1,minute_at=p.minute_at where digest=pass_hash;
  elsif operation='commit' then
    if expected<>c.revision or expected is null then return '{"status":409}'; end if;
    if proposed is null then return '{"status":400}'; end if;
    update plate_trial_1208.control set revision=revision+1,game=proposed where singleton;
    return '{"status":200}';
  elsif operation<>'reload' or operation is null then return '{"status":400}';
  end if;
  return jsonb_build_object('status',200,'actor',p.actor,'revision',c.revision,'game',c.game);
end $$;
revoke all on function public.plate_trial_1208_access(text,text,bigint,jsonb) from public, anon, authenticated;
grant execute on function public.plate_trial_1208_access(text,text,bigint,jsonb) to service_role;
commit;
