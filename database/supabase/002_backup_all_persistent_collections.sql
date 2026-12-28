-- Versioned source for Supabase migration cablink_backup_all_persistent_collections_20261228.
create or replace function public.cablink_run_backup() returns void language sql set search_path to 'public', 'pg_temp' as $function$
  insert into public.cablink_backup (day, collection, id, data)
  select current_date, collection, id, data from public.cablink_store
  where collection not in ('cablink_sessions', 'cablink_rate_limits', 'cablink_locks')
  on conflict (day, collection, id) do update set data = excluded.data;
  delete from public.cablink_backup where day < current_date - 14;
  delete from public.cablink_store where collection = 'cablink_client_errors' and (data->>'createdAt')::timestamptz < now() - interval '30 days';
$function$;
