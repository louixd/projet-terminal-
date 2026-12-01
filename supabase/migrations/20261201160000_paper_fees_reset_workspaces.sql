alter table public.paper_positions
    add column if not exists fees_paid numeric(18, 2) not null default 0 check (fees_paid >= 0);
alter table public.paper_wallets
    add column if not exists reset_count integer not null default 0;

-- Simulated trading costs: 0.05 % commission on each side, 0.02 % bid/ask spread.
create or replace function public.paper_fee_rate()
returns numeric
language sql
immutable
set search_path = ''
as $$ select 0.0005::numeric; $$;

create or replace function public.paper_spread_rate()
returns numeric
language sql
immutable
set search_path = ''
as $$ select 0.0002::numeric; $$;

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

    insert into public.paper_wallets (user_id) values (p_user_id) on conflict (user_id) do nothing;
    select * into wallet_row from public.paper_wallets where user_id = p_user_id for update;
    if wallet_row.cash_balance + coalesce(p_prepaid_margin, 0) < required_margin + open_fee then
        raise exception 'Liquidités virtuelles insuffisantes (marge + frais)' using errcode = '23514';
    end if;

    insert into public.paper_positions (
        user_id, symbol, side, quantity, leverage, entry_price, current_price,
        margin_locked, take_profit_price, stop_loss_price, fees_paid
    )
    values (
        p_user_id, p_symbol, p_side, p_quantity, p_leverage, fill_price, fill_price,
        required_margin, round(p_take_profit, 6), round(p_stop_loss, 6), open_fee
    )
    returning id into new_position_id;

    update public.paper_wallets
    set cash_balance = cash_balance + coalesce(p_prepaid_margin, 0) - required_margin - open_fee,
        updated_at = now()
    where user_id = p_user_id;

    insert into public.paper_trades (user_id, position_id, symbol, action, quantity, leverage, price)
    values (p_user_id, new_position_id, p_symbol, case when p_side = 'short' then 'short' else 'buy' end,
            p_quantity, p_leverage, fill_price);

    return jsonb_build_object(
        'position_id', new_position_id, 'status', 'filled', 'side', p_side, 'symbol', p_symbol,
        'quantity', p_quantity, 'leverage', p_leverage, 'price', fill_price,
        'margin', required_margin, 'fee', open_fee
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

    update public.paper_wallets
    set cash_balance = cash_balance + cash_return, updated_at = now()
    where user_id = p_user_id;

    update public.paper_positions
    set status = close_status,
        current_price = final_price,
        exit_price = final_price,
        realized_pnl = net_pnl,
        fees_paid = fees_paid + close_fee,
        limit_exit_price = null,
        closed_at = now()
    where id = p_position_id;

    insert into public.paper_trades (user_id, position_id, symbol, action, quantity, leverage, price, realized_pnl)
    values (p_user_id, p_position_id, position_row.symbol, trade_action,
            position_row.quantity, position_row.leverage, final_price, net_pnl);

    return jsonb_build_object(
        'position_id', p_position_id, 'status', close_status, 'side', position_row.side,
        'price', final_price, 'realized_pnl', net_pnl, 'fees', position_row.fees_paid + close_fee,
        'cash_return', cash_return
    );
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
               margin_locked, fees_paid, take_profit_price, stop_loss_price, limit_exit_price, opened_at,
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
               fees_paid,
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
        'total_fees', coalesce(round(sum(fees_paid), 2), 0),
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
        'reset_count', wallet_row.reset_count,
        'fee_rate', public.paper_fee_rate(),
        'spread_rate', public.paper_spread_rate(),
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

    delete from public.paper_limit_orders where user_id = current_user_id;
    delete from public.paper_trades where user_id = current_user_id;
    delete from public.paper_positions where user_id = current_user_id;
    delete from public.paper_equity_snapshots where user_id = current_user_id;

    update public.paper_wallets
    set cash_balance = initial_balance,
        reset_count = reset_count + 1,
        updated_at = now()
    where user_id = current_user_id;

    return jsonb_build_object('status', 'reset', 'cash_balance', wallet_row.initial_balance, 'reset_count', wallet_row.reset_count + 1);
end;
$$;

create table if not exists public.chart_workspaces (
    user_id uuid primary key references auth.users(id) on delete cascade,
    settings jsonb,
    drawings jsonb,
    layout text check (layout is null or layout in ('1', '2', '3', '4')),
    updated_at timestamptz not null default now(),
    constraint chart_workspaces_size check (
        coalesce(pg_column_size(settings), 0) < 200000 and coalesce(pg_column_size(drawings), 0) < 1000000
    )
);

alter table public.chart_workspaces enable row level security;
revoke all on public.chart_workspaces from anon, authenticated;
grant select, insert, update on public.chart_workspaces to authenticated;
grant all on public.chart_workspaces to service_role;

drop policy if exists "Users can read their own chart workspace" on public.chart_workspaces;
create policy "Users can read their own chart workspace"
    on public.chart_workspaces for select to authenticated
    using ((select auth.uid()) = user_id);

drop policy if exists "Users can create their own chart workspace" on public.chart_workspaces;
create policy "Users can create their own chart workspace"
    on public.chart_workspaces for insert to authenticated
    with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own chart workspace" on public.chart_workspaces;
create policy "Users can update their own chart workspace"
    on public.chart_workspaces for update to authenticated
    using ((select auth.uid()) = user_id)
    with check ((select auth.uid()) = user_id);

revoke all on function public.open_paper_position_side(uuid, text, text, numeric, numeric, numeric, numeric, numeric, numeric) from public, anon, authenticated;
revoke all on function public.close_paper_position(uuid, uuid, numeric) from public, anon, authenticated;
revoke all on function public.get_paper_portfolio() from public, anon;
revoke all on function public.reset_paper_account() from public, anon;
grant execute on function public.open_paper_position_side(uuid, text, text, numeric, numeric, numeric, numeric, numeric, numeric) to service_role;
grant execute on function public.close_paper_position(uuid, uuid, numeric) to service_role;
grant execute on function public.get_paper_portfolio() to authenticated;
grant execute on function public.reset_paper_account() to authenticated;
