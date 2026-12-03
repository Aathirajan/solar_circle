-- Abuse protection for public write paths (reservation form). Best-effort throttle:
-- the app keeps working when this table is missing, it just stops counting.
create table if not exists public.rate_limits (
  ip    text not null,
  day   date not null,
  count integer not null default 1,
  primary key (ip, day)
);

alter table public.rate_limits enable row level security;
