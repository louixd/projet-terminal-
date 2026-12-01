alter table public.paper_positions
    add column if not exists side text not null default 'long' check (side in ('long', 'short'));
alter table public.paper_limit_orders
    add column if not exists side text not null default 'long' check (side in ('long', 'short'));

alter table public.paper_trades drop constraint if exists paper_trades_action_check;
alter table public.paper_trades
    add constraint paper_trades_action_check check (action in ('buy', 'sell', 'short', 'cover', 'liquidation'));

create index if not exists paper_positions_user_closed_idx
    on public.paper_positions (user_id, closed_at desc)
    where status <> 'open';

create or replace function public.paper_direction(p_side text)
returns integer
language sql
immutable
set search_path = ''
as $$
    select case when p_side = 'short' then -1 else 1 end;
$$;

create or replace function public.paper_liquidation_price(p_side text, p_entry numeric, p_leverage numeric)
returns numeric
language sql
immutable
set search_path = ''
as $$
    select case
        when p_side = 'short' then round(p_entry * (1 + 1 / p_leverage), 6)
        when p_leverage > 1 then round(p_entry * (1 - 1 / p_leverage), 6)
        else null
    end;
$$;

create or replace function public.paper_open_value(p_user_id uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
    select coalesce(sum(
        position.margin_locked
        + public.paper_direction(position.side) * position.quantity * (position.current_price - position.entry_price)
    ), 0)
    + coalesce((
        select sum(pending.reserved_margin)
        from public.paper_limit_orders as pending
        where pending.user_id = p_user_id and pending.status = 'pending'
    ), 0)
    from public.paper_positions as position
    where position.user_id = p_user_id and position.status = 'open';
$$;

create or replace function public.paper_brackets_valid(p_side text, p_reference numeric, p_take_profit numeric, p_stop_loss numeric)
returns boolean
language sql
immutable
set search_path = ''
as $$
    select case
        when p_side = 'short' then (p_take_profit is null or p_take_profit < p_reference)
                               and (p_stop_loss is null or p_stop_loss > p_reference)
        else (p_take_profit is null or p_take_profit > p_reference)
         and (p_stop_loss is null or p_stop_loss < p_reference)
    end;
$$;

create or replace function public.open_paper_position_side(
    p_user_id uuid,
    p_symbol text,
    p_side text,
    p_quantity numeric,
    p_leverage numeric,
    p_price numeric,
    p_take_profit numeric,
    p_stop_loss numeric,
    p_prepaid_margin numeric default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    wallet_row public.paper_wallets%rowtype;
    new_position_id uuid;
    required_margin numeric(18, 2);
begin
    if p_user_id is null
       or p_symbol is null or p_symbol !~ '^[A-Z0-9][A-Z0-9./-]{0,19}$'
       or p_side not in ('long', 'short')
       or p_quantity is null or p_quantity <= 0 or p_quantity > 1000000
       or p_leverage is null or p_leverage < 1 or p_leverage > 10
       or p_price is null or p_price <= 0 or p_price > 1000000 then
        raise exception 'Ordre simulé invalide' using errcode = '22023';
    end if;
    if not public.paper_brackets_valid(p_side, p_price, p_take_profit, p_stop_loss) then
        raise exception 'Niveaux de sortie invalides : en long, TP au-dessus et SL en dessous de l’entrée ; en short, l’inverse'
            using errcode = '22023';
    end if;

    p_quantity := round(p_quantity, 6);
    p_price := round(p_price, 6);
    p_leverage := round(p_leverage, 2);
    required_margin := round(p_quantity * p_price / p_leverage, 2);
    if required_margin < 0.01 then
        raise exception 'La marge doit être d’au moins un centime' using errcode = '22023';
    end if;

    insert into public.paper_wallets (user_id) values (p_user_id) on conflict (user_id) do nothing;
    select * into wallet_row from public.paper_wallets where user_id = p_user_id for update;
    if wallet_row.cash_balance + coalesce(p_prepaid_margin, 0) < required_margin then
        raise exception 'Liquidités virtuelles insuffisantes' using errcode = '23514';
    end if;

    insert into public.paper_positions (
        user_id, symbol, side, quantity, leverage, entry_price, current_price,
        margin_locked, take_profit_price, stop_loss_price
    )
    values (
        p_user_id, p_symbol, p_side, p_quantity, p_leverage, p_price, p_price,
        required_margin, round(p_take_profit, 6), round(p_stop_loss, 6)
    )
    returning id into new_position_id;

    update public.paper_wallets
    set cash_balance = cash_balance + coalesce(p_prepaid_margin, 0) - required_margin,
        updated_at = now()
    where user_id = p_user_id;

    insert into public.paper_trades (user_id, position_id, symbol, action, quantity, leverage, price)
    values (p_user_id, new_position_id, p_symbol, case when p_side = 'short' then 'short' else 'buy' end,
            p_quantity, p_leverage, p_price);

    return jsonb_build_object(
        'position_id', new_position_id, 'status', 'filled', 'side', p_side, 'symbol', p_symbol,
        'quantity', p_quantity, 'leverage', p_leverage, 'price', p_price, 'margin', required_margin
    );
end;
$$;

create or replace function public.place_paper_order(
    p_user_id uuid,
    p_symbol text,
    p_side text,
    p_quantity numeric,
    p_leverage numeric,
    p_limit_price numeric,
    p_take_profit numeric,
    p_stop_loss numeric,
    p_current_price numeric
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    wallet_row public.paper_wallets%rowtype;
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
            p_user_id, p_symbol, p_side, p_quantity, p_leverage, p_current_price, p_take_profit, p_stop_loss, 0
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

    insert into public.paper_wallets (user_id) values (p_user_id) on conflict (user_id) do nothing;
    select * into wallet_row from public.paper_wallets where user_id = p_user_id for update;
    if wallet_row.cash_balance < reserved_amount then
        raise exception 'Liquidités virtuelles insuffisantes' using errcode = '23514';
    end if;

    insert into public.paper_limit_orders (
        user_id, symbol, side, quantity, leverage, limit_price,
        take_profit_price, stop_loss_price, reserved_margin
    )
    values (
        p_user_id, p_symbol, p_side, p_quantity, p_leverage, p_limit_price,
        round(p_take_profit, 6), round(p_stop_loss, 6), reserved_amount
    )
    returning id into order_id;

    update public.paper_wallets
    set cash_balance = cash_balance - reserved_amount, updated_at = now()
    where user_id = p_user_id;

    return jsonb_build_object(
        'order_id', order_id, 'status', 'pending', 'side', p_side, 'symbol', p_symbol,
        'quantity', p_quantity, 'limit_price', p_limit_price, 'reserved_margin', reserved_amount
    );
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
    final_price numeric(18, 6);
    liquidation_level numeric(18, 6);
    pnl numeric(18, 2);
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

    final_price := round(p_price, 6);
    trade_action := case when position_row.side = 'short' then 'cover' else 'sell' end;
    liquidation_level := public.paper_liquidation_price(position_row.side, position_row.entry_price, position_row.leverage);
    if liquidation_level is not null and (
        (position_row.side = 'long' and final_price <= liquidation_level)
        or (position_row.side = 'short' and final_price >= liquidation_level)
    ) then
        final_price := liquidation_level;
        close_status := 'liquidated';
        trade_action := 'liquidation';
    end if;

    pnl := round(public.paper_direction(position_row.side) * position_row.quantity * (final_price - position_row.entry_price), 2);
    cash_return := greatest(0, position_row.margin_locked + pnl);

    update public.paper_wallets
    set cash_balance = cash_balance + cash_return, updated_at = now()
    where user_id = p_user_id;

    update public.paper_positions
    set status = close_status,
        current_price = final_price,
        exit_price = final_price,
        realized_pnl = pnl,
        limit_exit_price = null,
        closed_at = now()
    where id = p_position_id;

    insert into public.paper_trades (user_id, position_id, symbol, action, quantity, leverage, price, realized_pnl)
    values (p_user_id, p_position_id, position_row.symbol, trade_action,
            position_row.quantity, position_row.leverage, final_price, pnl);

    return jsonb_build_object(
        'position_id', p_position_id, 'status', close_status, 'side', position_row.side,
        'price', final_price, 'realized_pnl', pnl, 'cash_return', cash_return
    );
end;
$$;

create or replace function public.set_paper_position_brackets(
    p_user_id uuid,
    p_position_id uuid,
    p_take_profit numeric,
    p_stop_loss numeric,
    p_current_price numeric
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    position_row public.paper_positions%rowtype;
    direction integer;
begin
    if p_user_id is null or p_position_id is null
       or p_current_price is null or p_current_price <= 0 or p_current_price > 1000000 then
        raise exception 'Position ou cours invalide' using errcode = '22023';
    end if;

    select * into position_row
    from public.paper_positions
    where id = p_position_id and user_id = p_user_id and status = 'open'
    for update;
    if not found then
        raise exception 'Position ouverte introuvable' using errcode = 'P0002';
    end if;

    if not public.paper_brackets_valid(position_row.side, position_row.entry_price, p_take_profit, p_stop_loss) then
        raise exception 'Niveaux de sortie invalides : en long, TP au-dessus et SL en dessous de l’entrée ; en short, l’inverse'
            using errcode = '22023';
    end if;

    direction := public.paper_direction(position_row.side);
    if (p_take_profit is not null and direction * (p_current_price - p_take_profit) >= 0)
       or (p_stop_loss is not null and direction * (p_current_price - p_stop_loss) <= 0) then
        return public.close_paper_position(p_user_id, p_position_id, p_current_price)
            || jsonb_build_object('brackets_triggered', true);
    end if;

    update public.paper_positions
    set take_profit_price = round(p_take_profit, 6),
        stop_loss_price = round(p_stop_loss, 6)
    where id = p_position_id;

    return jsonb_build_object(
        'position_id', p_position_id, 'status', 'updated',
        'take_profit_price', p_take_profit, 'stop_loss_price', p_stop_loss
    );
end;
$$;

create or replace function public.place_paper_sell_limit(
    p_user_id uuid,
    p_position_id uuid,
    p_limit_price numeric,
    p_current_price numeric
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    position_row public.paper_positions%rowtype;
begin
    if (p_limit_price is not null and (p_limit_price <= 0 or p_limit_price > 1000000))
       or (p_limit_price is not null and (p_current_price is null or p_current_price <= 0 or p_current_price > 1000000)) then
        raise exception 'Prix limite ou cours invalide' using errcode = '22023';
    end if;

    select * into position_row
    from public.paper_positions
    where id = p_position_id and user_id = p_user_id and status = 'open'
    for update;
    if not found then
        raise exception 'Position ouverte introuvable' using errcode = 'P0002';
    end if;

    if p_limit_price is null then
        update public.paper_positions set limit_exit_price = null where id = p_position_id;
        return jsonb_build_object('position_id', p_position_id, 'status', 'cancelled');
    end if;

    if public.paper_direction(position_row.side) * (p_current_price - p_limit_price) >= 0 then
        return public.close_paper_position(p_user_id, p_position_id, p_current_price)
            || jsonb_build_object('status', 'filled');
    end if;

    update public.paper_positions set limit_exit_price = round(p_limit_price, 6) where id = p_position_id;
    return jsonb_build_object('position_id', p_position_id, 'status', 'pending', 'limit_exit_price', round(p_limit_price, 6));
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

create or replace function public.run_paper_market_cycle(p_prices jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    order_row public.paper_limit_orders%rowtype;
    position_row public.paper_positions%rowtype;
    market_price numeric(18, 6);
    direction integer;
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
                market_price, order_row.take_profit_price, order_row.stop_loss_price, order_row.reserved_margin
            );
            filled_orders := filled_orders + 1;
        exception when others then
            update public.paper_wallets
            set cash_balance = cash_balance + order_row.reserved_margin, updated_at = now()
            where user_id = order_row.user_id;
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
        market_price := round((p_prices ->> position_row.symbol)::numeric, 6);
        direction := public.paper_direction(position_row.side);
        if (position_row.stop_loss_price is not null and direction * (market_price - position_row.stop_loss_price) <= 0)
           or (position_row.take_profit_price is not null and direction * (market_price - position_row.take_profit_price) >= 0)
           or (position_row.limit_exit_price is not null and direction * (market_price - position_row.limit_exit_price) >= 0) then
            perform public.close_paper_position(position_row.user_id, position_row.id, market_price);
            closed_positions := closed_positions + 1;
        end if;
    end loop;

    perform public.refresh_paper_market(p_prices);

    return jsonb_build_object('filled_orders', filled_orders, 'closed_positions', closed_positions);
end;
$$;

create or replace function public.get_paper_portfolio()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    current_user_id uuid := auth.uid();
    wallet_row public.paper_wallets%rowtype;
    open_positions jsonb;
    pending_orders jsonb;
    trade_history jsonb;
    closed_history jsonb;
    stats jsonb;
begin
    if current_user_id is null then
        raise exception 'Authentication required' using errcode = '28000';
    end if;

    insert into public.paper_wallets (user_id) values (current_user_id) on conflict (user_id) do nothing;
    select * into wallet_row from public.paper_wallets where user_id = current_user_id;

    select coalesce(jsonb_agg(to_jsonb(position_row) order by opened_at desc), '[]'::jsonb)
    into open_positions
    from (
        select id, symbol, side, quantity, leverage, entry_price, current_price,
               margin_locked, take_profit_price, stop_loss_price, limit_exit_price, opened_at,
               round(public.paper_direction(side) * quantity * (current_price - entry_price), 2) as unrealized_pnl,
               public.paper_liquidation_price(side, entry_price, leverage) as liquidation_price
        from public.paper_positions
        where user_id = current_user_id and status = 'open'
    ) as position_row;

    select coalesce(jsonb_agg(to_jsonb(order_row) order by created_at), '[]'::jsonb)
    into pending_orders
    from (
        select id, symbol, side, quantity, leverage, limit_price,
               take_profit_price, stop_loss_price, reserved_margin, created_at
        from public.paper_limit_orders
        where user_id = current_user_id and status = 'pending'
    ) as order_row;

    select coalesce(jsonb_agg(to_jsonb(trade_row) order by created_at desc), '[]'::jsonb)
    into trade_history
    from (
        select id, position_id, symbol, action, quantity, leverage, price, realized_pnl, created_at
        from public.paper_trades
        where user_id = current_user_id
        order by created_at desc
        limit 25
    ) as trade_row;

    select coalesce(jsonb_agg(to_jsonb(history_row) order by closed_at desc), '[]'::jsonb)
    into closed_history
    from (
        select id, symbol, side, status, quantity, leverage, entry_price, exit_price,
               margin_locked as invested,
               round(quantity * entry_price, 2) as exposure,
               realized_pnl,
               round(realized_pnl / nullif(margin_locked, 0) * 100, 2) as return_percent,
               take_profit_price, stop_loss_price, opened_at, closed_at
        from public.paper_positions
        where user_id = current_user_id and status <> 'open'
        order by closed_at desc
        limit 100
    ) as history_row;

    select jsonb_build_object(
        'closed_count', count(*),
        'win_count', count(*) filter (where realized_pnl > 0),
        'total_realized', coalesce(round(sum(realized_pnl), 2), 0),
        'best_trade', max(realized_pnl),
        'worst_trade', min(realized_pnl)
    )
    into stats
    from public.paper_positions
    where user_id = current_user_id and status <> 'open';

    return jsonb_build_object(
        'initial_balance', wallet_row.initial_balance,
        'cash_balance', wallet_row.cash_balance,
        'equity', round(wallet_row.cash_balance + public.paper_open_value(current_user_id), 2),
        'last_snapshot_at', (
            select max(snapshot.captured_at)
            from public.paper_equity_snapshots as snapshot
            where snapshot.user_id = current_user_id
        ),
        'positions', open_positions,
        'pending_orders', pending_orders,
        'trades', trade_history,
        'history', closed_history,
        'stats', stats
    );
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
                   (select max(trade.created_at) from public.paper_trades as trade where trade.user_id = wallet.user_id)
               ) as last_updated
        from public.paper_wallets as wallet
        where exists (select 1 from public.paper_trades as trade where trade.user_id = wallet.user_id)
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

revoke all on function public.paper_open_value(uuid) from public, anon, authenticated;
revoke all on function public.open_paper_position_side(uuid, text, text, numeric, numeric, numeric, numeric, numeric, numeric) from public, anon, authenticated;
revoke all on function public.place_paper_order(uuid, text, text, numeric, numeric, numeric, numeric, numeric, numeric) from public, anon, authenticated;
revoke all on function public.close_paper_position(uuid, uuid, numeric) from public, anon, authenticated;
revoke all on function public.set_paper_position_brackets(uuid, uuid, numeric, numeric, numeric) from public, anon, authenticated;
revoke all on function public.place_paper_sell_limit(uuid, uuid, numeric, numeric) from public, anon, authenticated;
revoke all on function public.refresh_paper_market(jsonb) from public, anon, authenticated;
revoke all on function public.run_paper_market_cycle(jsonb) from public, anon, authenticated;
revoke all on function public.get_paper_portfolio() from public, anon;
revoke all on function public.get_paper_leaderboard(text) from public;

grant execute on function public.paper_open_value(uuid) to service_role;
grant execute on function public.open_paper_position_side(uuid, text, text, numeric, numeric, numeric, numeric, numeric, numeric) to service_role;
grant execute on function public.place_paper_order(uuid, text, text, numeric, numeric, numeric, numeric, numeric, numeric) to service_role;
grant execute on function public.close_paper_position(uuid, uuid, numeric) to service_role;
grant execute on function public.set_paper_position_brackets(uuid, uuid, numeric, numeric, numeric) to service_role;
grant execute on function public.place_paper_sell_limit(uuid, uuid, numeric, numeric) to service_role;
grant execute on function public.refresh_paper_market(jsonb) to service_role;
grant execute on function public.run_paper_market_cycle(jsonb) to service_role;
grant execute on function public.get_paper_portfolio() to authenticated;
grant execute on function public.get_paper_leaderboard(text) to anon, authenticated;
