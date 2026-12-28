# CabLink recovery and restoration runbook

**Scope:** Supabase-backed CabLink records in `public.cablink_store`.
**Retention:** 14 daily snapshots in `public.cablink_backup`.
**Scheduled job:** `cablink-daily-backup`, cron `10 2 * * *` (UTC).

## Backup coverage

The backup function snapshots all persistent collections except `cablink_sessions` (to prevent restoring revoked sessions), `cablink_rate_limits`, and `cablink_locks` (ephemeral controls). This covers accounts, rides, vehicles, driver applications, online drivers, economy ledger, operational events, settlements, incidents and future durable collections in the same store.

## Verify freshness

```sql
select max(day) as latest_backup_day, count(*) as records, count(distinct collection) as collections
from public.cablink_backup where day = current_date;

select jobid, jobname, schedule, active from cron.job where jobname = 'cablink-daily-backup';
select status, start_time, end_time, return_message from cron.job_run_details
where jobid = (select jobid from cron.job where jobname = 'cablink-daily-backup')
order by start_time desc limit 5;
```

## Controlled restore procedure

1. Declare an incident and stop or gate writes to CabLink.
2. Confirm the target project and obtain explicit operator approval. Never restore into an unintended project.
3. Select the intended backup date and compare row counts by collection.
4. Preserve the current target state before overwriting it.
5. Restore durable application collections only. Do not restore sessions, rate limits or locks.
6. Verify counts and representative account, ride, vehicle, application, settlement and ledger records.
7. Verify `/api/ready`, authentication, ride reads and a non-financial smoke test before reopening writes.
8. Record the operator, project, backup date, counts, tests and data-loss window.

Example transaction template (replace the date only after approval):

```sql
begin;

-- Preserve the current target state.
insert into public.cablink_backup (day, collection, id, data)
select current_date, collection, id, data from public.cablink_store
where collection not in ('cablink_sessions', 'cablink_rate_limits', 'cablink_locks')
on conflict (day, collection, id) do update set data = excluded.data;

-- Replace only durable application collections.
delete from public.cablink_store
where collection not in ('cablink_sessions', 'cablink_rate_limits', 'cablink_locks');

insert into public.cablink_store (collection, id, data)
select collection, id, data from public.cablink_backup where day = date 'YYYY-MM-DD';

select collection, count(*) from public.cablink_store group by collection order by collection;

-- COMMIT only after verification; otherwise ROLLBACK.
rollback;
```

The example intentionally ends with `rollback`. An operator must change that final statement to `commit` only after validating the target and restored records.

## Important limits

- This is an in-database snapshot, not an independent off-site backup. Project-wide deletion or provider failure can affect both live data and snapshots.
- Sessions are not restored; users must authenticate again after recovery.
- The current automated verification reconstructs a temporary table from the latest snapshot and compares row counts. A full restore in a separate staging project is still required before the runbook can be marked fully proven.
- The personal JSON export endpoint is not a substitute for operator backups.