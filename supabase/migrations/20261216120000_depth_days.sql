-- Long history of the liquidity map: Binance publishes, for each day, the resting orders of its perpetual
-- futures within ±0.2, 1, 2, 3, 4 and 5 % of the price, every 30 seconds. The depth-history function reads
-- those daily files once, keeps one value per 5 minutes, and stores the day here so later visits are instant.
-- One row per crypto and day: p = 288 closing prices, d = 288 × 12 cumulative depths in USD
-- (−5, −4, −3, −2, −1, −0.2, +0.2, +1, +2, +3, +4, +5 %).

create table if not exists public.depth_days (
    base text not null,
    day date not null,
    p jsonb not null,
    d jsonb not null,
    created_at timestamptz not null default now(),
    primary key (base, day)
);

alter table public.depth_days enable row level security;
revoke all on table public.depth_days from anon, authenticated;
grant select on table public.depth_days to anon, authenticated;
grant select, insert, update, delete on table public.depth_days to service_role;

-- Public market data: anyone may read it, only the server writes it.
drop policy if exists "Depth days are public" on public.depth_days;
create policy "Depth days are public" on public.depth_days for select to anon, authenticated using (true);
