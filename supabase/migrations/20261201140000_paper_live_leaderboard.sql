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
               wallet.cash_balance
               + coalesce((
                   select sum(position.margin_locked + position.quantity * (position.current_price - position.entry_price))
                   from public.paper_positions as position
                   where position.user_id = wallet.user_id and position.status = 'open'
               ), 0)
               + coalesce((
                   select sum(pending.reserved_margin)
                   from public.paper_limit_orders as pending
                   where pending.user_id = wallet.user_id and pending.status = 'pending'
               ), 0) as current_equity,
               greatest(
                   wallet.updated_at,
                   (select max(trade.created_at) from public.paper_trades as trade where trade.user_id = wallet.user_id)
               ) as last_updated
        from public.paper_wallets as wallet
        where exists (
            select 1 from public.paper_trades as trade
            where trade.user_id = wallet.user_id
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
           ranked.display_name,
           ranked.account_pnl,
           ranked.account_return,
           ranked.last_updated
    from ranked
    order by ranked.account_pnl desc, ranked.display_name
    limit 100;
end;
$$;

revoke all on function public.get_paper_leaderboard(text) from public;
grant execute on function public.get_paper_leaderboard(text) to anon, authenticated;
