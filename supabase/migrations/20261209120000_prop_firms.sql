-- Fictional prop firm game built on the demo account.
-- Realised results on the 100 000 $ demo account move a points balance (up and down). Points buy an
-- evaluation on a larger fictional account: two phases with a profit target, a daily loss limit and a
-- total loss limit, then a funded account whose profits can be withdrawn as points.
-- Nothing here involves real money.

create table if not exists public.prop_plans (
    id text primary key check (id ~ '^[a-z0-9-]{1,20}$'),
    account_size numeric(18, 2) not null check (account_size >= 150000),
    price numeric(18, 2) not null check (price > 0),
    phase1_target numeric(6, 4) not null default 0.08 check (phase1_target > 0),
    phase2_target numeric(6, 4) not null default 0.05 check (phase2_target > 0),
    daily_loss numeric(6, 4) not null default 0.05 check (daily_loss > 0),
    max_loss numeric(6, 4) not null default 0.10 check (max_loss > 0),
    min_days integer not null default 4 check (min_days >= 1),
    payout_share numeric(6, 4) not null default 0.80 check (payout_share between 0 and 1),
    sort_order integer not null default 0
);

insert into public.prop_plans (id, account_size, price, sort_order) values
    ('150k', 150000, 2000, 1),
    ('250k', 250000, 3500, 2),
    ('500k', 500000, 7000, 3),
    ('1m', 1000000, 15000, 4),
    ('5m', 5000000, 60000, 5),
    ('10m', 10000000, 120000, 6)
on conflict (id) do nothing;

create table if not exists public.prop_accounts (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    plan_id text not null references public.prop_plans(id),
    account_size numeric(18, 2) not null check (account_size > 0),
    cash_balance numeric(18, 2) not null check (cash_balance >= 0),
    phase text not null default 'phase1' check (phase in ('phase1', 'phase2', 'funded')),
    status text not null default 'active' check (status in ('active', 'failed')),
    fail_reason text check (fail_reason is null or fail_reason in ('max_loss', 'daily_loss')),
    phase_started_at timestamptz not null default now(),
    day_key date not null,
    day_start_equity numeric(18, 2) not null,
    funded_at timestamptz,
    total_payout numeric(18, 2) not null default 0,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    ended_at timestamptz
);

create index if not exists prop_accounts_user_idx on public.prop_accounts (user_id, created_at desc);
create index if not exists prop_accounts_active_idx on public.prop_accounts (id) where status = 'active';

create table if not exists public.prop_points (
    user_id uuid primary key references auth.users(id) on delete cascade,
    balance numeric(18, 2) not null default 0,
    updated_at timestamptz not null default now()
);

alter table public.paper_positions
    add column if not exists account_id uuid references public.prop_accounts(id) on delete cascade;
alter table public.paper_limit_orders
    add column if not exists account_id uuid references public.prop_accounts(id) on delete cascade;
alter table public.paper_trades
    add column if not exists account_id uuid references public.prop_accounts(id) on delete cascade;

create index if not exists paper_positions_account_idx
    on public.paper_positions (account_id, closed_at desc) where account_id is not null;
create index if not exists paper_limit_orders_account_idx
    on public.paper_limit_orders (account_id) where account_id is not null and status = 'pending';

create table if not exists public.prop_point_events (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    amount numeric(18, 2) not null,
    reason text not null check (reason in ('trade', 'purchase', 'payout')),
    position_id uuid references public.paper_positions(id) on delete set null,
    account_id uuid references public.prop_accounts(id) on delete set null,
    created_at timestamptz not null default now()
);

create index if not exists prop_point_events_user_idx on public.prop_point_events (user_id, created_at desc);

alter table public.prop_plans enable row level security;
alter table public.prop_accounts enable row level security;
alter table public.prop_points enable row level security;
alter table public.prop_point_events enable row level security;

revoke all on public.prop_plans, public.prop_accounts, public.prop_points, public.prop_point_events from anon, authenticated;
grant select on public.prop_plans to anon, authenticated;
grant select on public.prop_accounts, public.prop_points, public.prop_point_events to authenticated;
grant all on public.prop_plans, public.prop_accounts, public.prop_points, public.prop_point_events to service_role;

drop policy if exists "Anyone can read prop plans" on public.prop_plans;
create policy "Anyone can read prop plans"
    on public.prop_plans for select to anon, authenticated
    using (true);

drop policy if exists "Users can read their own prop accounts" on public.prop_accounts;
create policy "Users can read their own prop accounts"
    on public.prop_accounts for select to authenticated
    using ((select auth.uid()) = user_id);

drop policy if exists "Users can read their own prop points" on public.prop_points;
create policy "Users can read their own prop points"
    on public.prop_points for select to authenticated
    using ((select auth.uid()) = user_id);

drop policy if exists "Users can read their own prop point events" on public.prop_point_events;
create policy "Users can read their own prop point events"
    on public.prop_point_events for select to authenticated
    using ((select auth.uid()) = user_id);

-- Value of the demo account's open positions and reserved margins (prop accounts excluded).
create or replace function public.paper_open_value(p_user_id uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
    select coalesce((
        select sum(held.margin_locked
                   + public.paper_direction(held.side) * held.quantity * (held.current_price - held.entry_price))
        from public.paper_positions as held
        where held.user_id = p_user_id and held.account_id is null and held.status = 'open'
    ), 0)
    + coalesce((
        select sum(pending.reserved_margin)
        from public.paper_limit_orders as pending
        where pending.user_id = p_user_id and pending.account_id is null and pending.status = 'pending'
    ), 0);
$$;

create or replace function public.prop_open_value(p_account_id uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
    select coalesce((
        select sum(held.margin_locked
                   + public.paper_direction(held.side) * held.quantity * (held.current_price - held.entry_price))
        from public.paper_positions as held
        where held.account_id = p_account_id and held.status = 'open'
    ), 0)
    + coalesce((
        select sum(pending.reserved_margin)
        from public.paper_limit_orders as pending
        where pending.account_id = p_account_id and pending.status = 'pending'
    ), 0);
$$;

-- Locks the wallet an order draws on (demo wallet when p_account_id is null) and returns its cash.
create or replace function public.paper_lock_cash(p_user_id uuid, p_account_id uuid)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
    available numeric(18, 2);
    account_status text;
begin
    if p_account_id is null then
        insert into public.paper_wallets (user_id) values (p_user_id) on conflict (user_id) do nothing;
        select cash_balance into available from public.paper_wallets where user_id = p_user_id for update;
        return available;
    end if;

    select cash_balance, status into available, account_status
    from public.prop_accounts
    where id = p_account_id and user_id = p_user_id
    for update;
    if not found then
        raise exception 'Compte prop firm introuvable' using errcode = 'P0002';
    end if;
    if account_status <> 'active' then
        raise exception 'Ce compte prop firm n’est plus actif' using errcode = '23514';
    end if;
    return available;
end;
$$;

create or replace function public.paper_add_cash(p_user_id uuid, p_account_id uuid, p_amount numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    if p_account_id is null then
        update public.paper_wallets
        set cash_balance = cash_balance + p_amount, updated_at = now()
        where user_id = p_user_id;
    else
        update public.prop_accounts
        set cash_balance = cash_balance + p_amount, updated_at = now()
        where id = p_account_id and user_id = p_user_id;
    end if;
end;
$$;

-- Points may go below zero: a losing streak has to be earned back before anything can be bought.
create or replace function public.prop_add_points(
    p_user_id uuid,
    p_amount numeric,
    p_reason text,
    p_position_id uuid,
    p_account_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    if p_amount is null or p_amount = 0 then
        return;
    end if;
    insert into public.prop_points (user_id, balance) values (p_user_id, p_amount)
    on conflict (user_id) do update
    set balance = public.prop_points.balance + excluded.balance, updated_at = now();
    insert into public.prop_point_events (user_id, amount, reason, position_id, account_id)
    values (p_user_id, p_amount, p_reason, p_position_id, p_account_id);
end;
$$;

drop function if exists public.open_paper_position_side(uuid, text, text, numeric, numeric, numeric, numeric, numeric, numeric);
create or replace function public.open_paper_position_side(
    p_user_id uuid,
    p_symbol text,
    p_side text,
    p_quantity numeric,
    p_leverage numeric,
    p_price numeric,
    p_take_profit numeric,
    p_stop_loss numeric,
    p_prepaid_margin numeric default 0,
    p_account_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    available numeric(18, 2);
    new_position_id uuid;
    required_margin numeric(18, 2);
    open_fee numeric(18, 2);
    fill_price numeric(18, 6);
begin
    if p_user_id is null
       or p_symbol is null or p_symbol !~ '^[A-Z0-9][A-Z0-9./-]{0,19}$'
       or p_side not in ('long', 'short')
       or p_quantity is null or p_quantity <= 0 or p_quantity > 1000000
       or p_leverage is null or p_leverage < 1 or p_leverage > 10
       or p_price is null or p_price <= 0 or p_price > 1000000 then
        raise exception 'Ordre simulé invalide' using errcode = '22023';
    end if;

    p_quantity := round(p_quantity, 6);
    p_leverage := round(p_leverage, 2);
    fill_price := round(p_price * (1 + public.paper_direction(p_side) * public.paper_spread_rate() / 2), 6);
    if not public.paper_brackets_valid(p_side, fill_price, p_take_profit, p_stop_loss) then
        raise exception 'Niveaux de sortie invalides : en long, TP au-dessus et SL en dessous de l’entrée ; en short, l’inverse'
            using errcode = '22023';
    end if;

    required_margin := round(p_quantity * fill_price / p_leverage, 2);
    open_fee := round(p_quantity * fill_price * public.paper_fee_rate(), 2);
    if required_margin < 0.01 then
        raise exception 'La marge doit être d’au moins un centime' using errcode = '22023';
    end if;

    available := public.paper_lock_cash(p_user_id, p_account_id);
    if available + coalesce(p_prepaid_margin, 0) < required_margin + open_fee then
        raise exception 'Liquidités virtuelles insuffisantes (marge + frais)' using errcode = '23514';
    end if;

    insert into public.paper_positions (
        user_id, account_id, symbol, side, quantity, leverage, entry_price, current_price,
        margin_locked, take_profit_price, stop_loss_price, fees_paid
    )
    values (
        p_user_id, p_account_id, p_symbol, p_side, p_quantity, p_leverage, fill_price, fill_price,
        required_margin, round(p_take_profit, 6), round(p_stop_loss, 6), open_fee
    )
    returning id into new_position_id;

    perform public.paper_add_cash(p_user_id, p_account_id, coalesce(p_prepaid_margin, 0) - required_margin - open_fee);

    insert into public.paper_trades (user_id, account_id, position_id, symbol, action, quantity, leverage, price)
    values (p_user_id, p_account_id, new_position_id, p_symbol, case when p_side = 'short' then 'short' else 'buy' end,
            p_quantity, p_leverage, fill_price);

    return jsonb_build_object(
        'position_id', new_position_id, 'status', 'filled', 'side', p_side, 'symbol', p_symbol,
        'quantity', p_quantity, 'leverage', p_leverage, 'price', fill_price,
        'margin', required_margin, 'fee', open_fee
    );
end;
$$;

drop function if exists public.place_paper_order(uuid, text, text, numeric, numeric, numeric, numeric, numeric, numeric);
create or replace function public.place_paper_order(
    p_user_id uuid,
    p_symbol text,
    p_side text,
    p_quantity numeric,
    p_leverage numeric,
    p_limit_price numeric,
    p_take_profit numeric,
    p_stop_loss numeric,
    p_current_price numeric,
    p_account_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    available numeric(18, 2);
    order_id uuid;
    reserved_amount numeric(18, 2);
begin
    if p_side not in ('long', 'short')
       or p_current_price is null or p_current_price <= 0 or p_current_price > 1000000
       or (p_limit_price is not null and (p_limit_price <= 0 or p_limit_price > 1000000)) then
        raise exception 'Ordre simulé invalide' using errcode = '22023';
    end if;

    if p_limit_price is null
       or (p_side = 'long' and p_current_price <= p_limit_price)
       or (p_side = 'short' and p_current_price >= p_limit_price) then
        return public.open_paper_position_side(
            p_user_id, p_symbol, p_side, p_quantity, p_leverage, p_current_price, p_take_profit, p_stop_loss, 0, p_account_id
        );
    end if;

    if p_user_id is null
       or p_symbol is null or p_symbol !~ '^[A-Z0-9][A-Z0-9./-]{0,19}$'
       or p_quantity is null or p_quantity <= 0 or p_quantity > 1000000
       or p_leverage is null or p_leverage < 1 or p_leverage > 10 then
        raise exception 'Ordre simulé invalide' using errcode = '22023';
    end if;
    if not public.paper_brackets_valid(p_side, p_limit_price, p_take_profit, p_stop_loss) then
        raise exception 'Niveaux de sortie invalides : en long, TP au-dessus et SL en dessous de l’entrée ; en short, l’inverse'
            using errcode = '22023';
    end if;

    p_quantity := round(p_quantity, 6);
    p_leverage := round(p_leverage, 2);
    p_limit_price := round(p_limit_price, 6);
    reserved_amount := round(p_quantity * p_limit_price / p_leverage, 2);
    if reserved_amount < 0.01 then
        raise exception 'La marge doit être d’au moins un centime' using errcode = '22023';
    end if;

    available := public.paper_lock_cash(p_user_id, p_account_id);
    if available < reserved_amount then
        raise exception 'Liquidités virtuelles insuffisantes' using errcode = '23514';
    end if;

    insert into public.paper_limit_orders (
        user_id, account_id, symbol, side, quantity, leverage, limit_price,
        take_profit_price, stop_loss_price, reserved_margin
    )
    values (
        p_user_id, p_account_id, p_symbol, p_side, p_quantity, p_leverage, p_limit_price,
        round(p_take_profit, 6), round(p_stop_loss, 6), reserved_amount
    )
    returning id into order_id;

    perform public.paper_add_cash(p_user_id, p_account_id, -reserved_amount);

    return jsonb_build_object(
        'order_id', order_id, 'status', 'pending', 'side', p_side, 'symbol', p_symbol,
        'quantity', p_quantity, 'limit_price', p_limit_price, 'reserved_margin', reserved_amount
    );
end;
$$;

create or replace function public.cancel_paper_limit_order(
    p_user_id uuid,
    p_order_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    order_row public.paper_limit_orders%rowtype;
begin
    select * into order_row
    from public.paper_limit_orders
    where id = p_order_id and user_id = p_user_id and status = 'pending'
    for update;

    if not found then
        raise exception 'Pending limit order not found' using errcode = 'P0002';
    end if;

    perform public.paper_add_cash(p_user_id, order_row.account_id, order_row.reserved_margin);

    update public.paper_limit_orders
    set status = 'cancelled', cancelled_at = now()
    where id = p_order_id;

    return jsonb_build_object('order_id', p_order_id, 'status', 'cancelled');
end;
$$;

-- Applies the rules of a prop account: fails it on a loss limit, or moves it to the next phase once
-- the profit target is banked (no open position, no pending order) after enough trading days.
create or replace function public.evaluate_prop_account(p_account_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
    account_row public.prop_accounts%rowtype;
    plan_row public.prop_plans%rowtype;
    held_row public.paper_positions%rowtype;
    equity numeric(18, 2);
    today date := (now() at time zone 'America/New_York')::date;
    reason text;
    busy integer;
    traded_days integer;
    target numeric(6, 4);
begin
    select * into account_row from public.prop_accounts where id = p_account_id for update;
    if not found then
        return null;
    end if;
    if account_row.status <> 'active' then
        return account_row.status;
    end if;
    select * into plan_row from public.prop_plans where id = account_row.plan_id;

    equity := round(account_row.cash_balance + public.prop_open_value(p_account_id), 2);
    if account_row.day_key <> today then
        update public.prop_accounts set day_key = today, day_start_equity = equity where id = p_account_id;
        account_row.day_start_equity := equity;
    end if;

    if equity <= account_row.account_size * (1 - plan_row.max_loss) then
        reason := 'max_loss';
    elsif equity <= account_row.day_start_equity - account_row.account_size * plan_row.daily_loss then
        reason := 'daily_loss';
    end if;

    if reason is not null then
        update public.prop_accounts
        set status = 'failed', fail_reason = reason, ended_at = now(), updated_at = now()
        where id = p_account_id;
        for held_row in
            select * from public.paper_positions
            where account_id = p_account_id and status = 'open'
            order by id
            for update
        loop
            perform public.close_paper_position(held_row.user_id, held_row.id, held_row.current_price);
        end loop;
        update public.prop_accounts
        set cash_balance = cash_balance + coalesce((
            select sum(reserved_margin) from public.paper_limit_orders
            where account_id = p_account_id and status = 'pending'
        ), 0)
        where id = p_account_id;
        update public.paper_limit_orders
        set status = 'cancelled', cancelled_at = now()
        where account_id = p_account_id and status = 'pending';
        return 'failed';
    end if;

    if account_row.phase = 'funded' then
        return 'active';
    end if;

    target := case when account_row.phase = 'phase1' then plan_row.phase1_target else plan_row.phase2_target end;
    if account_row.cash_balance < account_row.account_size * (1 + target) then
        return 'active';
    end if;

    select (select count(*) from public.paper_positions where account_id = p_account_id and status = 'open')
         + (select count(*) from public.paper_limit_orders where account_id = p_account_id and status = 'pending')
    into busy;
    if busy > 0 then
        return 'active';
    end if;

    select count(distinct (opened_at at time zone 'America/New_York')::date) into traded_days
    from public.paper_positions
    where account_id = p_account_id and opened_at >= account_row.phase_started_at;
    if traded_days < plan_row.min_days then
        return 'active';
    end if;

    update public.prop_accounts
    set phase = case when account_row.phase = 'phase1' then 'phase2' else 'funded' end,
        funded_at = case when account_row.phase = 'phase2' then now() else null end,
        cash_balance = account_size,
        phase_started_at = now(),
        day_key = today,
        day_start_equity = account_size,
        updated_at = now()
    where id = p_account_id;
    return 'advanced';
end;
$$;

create or replace function public.close_paper_position(
    p_user_id uuid,
    p_position_id uuid,
    p_price numeric
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    position_row public.paper_positions%rowtype;
    direction integer;
    final_price numeric(18, 6);
    liquidation_level numeric(18, 6);
    gross_pnl numeric(18, 2);
    close_fee numeric(18, 2);
    net_pnl numeric(18, 2);
    cash_return numeric(18, 2);
    close_status text := 'closed';
    trade_action text;
begin
    if p_user_id is null or p_position_id is null
       or p_price is null or p_price <= 0 or p_price > 1000000 then
        raise exception 'Clôture invalide' using errcode = '22023';
    end if;

    select * into position_row
    from public.paper_positions
    where id = p_position_id and user_id = p_user_id and status = 'open'
    for update;
    if not found then
        raise exception 'Position ouverte introuvable' using errcode = 'P0002';
    end if;

    direction := public.paper_direction(position_row.side);
    trade_action := case when position_row.side = 'short' then 'cover' else 'sell' end;
    liquidation_level := public.paper_liquidation_price(position_row.side, position_row.entry_price, position_row.leverage);
    if liquidation_level is not null and direction * (round(p_price, 6) - liquidation_level) <= 0 then
        final_price := liquidation_level;
        close_status := 'liquidated';
        trade_action := 'liquidation';
    else
        final_price := round(p_price * (1 - direction * public.paper_spread_rate() / 2), 6);
    end if;

    gross_pnl := round(direction * position_row.quantity * (final_price - position_row.entry_price), 2);
    close_fee := round(position_row.quantity * final_price * public.paper_fee_rate(), 2);
    cash_return := greatest(0, position_row.margin_locked + gross_pnl - close_fee);
    net_pnl := cash_return - position_row.margin_locked - position_row.fees_paid;

    perform public.paper_add_cash(p_user_id, position_row.account_id, cash_return);

    update public.paper_positions
    set status = close_status,
        current_price = final_price,
        exit_price = final_price,
        realized_pnl = net_pnl,
        fees_paid = fees_paid + close_fee,
        limit_exit_price = null,
        closed_at = now()
    where id = p_position_id;

    insert into public.paper_trades (user_id, account_id, position_id, symbol, action, quantity, leverage, price, realized_pnl)
    values (p_user_id, position_row.account_id, p_position_id, position_row.symbol, trade_action,
            position_row.quantity, position_row.leverage, final_price, net_pnl);

    if position_row.account_id is null then
        perform public.prop_add_points(p_user_id, net_pnl, 'trade', p_position_id, null);
    else
        perform public.evaluate_prop_account(position_row.account_id);
    end if;

    return jsonb_build_object(
        'position_id', p_position_id, 'status', close_status, 'side', position_row.side,
        'price', final_price, 'realized_pnl', net_pnl, 'fees', position_row.fees_paid + close_fee,
        'cash_return', cash_return
    );
end;
$$;

create or replace function public.run_paper_market_cycle(p_prices jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    order_row public.paper_limit_orders%rowtype;
    position_row public.paper_positions%rowtype;
    active_account uuid;
    market_price numeric(18, 6);
    direction integer;
    exit_price numeric(18, 6);
    filled_orders integer := 0;
    closed_positions integer := 0;
begin
    if p_prices is null or jsonb_typeof(p_prices) <> 'object' then
        raise exception 'Price data must be an object' using errcode = '22023';
    end if;

    for order_row in
        select * from public.paper_limit_orders
        where status = 'pending' and p_prices ? symbol
        order by created_at, id
        for update
    loop
        market_price := round((p_prices ->> order_row.symbol)::numeric, 6);
        if market_price is null or market_price <= 0 or market_price > 1000000 then
            raise exception 'Invalid market price for %', order_row.symbol using errcode = '22023';
        end if;
        direction := public.paper_direction(order_row.side);
        if direction * (market_price - order_row.limit_price) > 0 then
            continue;
        end if;

        update public.paper_limit_orders
        set status = 'filled', filled_at = now()
        where id = order_row.id;

        begin
            perform public.open_paper_position_side(
                order_row.user_id, order_row.symbol, order_row.side, order_row.quantity, order_row.leverage,
                market_price, order_row.take_profit_price, order_row.stop_loss_price, order_row.reserved_margin,
                order_row.account_id
            );
            filled_orders := filled_orders + 1;
        exception when others then
            perform public.paper_add_cash(order_row.user_id, order_row.account_id, order_row.reserved_margin);
            update public.paper_limit_orders
            set status = 'cancelled', filled_at = null, cancelled_at = now()
            where id = order_row.id;
        end;
    end loop;

    for position_row in
        select * from public.paper_positions
        where status = 'open' and p_prices ? symbol
        order by user_id, id
        for update
    loop
        -- A prop account that failed earlier in this cycle has already closed its positions.
        if not exists (select 1 from public.paper_positions where id = position_row.id and status = 'open') then
            continue;
        end if;
        market_price := round((p_prices ->> position_row.symbol)::numeric, 6);
        direction := public.paper_direction(position_row.side);
        -- The market is only sampled from time to time: an exit that was crossed in between is filled
        -- at its own level, as a resting order would have been, not at the later sampled price.
        exit_price := case
            when position_row.stop_loss_price is not null and direction * (market_price - position_row.stop_loss_price) <= 0
                then position_row.stop_loss_price
            when position_row.take_profit_price is not null and direction * (market_price - position_row.take_profit_price) >= 0
                then position_row.take_profit_price
            when position_row.limit_exit_price is not null and direction * (market_price - position_row.limit_exit_price) >= 0
                then position_row.limit_exit_price
            else null
        end;
        if exit_price is not null then
            perform public.close_paper_position(position_row.user_id, position_row.id, exit_price);
            closed_positions := closed_positions + 1;
        end if;
    end loop;

    perform public.refresh_paper_market(p_prices);

    for active_account in
        select id from public.prop_accounts where status = 'active' order by id
    loop
        perform public.evaluate_prop_account(active_account);
    end loop;

    return jsonb_build_object('filled_orders', filled_orders, 'closed_positions', closed_positions);
end;
$$;

create or replace function public.refresh_paper_market(p_prices jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
    position_row public.paper_positions%rowtype;
    market_price numeric(18, 6);
    liquidation_level numeric(18, 6);
    updated_count integer := 0;
begin
    if p_prices is null or jsonb_typeof(p_prices) <> 'object' then
        raise exception 'Price data must be an object' using errcode = '22023';
    end if;

    for position_row in
        select * from public.paper_positions
        where status = 'open' and p_prices ? symbol
        order by user_id, id
        for update
    loop
        if not exists (select 1 from public.paper_positions where id = position_row.id and status = 'open') then
            continue;
        end if;
        market_price := round((p_prices ->> position_row.symbol)::numeric, 6);
        if market_price is null or market_price <= 0 or market_price > 1000000 then
            raise exception 'Invalid market price for %', position_row.symbol using errcode = '22023';
        end if;
        liquidation_level := public.paper_liquidation_price(position_row.side, position_row.entry_price, position_row.leverage);
        if liquidation_level is not null and (
            (position_row.side = 'long' and market_price <= liquidation_level)
            or (position_row.side = 'short' and market_price >= liquidation_level)
        ) then
            perform public.close_paper_position(position_row.user_id, position_row.id, market_price);
        else
            update public.paper_positions set current_price = market_price where id = position_row.id;
        end if;
        updated_count := updated_count + 1;
    end loop;

    insert into public.paper_equity_snapshots (user_id, snapshot_hour, equity)
    select wallet.user_id, date_trunc('hour', now()), round(wallet.cash_balance + public.paper_open_value(wallet.user_id), 2)
    from public.paper_wallets as wallet
    on conflict (user_id, snapshot_hour)
    do update set equity = excluded.equity, captured_at = now();

    return updated_count;
end;
$$;

drop function if exists public.get_paper_portfolio();
create or replace function public.get_paper_portfolio(p_account_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    current_user_id uuid := auth.uid();
    wallet_row public.paper_wallets%rowtype;
    account_row public.prop_accounts%rowtype;
    initial_cash numeric(18, 2);
    available numeric(18, 2);
    open_value numeric;
    open_positions jsonb;
    pending_orders jsonb;
    trade_history jsonb;
    closed_history jsonb;
    stats jsonb;
begin
    if current_user_id is null then
        raise exception 'Authentication required' using errcode = '28000';
    end if;

    if p_account_id is null then
        insert into public.paper_wallets (user_id) values (current_user_id) on conflict (user_id) do nothing;
        select * into wallet_row from public.paper_wallets where user_id = current_user_id;
        initial_cash := wallet_row.initial_balance;
        available := wallet_row.cash_balance;
        open_value := public.paper_open_value(current_user_id);
    else
        select * into account_row from public.prop_accounts where id = p_account_id and user_id = current_user_id;
        if not found then
            raise exception 'Compte prop firm introuvable' using errcode = 'P0002';
        end if;
        initial_cash := account_row.account_size;
        available := account_row.cash_balance;
        open_value := public.prop_open_value(p_account_id);
    end if;

    select coalesce(jsonb_agg(to_jsonb(position_row) order by opened_at desc), '[]'::jsonb)
    into open_positions
    from (
        select id, symbol, side, quantity, leverage, entry_price, current_price,
               margin_locked, fees_paid, take_profit_price, stop_loss_price, limit_exit_price, opened_at,
               round(public.paper_direction(side) * quantity * (current_price - entry_price), 2) as unrealized_pnl,
               public.paper_liquidation_price(side, entry_price, leverage) as liquidation_price
        from public.paper_positions
        where user_id = current_user_id and account_id is not distinct from p_account_id and status = 'open'
    ) as position_row;

    select coalesce(jsonb_agg(to_jsonb(order_row) order by created_at), '[]'::jsonb)
    into pending_orders
    from (
        select id, symbol, side, quantity, leverage, limit_price,
               take_profit_price, stop_loss_price, reserved_margin, created_at
        from public.paper_limit_orders
        where user_id = current_user_id and account_id is not distinct from p_account_id and status = 'pending'
    ) as order_row;

    select coalesce(jsonb_agg(to_jsonb(trade_row) order by created_at desc), '[]'::jsonb)
    into trade_history
    from (
        select id, position_id, symbol, action, quantity, leverage, price, realized_pnl, created_at
        from public.paper_trades
        where user_id = current_user_id and account_id is not distinct from p_account_id
        order by created_at desc
        limit 25
    ) as trade_row;

    select coalesce(jsonb_agg(to_jsonb(history_row) order by closed_at desc), '[]'::jsonb)
    into closed_history
    from (
        select id, symbol, side, status, quantity, leverage, entry_price, exit_price,
               margin_locked as invested,
               round(quantity * entry_price, 2) as exposure,
               fees_paid,
               realized_pnl,
               round(realized_pnl / nullif(margin_locked, 0) * 100, 2) as return_percent,
               take_profit_price, stop_loss_price, opened_at, closed_at
        from public.paper_positions
        where user_id = current_user_id and account_id is not distinct from p_account_id and status <> 'open'
        order by closed_at desc
        limit 100
    ) as history_row;

    select jsonb_build_object(
        'closed_count', count(*),
        'win_count', count(*) filter (where realized_pnl > 0),
        'total_realized', coalesce(round(sum(realized_pnl), 2), 0),
        'total_fees', coalesce(round(sum(fees_paid), 2), 0),
        'best_trade', max(realized_pnl),
        'worst_trade', min(realized_pnl)
    )
    into stats
    from public.paper_positions
    where user_id = current_user_id and account_id is not distinct from p_account_id and status <> 'open';

    return jsonb_build_object(
        'initial_balance', initial_cash,
        'cash_balance', available,
        'equity', round(available + open_value, 2),
        'reset_count', coalesce(wallet_row.reset_count, 0),
        'fee_rate', public.paper_fee_rate(),
        'spread_rate', public.paper_spread_rate(),
        'last_snapshot_at', (
            select max(snapshot.captured_at)
            from public.paper_equity_snapshots as snapshot
            where snapshot.user_id = current_user_id
        ),
        'account', case when p_account_id is null then null else jsonb_build_object(
            'id', account_row.id, 'plan_id', account_row.plan_id, 'account_size', account_row.account_size,
            'phase', account_row.phase, 'status', account_row.status, 'fail_reason', account_row.fail_reason
        ) end,
        'positions', open_positions,
        'pending_orders', pending_orders,
        'trades', trade_history,
        'history', closed_history,
        'stats', stats
    );
end;
$$;

-- Resetting the demo account leaves prop accounts and the points balance untouched.
create or replace function public.reset_paper_account()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    current_user_id uuid := auth.uid();
    wallet_row public.paper_wallets%rowtype;
begin
    if current_user_id is null then
        raise exception 'Authentication required' using errcode = '28000';
    end if;

    insert into public.paper_wallets (user_id) values (current_user_id) on conflict (user_id) do nothing;
    select * into wallet_row from public.paper_wallets where user_id = current_user_id for update;

    delete from public.paper_limit_orders where user_id = current_user_id and account_id is null;
    delete from public.paper_trades where user_id = current_user_id and account_id is null;
    delete from public.paper_positions where user_id = current_user_id and account_id is null;
    delete from public.paper_equity_snapshots where user_id = current_user_id;

    update public.paper_wallets
    set cash_balance = initial_balance,
        reset_count = reset_count + 1,
        updated_at = now()
    where user_id = current_user_id;

    return jsonb_build_object('status', 'reset', 'cash_balance', wallet_row.initial_balance, 'reset_count', wallet_row.reset_count + 1);
end;
$$;

create or replace function public.get_paper_leaderboard(p_period text)
returns table (
    rank_number bigint,
    username text,
    pnl numeric,
    return_percent numeric,
    updated_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
    lookback interval;
begin
    if p_period = 'week' then
        lookback := interval '7 days';
    elsif p_period = 'month' then
        lookback := interval '30 days';
    else
        raise exception 'Period must be week or month' using errcode = '22023';
    end if;

    return query
    with live_equity as (
        select wallet.user_id,
               wallet.initial_balance,
               wallet.cash_balance + public.paper_open_value(wallet.user_id) as current_equity,
               greatest(
                   wallet.updated_at,
                   (select max(trade.created_at) from public.paper_trades as trade
                    where trade.user_id = wallet.user_id and trade.account_id is null)
               ) as last_updated
        from public.paper_wallets as wallet
        where exists (
            select 1 from public.paper_trades as trade
            where trade.user_id = wallet.user_id and trade.account_id is null
        )
    ),
    account_values as (
        select live.current_equity,
               coalesce(baseline.equity, live.initial_balance) as starting_equity,
               live.last_updated,
               coalesce(profile.username, 'Trader-' || left(live.user_id::text, 6)) as display_name
        from live_equity as live
        left join lateral (
            select snapshot.equity
            from public.paper_equity_snapshots as snapshot
            where snapshot.user_id = live.user_id
              and snapshot.snapshot_hour <= now() - lookback
            order by snapshot.snapshot_hour desc
            limit 1
        ) as baseline on true
        left join public.profiles as profile on profile.id = live.user_id
    ),
    ranked as (
        select display_name,
               round(current_equity - starting_equity, 2) as account_pnl,
               round((current_equity - starting_equity) / nullif(starting_equity, 0) * 100, 2) as account_return,
               last_updated
        from account_values
    )
    select row_number() over (order by ranked.account_pnl desc, ranked.display_name),
           ranked.display_name, ranked.account_pnl, ranked.account_return, ranked.last_updated
    from ranked
    order by ranked.account_pnl desc, ranked.display_name
    limit 100;
end;
$$;

-- Weekly ranking of funded accounts: net result of the trades closed on them over the last 7 days.
create or replace function public.get_prop_leaderboard()
returns table (
    rank_number bigint,
    username text,
    pnl numeric,
    return_percent numeric,
    account_size numeric,
    updated_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
begin
    return query
    with results as (
        select funded.user_id as trader_id,
               round(sum(held.realized_pnl), 2) as week_pnl,
               max(funded.account_size) as top_size,
               max(held.closed_at) as last_closed
        from public.prop_accounts as funded
        join public.paper_positions as held on held.account_id = funded.id
        where funded.funded_at is not null
          and held.status <> 'open'
          -- The trade that completed the evaluation shares the funding timestamp and is left out.
          and held.closed_at > funded.funded_at
          and held.closed_at >= now() - interval '7 days'
        group by funded.user_id
    ),
    ranked as (
        select coalesce(profile.username, 'Trader-' || left(results.trader_id::text, 6)) as display_name,
               results.week_pnl,
               round(results.week_pnl / nullif(results.top_size, 0) * 100, 2) as week_return,
               results.top_size,
               results.last_closed
        from results
        left join public.profiles as profile on profile.id = results.trader_id
    )
    select row_number() over (order by ranked.week_pnl desc, ranked.display_name),
           ranked.display_name, ranked.week_pnl, ranked.week_return, ranked.top_size, ranked.last_closed
    from ranked
    order by ranked.week_pnl desc, ranked.display_name
    limit 100;
end;
$$;

create or replace function public.buy_prop_account(p_plan_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    current_user_id uuid := auth.uid();
    plan_row public.prop_plans%rowtype;
    points_balance numeric(18, 2);
    active_count integer;
    new_account_id uuid;
begin
    if current_user_id is null then
        raise exception 'Authentication required' using errcode = '28000';
    end if;
    select * into plan_row from public.prop_plans where id = p_plan_id;
    if not found then
        raise exception 'Offre prop firm introuvable' using errcode = 'P0002';
    end if;

    insert into public.prop_points (user_id) values (current_user_id) on conflict (user_id) do nothing;
    select balance into points_balance from public.prop_points where user_id = current_user_id for update;
    if points_balance < plan_row.price then
        raise exception 'Points insuffisants pour ce challenge' using errcode = '23514';
    end if;

    select count(*) into active_count
    from public.prop_accounts
    where user_id = current_user_id and status = 'active';
    if active_count >= 5 then
        raise exception 'Cinq comptes prop firm actifs au maximum' using errcode = '23514';
    end if;

    insert into public.prop_accounts (user_id, plan_id, account_size, cash_balance, day_key, day_start_equity)
    values (current_user_id, plan_row.id, plan_row.account_size, plan_row.account_size,
            (now() at time zone 'America/New_York')::date, plan_row.account_size)
    returning id into new_account_id;

    perform public.prop_add_points(current_user_id, -plan_row.price, 'purchase', null, new_account_id);

    return jsonb_build_object('account_id', new_account_id, 'plan_id', plan_row.id, 'price', plan_row.price);
end;
$$;

-- Withdraws the profit of a funded account as points and brings the account back to its starting size.
create or replace function public.request_prop_payout(p_account_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    current_user_id uuid := auth.uid();
    account_row public.prop_accounts%rowtype;
    plan_row public.prop_plans%rowtype;
    busy integer;
    traded_days integer;
    profit numeric(18, 2);
    reward numeric(18, 2);
begin
    if current_user_id is null then
        raise exception 'Authentication required' using errcode = '28000';
    end if;
    select * into account_row
    from public.prop_accounts
    where id = p_account_id and user_id = current_user_id
    for update;
    if not found then
        raise exception 'Compte prop firm introuvable' using errcode = 'P0002';
    end if;
    if account_row.status <> 'active' or account_row.phase <> 'funded' then
        raise exception 'Seul un compte financé actif permet un retrait' using errcode = '23514';
    end if;
    select * into plan_row from public.prop_plans where id = account_row.plan_id;

    select (select count(*) from public.paper_positions where account_id = p_account_id and status = 'open')
         + (select count(*) from public.paper_limit_orders where account_id = p_account_id and status = 'pending')
    into busy;
    if busy > 0 then
        raise exception 'Ferme tes positions et annule tes ordres avant un retrait' using errcode = '23514';
    end if;

    select count(distinct (opened_at at time zone 'America/New_York')::date) into traded_days
    from public.paper_positions
    where account_id = p_account_id and opened_at >= account_row.phase_started_at;
    if traded_days < plan_row.min_days then
        raise exception 'Il faut % jours de trading depuis le dernier retrait', plan_row.min_days using errcode = '23514';
    end if;

    profit := account_row.cash_balance - account_row.account_size;
    if profit <= 0 then
        raise exception 'Aucun gain à retirer' using errcode = '23514';
    end if;
    reward := round(profit * plan_row.payout_share, 2);

    update public.prop_accounts
    set cash_balance = account_size,
        total_payout = total_payout + reward,
        phase_started_at = now(),
        day_key = (now() at time zone 'America/New_York')::date,
        day_start_equity = account_size,
        updated_at = now()
    where id = p_account_id;

    perform public.prop_add_points(current_user_id, reward, 'payout', null, p_account_id);

    return jsonb_build_object('account_id', p_account_id, 'profit', profit, 'points', reward);
end;
$$;

create or replace function public.get_prop_overview()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    current_user_id uuid := auth.uid();
    today date := (now() at time zone 'America/New_York')::date;
    plans jsonb;
    accounts jsonb;
    events jsonb;
begin
    if current_user_id is null then
        raise exception 'Authentication required' using errcode = '28000';
    end if;

    select coalesce(jsonb_agg(to_jsonb(plan_row) order by sort_order), '[]'::jsonb)
    into plans
    from (
        select id, account_size, price, phase1_target, phase2_target, daily_loss, max_loss,
               min_days, payout_share, sort_order
        from public.prop_plans
    ) as plan_row;

    select coalesce(jsonb_agg(to_jsonb(account_row) order by created_at desc), '[]'::jsonb)
    into accounts
    from (
        select owned.id, owned.plan_id, owned.account_size, owned.cash_balance, owned.phase, owned.status,
               owned.fail_reason, owned.total_payout, owned.created_at, owned.ended_at, owned.funded_at,
               live.equity,
               case owned.phase
                   when 'phase1' then round(owned.account_size * (1 + plan.phase1_target), 2)
                   when 'phase2' then round(owned.account_size * (1 + plan.phase2_target), 2)
                   else null
               end as target_equity,
               round(owned.account_size * (1 - plan.max_loss), 2) as max_loss_equity,
               round(case when owned.day_key = today then owned.day_start_equity else live.equity end
                     - owned.account_size * plan.daily_loss, 2) as daily_loss_equity,
               (
                   select count(distinct (held.opened_at at time zone 'America/New_York')::date)
                   from public.paper_positions as held
                   where held.account_id = owned.id and held.opened_at >= owned.phase_started_at
               ) as days_traded,
               plan.min_days,
               plan.payout_share,
               (
                   select count(*) from public.paper_positions as held
                   where held.account_id = owned.id and held.status = 'open'
               ) as open_positions
        from public.prop_accounts as owned
        join public.prop_plans as plan on plan.id = owned.plan_id
        cross join lateral (
            select round(owned.cash_balance + public.prop_open_value(owned.id), 2) as equity
        ) as live
        where owned.user_id = current_user_id
        order by owned.created_at desc
        limit 50
    ) as account_row;

    select coalesce(jsonb_agg(to_jsonb(event_row) order by created_at desc), '[]'::jsonb)
    into events
    from (
        select amount, reason, created_at
        from public.prop_point_events
        where user_id = current_user_id
        order by created_at desc
        limit 20
    ) as event_row;

    return jsonb_build_object(
        'points', coalesce((select balance from public.prop_points where user_id = current_user_id), 0),
        'plans', plans,
        'accounts', accounts,
        'events', events
    );
end;
$$;

revoke all on function public.paper_open_value(uuid) from public, anon, authenticated;
revoke all on function public.prop_open_value(uuid) from public, anon, authenticated;
revoke all on function public.paper_lock_cash(uuid, uuid) from public, anon, authenticated;
revoke all on function public.paper_add_cash(uuid, uuid, numeric) from public, anon, authenticated;
revoke all on function public.prop_add_points(uuid, numeric, text, uuid, uuid) from public, anon, authenticated;
revoke all on function public.evaluate_prop_account(uuid) from public, anon, authenticated;
revoke all on function public.open_paper_position_side(uuid, text, text, numeric, numeric, numeric, numeric, numeric, numeric, uuid) from public, anon, authenticated;
revoke all on function public.place_paper_order(uuid, text, text, numeric, numeric, numeric, numeric, numeric, numeric, uuid) from public, anon, authenticated;
revoke all on function public.cancel_paper_limit_order(uuid, uuid) from public, anon, authenticated;
revoke all on function public.close_paper_position(uuid, uuid, numeric) from public, anon, authenticated;
revoke all on function public.refresh_paper_market(jsonb) from public, anon, authenticated;
revoke all on function public.run_paper_market_cycle(jsonb) from public, anon, authenticated;
revoke all on function public.get_paper_portfolio(uuid) from public, anon;
revoke all on function public.reset_paper_account() from public, anon;
revoke all on function public.get_paper_leaderboard(text) from public;
revoke all on function public.get_prop_leaderboard() from public;
revoke all on function public.buy_prop_account(text) from public, anon;
revoke all on function public.request_prop_payout(uuid) from public, anon;
revoke all on function public.get_prop_overview() from public, anon;

grant execute on function public.paper_open_value(uuid) to service_role;
grant execute on function public.prop_open_value(uuid) to service_role;
grant execute on function public.paper_lock_cash(uuid, uuid) to service_role;
grant execute on function public.paper_add_cash(uuid, uuid, numeric) to service_role;
grant execute on function public.prop_add_points(uuid, numeric, text, uuid, uuid) to service_role;
grant execute on function public.evaluate_prop_account(uuid) to service_role;
grant execute on function public.open_paper_position_side(uuid, text, text, numeric, numeric, numeric, numeric, numeric, numeric, uuid) to service_role;
grant execute on function public.place_paper_order(uuid, text, text, numeric, numeric, numeric, numeric, numeric, numeric, uuid) to service_role;
grant execute on function public.cancel_paper_limit_order(uuid, uuid) to service_role;
grant execute on function public.close_paper_position(uuid, uuid, numeric) to service_role;
grant execute on function public.refresh_paper_market(jsonb) to service_role;
grant execute on function public.run_paper_market_cycle(jsonb) to service_role;
grant execute on function public.get_paper_portfolio(uuid) to authenticated;
grant execute on function public.reset_paper_account() to authenticated;
grant execute on function public.get_paper_leaderboard(text) to anon, authenticated;
grant execute on function public.get_prop_leaderboard() to anon, authenticated;
grant execute on function public.buy_prop_account(text) to authenticated;
grant execute on function public.request_prop_payout(uuid) to authenticated;
grant execute on function public.get_prop_overview() to authenticated;
