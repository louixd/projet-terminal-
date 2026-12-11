-- Games: the daily challenge (one answer per player and per day) and live duels between two players.
-- Only the "arena" server function reads and writes these tables: prices and results never come from the browser.

create table if not exists public.daily_challenge_entries (
    day date not null,
    user_id uuid not null references auth.users(id) on delete cascade,
    side text not null check (side in ('long', 'short')),
    stop_pct numeric(6, 4) not null check (stop_pct > 0),
    target_pct numeric(6, 4) not null check (target_pct > 0),
    result_r numeric(8, 3) not null,
    created_at timestamptz not null default now(),
    primary key (day, user_id)
);

create index if not exists daily_challenge_entries_board_idx
    on public.daily_challenge_entries (day, result_r desc, created_at);

create table if not exists public.duels (
    id uuid primary key default gen_random_uuid(),
    code text not null unique check (code ~ '^[A-Z2-9]{6}$'),
    symbol text not null check (symbol in ('BTC/USD', 'ETH/USD', 'SOL/USD')),
    minutes integer not null default 15 check (minutes in (5, 15)),
    host_id uuid not null references auth.users(id) on delete cascade,
    guest_id uuid references auth.users(id) on delete cascade,
    status text not null default 'waiting' check (status in ('waiting', 'live', 'finished', 'cancelled')),
    start_at timestamptz,
    end_at timestamptz,
    start_price numeric(18, 6) check (start_price is null or start_price > 0),
    end_price numeric(18, 6) check (end_price is null or end_price > 0),
    host_result numeric(10, 4),
    guest_result numeric(10, 4),
    winner_id uuid references auth.users(id) on delete set null,
    created_at timestamptz not null default now(),
    check (guest_id is null or guest_id <> host_id)
);

create index if not exists duels_waiting_idx on public.duels (created_at desc) where status = 'waiting';
create index if not exists duels_host_idx on public.duels (host_id, created_at desc);
create index if not exists duels_guest_idx on public.duels (guest_id, created_at desc);

create table if not exists public.duel_moves (
    id bigint generated always as identity primary key,
    duel_id uuid not null references public.duels(id) on delete cascade,
    user_id uuid not null references auth.users(id) on delete cascade,
    position text not null check (position in ('long', 'short', 'flat')),
    price numeric(18, 6) not null check (price > 0),
    created_at timestamptz not null default now()
);

create index if not exists duel_moves_duel_idx on public.duel_moves (duel_id, id);

alter table public.daily_challenge_entries enable row level security;
alter table public.duels enable row level security;
alter table public.duel_moves enable row level security;

revoke all on public.daily_challenge_entries, public.duels, public.duel_moves from public, anon, authenticated;
grant all on public.daily_challenge_entries, public.duels, public.duel_moves to service_role;
