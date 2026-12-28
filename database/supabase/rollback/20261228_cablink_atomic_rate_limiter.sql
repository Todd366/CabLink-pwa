-- Rollback for migration cablink_atomic_rate_limiter_20261228.
-- This removes only the two helper functions introduced by that migration.
-- It deliberately preserves cablink_store and all rate-limit rows.
-- Apply only after traffic has been moved away from the atomic limiter.

revoke all on function public.cablink_rate_limit_health() from public;
drop function if exists public.cablink_rate_limit_health();

revoke all on function public.cablink_rate_limit_consume(text, integer, bigint) from public;
drop function if exists public.cablink_rate_limit_consume(text, integer, bigint);
