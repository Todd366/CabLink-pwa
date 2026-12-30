-- ============================================================
-- CABLINK V2 — SUPABASE INIT
-- ============================================================
-- Generic document store, mirroring the Firestore adapter shape
-- (collection, id, data) so ride_persistence.js needs minimal
-- changes. Same table can later hold drivers, users, incidents
-- etc. by using a different `collection` value.
-- ============================================================

create table if not exists cablink_store (
  collection   text not null,
  id           text not null,
  data         jsonb not null,
  updated_at   timestamptz not null default now(),
  primary key (collection, id)
);

create index if not exists cablink_store_collection_idx
  on cablink_store (collection);

-- ============================================================
-- ATOMIC "ACCEPT RIDE" — first-driver-wins
-- ============================================================
-- Postgres does this in one statement, no explicit transaction
-- needed (single UPDATE is already atomic). Mirrors the
-- Firestore transaction in ride_persistence.js::accept().
-- ============================================================

create or replace function cablink_accept_ride(
  p_collection text,
  p_id text,
  p_driver_id text,
  p_driver_name text
) returns jsonb
language plpgsql
as $$
declare
  v_row cablink_store%rowtype;
  v_updated jsonb;
begin
  select * into v_row
  from cablink_store
  where collection = p_collection and id = p_id
  for update;

  if not found then
    return jsonb_build_object(
      'success', false,
      'code', 'NOT_FOUND',
      'error', 'Ride not found'
    );
  end if;

  if (v_row.data->>'status') is distinct from 'MATCHING' then
    return jsonb_build_object(
      'success', false,
      'code', 'ALREADY_ACCEPTED',
      'error', 'Ride is no longer available for acceptance',
      'currentStatus', v_row.data->>'status',
      'ride', v_row.data
    );
  end if;

  v_updated := v_row.data
    || jsonb_build_object(
      'driverId', p_driver_id,
      'driverName', coalesce(p_driver_name, v_row.data->>'driverName'),
      'status', 'DRIVER_ASSIGNED',
      'acceptedAt', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'updatedAt', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
    );

  update cablink_store
  set data = v_updated, updated_at = now()
  where collection = p_collection and id = p_id;

  return jsonb_build_object(
    'success', true,
    'code', 'ACCEPTED',
    'ride', v_updated
  );
end;
$$;


-- ============================================================
-- ATOMIC RATE LIMITER
-- ============================================================
-- Serializes attempts for a given key with a row lock. This avoids
-- the read/modify/write race that allowed concurrent requests to
-- exceed a configured limit.
create or replace function cablink_rate_limit_consume(
  p_key text,
  p_max_attempts integer,
  p_window_ms bigint
) returns jsonb
language plpgsql
set search_path = public, pg_temp
as $
declare
  v_now_ms bigint := floor(extract(epoch from clock_timestamp()) * 1000);
  v_attempts bigint[] := array[]::bigint[];
  v_recent bigint[] := array[]::bigint[];
  v_attempt bigint;
  v_retry integer;
begin
  if p_key is null or length(p_key) = 0 or p_max_attempts < 1 or p_window_ms < 1 then
    raise exception 'Invalid rate-limit parameters';
  end if;

  insert into cablink_store (collection, id, data)
  values ('cablink_rate_limits', p_key, jsonb_build_object('attempts', '[]'::jsonb))
  on conflict (collection, id) do nothing;

  perform 1 from cablink_store
  where collection = 'cablink_rate_limits' and id = p_key
  for update;

  select coalesce(array_agg(value::bigint), array[]::bigint[])
    into v_attempts
  from cablink_store,
       lateral jsonb_array_elements_text(coalesce(data->'attempts', '[]'::jsonb)) as attempts(value)
  where collection = 'cablink_rate_limits' and id = p_key;

  foreach v_attempt in array v_attempts loop
    if v_now_ms - v_attempt < p_window_ms then
      v_recent := array_append(v_recent, v_attempt);
    end if;
  end loop;

  if cardinality(v_recent) >= p_max_attempts then
    v_retry := greatest(1, ceil((p_window_ms - (v_now_ms - (select min(x) from unnest(v_recent) as x))) / 1000.0)::integer);
    update cablink_store
      set data = jsonb_build_object('attempts', to_jsonb(v_recent)), updated_at = now()
      where collection = 'cablink_rate_limits' and id = p_key;
    return jsonb_build_object('allowed', false, 'retryAfterSeconds', v_retry);
  end if;

  v_recent := array_append(v_recent, v_now_ms);
  update cablink_store
    set data = jsonb_build_object('attempts', to_jsonb(v_recent)), updated_at = now()
    where collection = 'cablink_rate_limits' and id = p_key;

  return jsonb_build_object('allowed', true, 'retryAfterSeconds', 0);
end;
$$;

revoke all on function cablink_rate_limit_consume(text, integer, bigint) from public;
grant execute on function cablink_rate_limit_consume(text, integer, bigint) to service_role;


-- Readiness probe: verifies the atomic limiter migration is installed.
create or replace function cablink_rate_limit_health()
returns boolean
language sql
stable
set search_path = public, pg_temp
as $
  select to_regclass('public.cablink_store') is not null
     and to_regprocedure('public.cablink_rate_limit_consume(text,integer,bigint)') is not null;
$$;

revoke all on function cablink_rate_limit_health() from public;
grant execute on function cablink_rate_limit_health() to service_role;
