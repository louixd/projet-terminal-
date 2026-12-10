-- Partial closes, a trailing stop and an automatic move of the stop to the entry price.
alter table public.paper_positions
    add column if not exists trail_distance numeric(18, 6)
        check (trail_distance is null or trail_distance > 0),
    add column if not exists breakeven_at numeric(18, 6)
        check (breakeven_at is null or breakeven_at > 0);

-- Runs whenever a position row changes, so the stop follows each price the market cycle records.
-- The stop only ever moves in the winning direction.
create or replace function public.paper_trail_stop()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
    direction integer;
    candidate numeric(18, 6);
begin
    if new.status <> 'open' or (new.trail_distance is null and new.breakeven_at is null) then
        return new;
    end if;
    direction := public.paper_direction(new.side);

    if new.breakeven_at is not null and direction * (new.current_price - new.breakeven_at) >= 0 then
        if new.stop_loss_price is null or direction * (new.entry_price - new.stop_loss_price) > 0 then
            new.stop_loss_price := new.entry_price;
        end if;
        new.breakeven_at := null;
    end if;

    if new.trail_distance is not null then
        candidate := round(new.current_price - direction * new.trail_distance, 6);
        if candidate > 0 and (new.stop_loss_price is null or direction * (candidate - new.stop_loss_price) > 0) then
            new.stop_loss_price := candidate;
        end if;
    end if;
    return new;
end;
$$;

drop trigger if exists paper_positions_trail_stop on public.paper_positions;
create trigger paper_positions_trail_stop
    before update on public.paper_positions
    for each row execute function public.paper_trail_stop();

-- The caller's own position only: no price is taken from the browser, the last recorded price is used.
create or replace function public.set_paper_position_trailing(
    p_position_id uuid,
    p_trail_distance numeric,
    p_breakeven_at numeric
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    current_user_id uuid := auth.uid();
    position_row public.paper_positions%rowtype;
    direction integer;
begin
    if current_user_id is null then
        raise exception 'Authentication required' using errcode = '28000';
    end if;
    if p_position_id is null
       or (p_trail_distance is not null and (p_trail_distance <= 0 or p_trail_distance > 1000000))
       or (p_breakeven_at is not null and (p_breakeven_at <= 0 or p_breakeven_at > 1000000)) then
        raise exception 'Réglage du stop invalide' using errcode = '22023';
    end if;

    select * into position_row
    from public.paper_positions
    where id = p_position_id and user_id = current_user_id and status = 'open'
    for update;
    if not found then
        raise exception 'Position ouverte introuvable' using errcode = 'P0002';
    end if;

    direction := public.paper_direction(position_row.side);
    if p_trail_distance is not null and position_row.side = 'long' and p_trail_distance >= position_row.current_price then
        raise exception 'Distance du stop suiveur trop grande' using errcode = '22023';
    end if;
    if p_breakeven_at is not null and direction * (p_breakeven_at - position_row.entry_price) <= 0 then
        raise exception 'Le seuil de point mort doit être du côté gagnant de l’entrée' using errcode = '22023';
    end if;

    update public.paper_positions
    set trail_distance = round(p_trail_distance, 6),
        breakeven_at = round(p_breakeven_at, 6)
    where id = p_position_id
    returning * into position_row;

    return jsonb_build_object(
        'position_id', p_position_id, 'trail_distance', position_row.trail_distance,
        'breakeven_at', position_row.breakeven_at, 'stop_loss_price', position_row.stop_loss_price
    );
end;
$$;

-- Closes a share of a position: that share becomes a position of its own, closed by the usual function,
-- so fees, liquidation and prop firm rules apply exactly as for a full close.
create or replace function public.close_paper_position_part(
    p_user_id uuid,
    p_position_id uuid,
    p_fraction numeric,
    p_price numeric
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    position_row public.paper_positions%rowtype;
    part_id uuid := gen_random_uuid();
    part_quantity numeric(18, 6);
    part_margin numeric(18, 2);
    part_fees numeric(18, 2);
begin
    if p_fraction is null or p_fraction <= 0 or p_fraction > 1 then
        raise exception 'Clôture invalide' using errcode = '22023';
    end if;
    if p_fraction = 1 then
        return public.close_paper_position(p_user_id, p_position_id, p_price);
    end if;

    select * into position_row
    from public.paper_positions
    where id = p_position_id and user_id = p_user_id and status = 'open'
    for update;
    if not found then
        raise exception 'Position ouverte introuvable' using errcode = 'P0002';
    end if;

    part_quantity := round(position_row.quantity * p_fraction, 6);
    if part_quantity <= 0 or part_quantity >= position_row.quantity then
        raise exception 'Position trop petite pour une clôture partielle' using errcode = '22023';
    end if;
    part_margin := round(position_row.margin_locked * p_fraction, 2);
    part_fees := round(position_row.fees_paid * p_fraction, 2);

    insert into public.paper_positions
    select (jsonb_populate_record(null::public.paper_positions, to_jsonb(position_row) || jsonb_build_object(
        'id', part_id, 'quantity', part_quantity, 'margin_locked', part_margin, 'fees_paid', part_fees,
        'take_profit_price', null, 'stop_loss_price', null, 'limit_exit_price', null,
        'trail_distance', null, 'breakeven_at', null
    ))).*;

    update public.paper_positions
    set quantity = quantity - part_quantity,
        margin_locked = margin_locked - part_margin,
        fees_paid = fees_paid - part_fees
    where id = p_position_id;

    return public.close_paper_position(p_user_id, part_id, p_price)
        || jsonb_build_object('partial', true, 'remaining_quantity', position_row.quantity - part_quantity);
end;
$$;

-- Same function as before, with the two new columns in each open position.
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

revoke all on function public.paper_trail_stop() from public, anon, authenticated;
revoke all on function public.close_paper_position_part(uuid, uuid, numeric, numeric) from public, anon, authenticated;
revoke all on function public.set_paper_position_trailing(uuid, numeric, numeric) from public, anon;
grant execute on function public.close_paper_position_part(uuid, uuid, numeric, numeric) to service_role;
grant execute on function public.set_paper_position_trailing(uuid, numeric, numeric) to authenticated;
