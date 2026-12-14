-- Stop entry orders: buy above or sell below the market, to trade a breakout.
-- They rest in paper_limit_orders like limit orders and are filled at the market price once their level is crossed.

alter table public.paper_limit_orders
    add column if not exists order_type text not null default 'limit';
alter table public.paper_limit_orders
    drop constraint if exists paper_limit_orders_order_type_check;
alter table public.paper_limit_orders
    add constraint paper_limit_orders_order_type_check check (order_type in ('limit', 'stop'));

drop function if exists public.place_paper_order(uuid, text, text, numeric, numeric, numeric, numeric, numeric, numeric, uuid);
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
    p_account_id uuid default null,
    p_order_type text default 'limit'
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
    if p_order_type is null or p_order_type not in ('limit', 'stop') then
        raise exception 'Ordre simulé invalide' using errcode = '22023';
    end if;
    if p_side not in ('long', 'short')
       or p_current_price is null or p_current_price <= 0 or p_current_price > 1000000
       or (p_limit_price is not null and (p_limit_price <= 0 or p_limit_price > 1000000)) then
        raise exception 'Ordre simulé invalide' using errcode = '22023';
    end if;

    -- A limit order buys below (sells above) the market; a stop order buys above (sells below) it.
    -- Either one already reached by the market is filled at once at the market price.
    if p_limit_price is null
       or (p_order_type = 'limit' and p_side = 'long' and p_current_price <= p_limit_price)
       or (p_order_type = 'limit' and p_side = 'short' and p_current_price >= p_limit_price)
       or (p_order_type = 'stop' and p_side = 'long' and p_current_price >= p_limit_price)
       or (p_order_type = 'stop' and p_side = 'short' and p_current_price <= p_limit_price) then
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
        take_profit_price, stop_loss_price, reserved_margin, order_type
    )
    values (
        p_user_id, p_account_id, p_symbol, p_side, p_quantity, p_leverage, p_limit_price,
        round(p_take_profit, 6), round(p_stop_loss, 6), reserved_amount, p_order_type
    )
    returning id into order_id;

    perform public.paper_add_cash(p_user_id, p_account_id, -reserved_amount);

    return jsonb_build_object(
        'order_id', order_id, 'status', 'pending', 'side', p_side, 'symbol', p_symbol,
        'quantity', p_quantity, 'limit_price', p_limit_price, 'reserved_margin', reserved_amount,
        'order_type', p_order_type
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
        -- A limit order waits for a better price, a stop order for the price to break through its level.
        if (order_row.order_type = 'stop' and direction * (market_price - order_row.limit_price) < 0)
           or (order_row.order_type <> 'stop' and direction * (market_price - order_row.limit_price) > 0) then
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
               margin_locked, fees_paid, take_profit_price, stop_loss_price, limit_exit_price, trail_distance, breakeven_at, opened_at,
               round(public.paper_direction(side) * quantity * (current_price - entry_price), 2) as unrealized_pnl,
               public.paper_liquidation_price(side, entry_price, leverage) as liquidation_price
        from public.paper_positions
        where user_id = current_user_id and account_id is not distinct from p_account_id and status = 'open'
    ) as position_row;

    select coalesce(jsonb_agg(to_jsonb(order_row) order by created_at), '[]'::jsonb)
    into pending_orders
    from (
        select id, symbol, side, quantity, leverage, limit_price, order_type,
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

revoke all on function public.place_paper_order(uuid, text, text, numeric, numeric, numeric, numeric, numeric, numeric, uuid, text) from public, anon, authenticated;
grant execute on function public.place_paper_order(uuid, text, text, numeric, numeric, numeric, numeric, numeric, numeric, uuid, text) to service_role;
revoke all on function public.run_paper_market_cycle(jsonb) from public, anon, authenticated;
grant execute on function public.run_paper_market_cycle(jsonb) to service_role;
revoke all on function public.get_paper_portfolio(uuid) from public, anon;
grant execute on function public.get_paper_portfolio(uuid) to authenticated;
