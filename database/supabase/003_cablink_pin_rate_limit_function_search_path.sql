-- Pin the search path for CabLink rate-limit RPCs.
-- Applied to the CabLink Supabase project as migration
-- cablink_pin_rate_limit_function_search_path.
ALTER FUNCTION public.cablink_rate_limit_consume(text, integer, bigint)
  SET search_path = public, pg_temp;
ALTER FUNCTION public.cablink_rate_limit_health()
  SET search_path = public, pg_temp;
