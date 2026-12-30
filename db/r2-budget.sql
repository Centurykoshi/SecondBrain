-- Run once with R2 writes paused. Use a dedicated bucket and verify that
-- existing R2 objects match sb_part before enabling uploads.
begin;
create table sb_r2_usage (
  day date primary key,
  reserved_bytes bigint not null default 0 check (reserved_bytes >= 0),
  reads bigint not null default 0,
  writes bigint not null default 0
);
insert into sb_r2_usage(day,reserved_bytes)
select (now() at time zone 'UTC')::date, coalesce(sum(bytes),0)
from sb_part where payload is null;
-- If R2 was already active, seed reads and writes with prior usage too.
do $$ begin
  if exists (select from pg_roles where rolname='sb_app') then
    grant select, insert, update on sb_r2_usage to sb_app;
  end if;
end $$;
commit;
