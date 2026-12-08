begin;
create schema plate_game;
revoke all on schema plate_game from public, anon, authenticated;
create table plate_game.rooms (
  code text primary key check (code ~ '^[0-9A-F]{6}$'),
  revision bigint not null default 0,
  state jsonb not null
);
alter table plate_game.rooms enable row level security;
revoke all on plate_game.rooms from public, anon, authenticated;
create function public.plate_read(room_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('revision',revision,'state',state) from plate_game.rooms where code=room_code
$$;
create function public.plate_commit(room_code text, expected bigint, next_state jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if expected = -1 then
    insert into plate_game.rooms(code,state) values(room_code,next_state) on conflict do nothing;
  else
    update plate_game.rooms set revision=revision+1,state=next_state where code=room_code and revision=expected;
  end if;
  return found;
end $$;
revoke all on function public.plate_read(text), public.plate_commit(text,bigint,jsonb) from public, anon, authenticated;
grant execute on function public.plate_read(text), public.plate_commit(text,bigint,jsonb) to service_role;
commit;
