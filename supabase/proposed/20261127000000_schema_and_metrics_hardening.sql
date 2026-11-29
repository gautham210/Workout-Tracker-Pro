-- PROPOSED ONLY: reviewed schema, index, constraint validation, and metrics integrity fixes.
-- Deliberately outside `supabase/migrations/` until authorized for isolated staging rollout.

begin;

-- 1. Missing foreign-key index for session_exercises(exercise_id).
create index if not exists session_exercises_exercise_id_idx
  on public.session_exercises (exercise_id);

-- 2. Repair visual_key values that were previously copied from slug instead of movement_pattern.
update public.exercises
set visual_key = movement_pattern
where visual_key = slug
  and movement_pattern is not null
  and visual_key is distinct from movement_pattern;

-- 3. Validate NOT VALID constraints when existing rows conform.
do $guard$
declare
  c record;
begin
  for c in
    select conname, conrelid::regclass::text as tbl
    from pg_constraint
    where connamespace = 'public'::regnamespace
      and not convalidated
      and conname in (
        'food_entries_analysis_size_check',
        'sets_notes_length_check',
        'session_exercises_notes_length_check',
        'session_exercises_rest_seconds_check'
      )
  loop
    begin
      execute format('alter table %s validate constraint %I', c.tbl, c.conname);
    exception when check_violation then
      raise notice 'Constraint % on % left NOT VALID: existing rows violate it', c.conname, c.tbl;
    end;
  end loop;
end
$guard$;

-- 4. Update save_athlete_metrics so updating age/birth_year clears stale legacy profiles.age
--    and no empty body_metrics_logs row is inserted when only profile/target keys are sent.
create or replace function public.save_athlete_metrics(p_payload jsonb)
returns void
language plpgsql
security invoker
set search_path = pg_catalog, public, auth
as $$
declare
  v_user uuid := auth.uid();
  v_date date;
  v_age integer;
  v_birth_year integer;
  v_weight numeric;
  v_waist numeric;
  v_neck numeric;
  v_chest numeric;
  v_hips numeric;
  v_notes text;
  v_updated integer;
begin
  if v_user is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'metrics payload must be an object' using errcode = '22023';
  end if;

  begin
    v_date := coalesce(nullif(p_payload ->> 'logged_at', '')::date, current_date);
    v_weight := nullif(p_payload ->> 'weight_kg', '')::numeric;
    v_waist := nullif(p_payload ->> 'waist_cm', '')::numeric;
    v_neck := nullif(p_payload ->> 'neck_cm', '')::numeric;
    v_chest := nullif(p_payload ->> 'chest_cm', '')::numeric;
    v_hips := nullif(p_payload ->> 'hips_cm', '')::numeric;
    v_notes := nullif(left(p_payload ->> 'notes', 500), '');

    if nullif(p_payload ->> 'age', '') is not null then
      v_age := (p_payload ->> 'age')::integer;
      if v_age < 5 or v_age > 120 then
        raise exception 'age must be between 5 and 120' using errcode = '22023';
      end if;
      v_birth_year := extract(year from current_date)::integer - v_age;
    elsif nullif(p_payload ->> 'birth_year', '') is not null then
      v_birth_year := (p_payload ->> 'birth_year')::integer;
      if v_birth_year < 1900 or v_birth_year > extract(year from current_date)::integer - 5 then
        raise exception 'birth_year is out of range' using errcode = '22023';
      end if;
    end if;

    if v_weight is not null or v_waist is not null or v_neck is not null or v_chest is not null or v_hips is not null or v_notes is not null then
      insert into public.body_metrics_logs (user_id, logged_at, weight_kg, waist_cm, neck_cm, chest_cm, hips_cm, notes)
      values (v_user, v_date, v_weight, v_waist, v_neck, v_chest, v_hips, v_notes)
      on conflict (user_id, logged_at) do update set
        weight_kg = case when p_payload ? 'weight_kg' then excluded.weight_kg else public.body_metrics_logs.weight_kg end,
        waist_cm = case when p_payload ? 'waist_cm' then excluded.waist_cm else public.body_metrics_logs.waist_cm end,
        neck_cm = case when p_payload ? 'neck_cm' then excluded.neck_cm else public.body_metrics_logs.neck_cm end,
        chest_cm = case when p_payload ? 'chest_cm' then excluded.chest_cm else public.body_metrics_logs.chest_cm end,
        hips_cm = case when p_payload ? 'hips_cm' then excluded.hips_cm else public.body_metrics_logs.hips_cm end,
        notes = case when p_payload ? 'notes' then excluded.notes else public.body_metrics_logs.notes end;
    end if;

    if v_weight is not null then
      update public.bodyweight_logs
      set weight_kg = v_weight
      where user_id = v_user and (date at time zone 'utc')::date = v_date;
      get diagnostics v_updated = row_count;
      if v_updated = 0 then
        begin
          insert into public.bodyweight_logs (id, user_id, date, weight_kg)
          values (gen_random_uuid()::text, v_user, (v_date::timestamp at time zone 'utc'), v_weight);
        exception when unique_violation then
          update public.bodyweight_logs
          set weight_kg = v_weight
          where user_id = v_user and (date at time zone 'utc')::date = v_date;
        end;
      end if;
    end if;

    insert into public.profiles (id, height_cm, sex, training_goal, activity_level, birth_year, age, updated_at)
    values (v_user,
      nullif(p_payload ->> 'height_cm', '')::numeric, nullif(p_payload ->> 'sex', ''),
      nullif(p_payload ->> 'training_goal', ''), nullif(p_payload ->> 'activity_level', ''),
      v_birth_year, null, now())
    on conflict (id) do update set
      height_cm = case when p_payload ? 'height_cm' then excluded.height_cm else public.profiles.height_cm end,
      sex = case when p_payload ? 'sex' then excluded.sex else public.profiles.sex end,
      training_goal = case when p_payload ? 'training_goal' then excluded.training_goal else public.profiles.training_goal end,
      activity_level = case when p_payload ? 'activity_level' then excluded.activity_level else public.profiles.activity_level end,
      birth_year = case when v_birth_year is not null then excluded.birth_year else public.profiles.birth_year end,
      age = case when v_birth_year is not null then null else public.profiles.age end,
      updated_at = now();

    if p_payload ?| array['target_calories', 'target_protein_g', 'target_carbs_g', 'target_fat_g', 'target_fiber_g', 'target_water_ml'] then
      insert into public.nutrition_targets (user_id, calories, protein_g, carbs_g, fat_g, fiber_g, water_ml, source)
      values (v_user,
        nullif(p_payload ->> 'target_calories', '')::integer, nullif(p_payload ->> 'target_protein_g', '')::integer,
        nullif(p_payload ->> 'target_carbs_g', '')::integer, nullif(p_payload ->> 'target_fat_g', '')::integer,
        nullif(p_payload ->> 'target_fiber_g', '')::integer, nullif(p_payload ->> 'target_water_ml', '')::integer,
        'calculator')
      on conflict (user_id) do update set
        calories = case when p_payload ? 'target_calories' then excluded.calories else public.nutrition_targets.calories end,
        protein_g = case when p_payload ? 'target_protein_g' then excluded.protein_g else public.nutrition_targets.protein_g end,
        carbs_g = case when p_payload ? 'target_carbs_g' then excluded.carbs_g else public.nutrition_targets.carbs_g end,
        fat_g = case when p_payload ? 'target_fat_g' then excluded.fat_g else public.nutrition_targets.fat_g end,
        fiber_g = case when p_payload ? 'target_fiber_g' then excluded.fiber_g else public.nutrition_targets.fiber_g end,
        water_ml = case when p_payload ? 'target_water_ml' then excluded.water_ml else public.nutrition_targets.water_ml end,
        source = 'calculator',
        updated_at = now();
    end if;
  exception
    when invalid_text_representation or numeric_value_out_of_range or invalid_datetime_format
      or datetime_field_overflow then
      raise exception 'metrics payload contains an invalid value' using errcode = '22023';
  end;
end;
$$;

revoke all on function public.save_athlete_metrics(jsonb) from public, anon;
grant execute on function public.save_athlete_metrics(jsonb) to authenticated;

commit;
