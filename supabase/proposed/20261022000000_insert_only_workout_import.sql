-- REVIEW / ISOLATED TEST ONLY. Deliberately outside migrations: do NOT db push.
-- No table changes. Reservation + graph validation run in ONE transaction.
-- An existing ID is NEVER sent to the update-capable sync RPC.
begin;

-- Dependency preflight: this wrapper is only valid after the canonical graph
-- schema and hardened sync function have been applied. Fail before creating a
-- callable RPC that would fail on first use.
do $preflight$
begin
  if to_regclass('public.workout_sessions') is null
    or to_regclass('public.session_exercises') is null
    or to_regclass('public.sets') is null
    or to_regclass('public.exercises') is null
    or to_regprocedure('public.sync_workout_graph(jsonb)') is null then
    raise exception 'canonical workout graph schema and sync_workout_graph(jsonb) are required' using errcode = '55000';
  end if;
end
$preflight$;

create or replace function public.import_workout_graph(p_workout jsonb)
returns text language plpgsql security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_user uuid := auth.uid();
  v_id text := p_workout ->> 'id';
  v_reserved text;
  v_exercise jsonb;
begin
  if v_user is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if p_workout is null or jsonb_typeof(p_workout) is distinct from 'object' then
    raise exception 'invalid import graph' using errcode = '22023';
  end if;
  if v_id is null
    or v_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    or octet_length(p_workout::text) > 1048576 then
    raise exception 'invalid import graph' using errcode = '22023';
  end if;
  insert into public.workout_sessions(id,user_id)
    values(v_id,v_user) on conflict(id) do nothing returning id into v_reserved;
  if v_reserved is null then
    if not exists(select 1 from public.workout_sessions where id=v_id and user_id=v_user) then
      raise exception 'workout not available' using errcode = '42501';
    end if;
    return 'skipped';
  end if;
  if jsonb_typeof(p_workout -> 'exercises') is distinct from 'array' then
    raise exception 'import requires exercises' using errcode = '22023';
  end if;
  if jsonb_array_length(p_workout -> 'exercises') = 0 then
    raise exception 'import requires exercises' using errcode = '22023';
  end if;
  if nullif(p_workout ->> 'date', '') is null then
    raise exception 'import requires a source date' using errcode = '22023';
  end if;
  for v_exercise in select value from jsonb_array_elements(p_workout -> 'exercises') loop
    if jsonb_typeof(v_exercise) is distinct from 'object'
      or jsonb_typeof(v_exercise -> 'sets') is distinct from 'array' then
      raise exception 'import requires completed sets' using errcode = '22023';
    end if;
    if jsonb_array_length(v_exercise -> 'sets') = 0 then
      raise exception 'import requires completed sets' using errcode = '22023';
    end if;
  end loop;
  perform public.sync_workout_graph(p_workout);
  return 'imported';
end;
$$;
revoke all on function public.import_workout_graph(jsonb) from public, anon;
grant execute on function public.import_workout_graph(jsonb) to authenticated;
commit;
