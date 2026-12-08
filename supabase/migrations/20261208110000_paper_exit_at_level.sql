-- Stops, targets and limit exits are filled at their own level instead of the price sampled when
-- the scheduled check runs, which could be far past the level after a fast move.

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

    return jsonb_build_object('filled_orders', filled_orders, 'closed_positions', closed_positions);
end;
$$;

revoke all on function public.run_paper_market_cycle(jsonb) from public, anon, authenticated;
grant execute on function public.run_paper_market_cycle(jsonb) to service_role;
