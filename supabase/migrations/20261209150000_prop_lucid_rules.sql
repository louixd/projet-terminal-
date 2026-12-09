-- Prop firm simulation following the LucidFlex rules of Lucid Trading (help centre articles read on
-- 9 December 2026), scaled to the account size from the 150 000 $ plan:
--   evaluation in one step: profit target 6 %, end-of-day trailing loss limit 3 % that locks just
--   above the starting balance, biggest day at most 40 % of the profit, no minimum number of days;
--   funded: same loss limit, no consistency rule; payout after 5 days of at least size / 600 profit,
--   half of the profit up to 2 % of the size, 90 % for the trader, 5 payouts then the account is done;
--   positions are closed at 16:45 New York time and trading resumes at 18:00, Sunday to Friday.
-- Points are removed: an evaluation is started freely. Contract limits and the scaling plan have no
-- equivalent here (orders are sized by quantity and leverage) and are not simulated.

drop function if exists public.buy_prop_account(text);
drop function if exists public.prop_add_points(uuid, numeric, text, uuid, uuid);
drop table if exists public.prop_point_events;
drop table if exists public.prop_points;

alter table public.prop_plans
    drop column if exists price,
    drop column if exists phase1_target,
    drop column if exists phase2_target,
    drop column if exists daily_loss,
    drop column if exists max_loss,
    drop column if exists min_days,
    drop column if exists payout_share;

alter table public.prop_plans
    add column if not exists profit_target numeric(18, 2) not null default 0,
    add column if not exists max_loss numeric(18, 2) not null default 0,
    add column if not exists lock_offset numeric(18, 2) not null default 0,
    add column if not exists consistency numeric(6, 4) not null default 0.40,
    add column if not exists qualifying_days integer not null default 5,
    add column if not exists qualifying_profit numeric(18, 2) not null default 0,
    add column if not exists payout_min numeric(18, 2) not null default 0,
    add column if not exists payout_max numeric(18, 2) not null default 0,
    add column if not exists payout_rate numeric(6, 4) not null default 0.50,
    add column if not exists trader_share numeric(6, 4) not null default 0.90,
    add column if not exists max_payouts integer not null default 5;

-- The 150 000 $ row carries Lucid's own figures; larger sizes keep the same proportions.
update public.prop_plans as plan
set profit_target = figures.profit_target,
    max_loss = figures.max_loss,
    lock_offset = figures.lock_offset,
    qualifying_profit = figures.qualifying_profit,
    payout_min = figures.payout_min,
    payout_max = figures.payout_max
from (values
    ('150k', 9000, 4500, 100, 250, 500, 3000),
    ('250k', 15000, 7500, 170, 420, 830, 5000),
    ('500k', 30000, 15000, 330, 830, 1670, 10000),
    ('1m', 60000, 30000, 670, 1670, 3330, 20000),
    ('5m', 300000, 150000, 3330, 8330, 16670, 100000),
    ('10m', 600000, 300000, 6670, 16670, 33330, 200000)
) as figures (id, profit_target, max_loss, lock_offset, qualifying_profit, payout_min, payout_max)
where plan.id = figures.id;

alter table public.prop_accounts drop constraint if exists prop_accounts_phase_check;
alter table public.prop_accounts drop constraint if exists prop_accounts_status_check;
alter table public.prop_accounts drop constraint if exists prop_accounts_fail_reason_check;
update public.prop_accounts set phase = 'evaluation' where phase in ('phase1', 'phase2');
update public.prop_accounts set fail_reason = 'max_loss' where fail_reason = 'daily_loss';
alter table public.prop_accounts alter column phase set default 'evaluation';
alter table public.prop_accounts
    add constraint prop_accounts_phase_check check (phase in ('evaluation', 'funded')),
    add constraint prop_accounts_status_check check (status in ('active', 'failed', 'live')),
    add constraint prop_accounts_fail_reason_check check (fail_reason is null or fail_reason = 'max_loss');

alter table public.prop_accounts drop column if exists day_start_equity;
alter table public.prop_accounts
    add column if not exists eod_balance numeric(18, 2),
    add column if not exists eod_high numeric(18, 2),
    add column if not exists loss_floor numeric(18, 2),
    add column if not exists cycle_start_balance numeric(18, 2),
    add column if not exists payout_count integer not null default 0;

update public.prop_accounts as owned
set eod_balance = coalesce(owned.eod_balance, owned.cash_balance),
    eod_high = coalesce(owned.eod_high, greatest(owned.account_size, owned.cash_balance)),
    loss_floor = coalesce(owned.loss_floor, owned.account_size - plan.max_loss),
    cycle_start_balance = coalesce(owned.cycle_start_balance, owned.account_size)
from public.prop_plans as plan
where plan.id = owned.plan_id;

alter table public.prop_accounts
    alter column eod_balance set not null,
    alter column eod_high set not null,
    alter column loss_floor set not null,
    alter column cycle_start_balance set not null;

-- Result of each finished trading day, used by the consistency rule and by payout qualifying days.
create table if not exists public.prop_days (
    account_id uuid not null references public.prop_accounts(id) on delete cascade,
    day date not null,
    profit numeric(18, 2) not null,
    recorded_at timestamptz not null default now(),
    primary key (account_id, day)
);

create table if not exists public.prop_payouts (
    id uuid primary key default gen_random_uuid(),
    account_id uuid not null references public.prop_accounts(id) on delete cascade,
    user_id uuid not null references auth.users(id) on delete cascade,
    amount numeric(18, 2) not null check (amount > 0),
    trader_amount numeric(18, 2) not null check (trader_amount > 0),
    created_at timestamptz not null default now()
);

create index if not exists prop_payouts_user_idx on public.prop_payouts (user_id, created_at desc);

alter table public.prop_days enable row level security;
alter table public.prop_payouts enable row level security;
revoke all on public.prop_days, public.prop_payouts from anon, authenticated;
grant select on public.prop_payouts to authenticated;
grant all on public.prop_days, public.prop_payouts to service_role;

drop policy if exists "Users can read their own prop payouts" on public.prop_payouts;
create policy "Users can read their own prop payouts"
    on public.prop_payouts for select to authenticated
    using ((select auth.uid()) = user_id);

-- Single clock for every prop rule.
create or replace function public.prop_now()
returns timestamptz
language sql
stable
set search_path = ''
as $$ select now(); $$;

-- Prop accounts trade from Sunday 18:00 to Friday 16:45 New York time, with a daily break from 16:45 to 18:00.
create or replace function public.prop_market_closed(p_at timestamptz)
returns boolean
language sql
stable
set search_path = ''
as $$
    select case extract(dow from p_at at time zone 'America/New_York')::integer
        when 6 then true
        when 0 then (p_at at time zone 'America/New_York')::time < time '18:00'
        when 5 then (p_at at time zone 'America/New_York')::time >= time '16:45'
        else (p_at at time zone 'America/New_York')::time >= time '16:45'
         and (p_at at time zone 'America/New_York')::time < time '18:00'
    end;
$$;

-- A trading day runs from one evening reopening to the next 16:45 close: it changes at 17:00 New York time.
create or replace function public.prop_session_day(p_at timestamptz)
returns date
language sql
stable
set search_path = ''
as $$
    select ((p_at at time zone 'America/New_York') + interval '7 hours')::date;
$$;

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
    if public.prop_market_closed(public.prop_now()) then
        raise exception 'Les comptes prop firm sont fermés de 16 h 45 à 18 h (heure de New York) et le week-end'
            using errcode = '23514';
    end if;
    return available;
end;
$$;

create or replace function public.prop_evaluate(p_account_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
    account_row public.prop_accounts%rowtype;
    plan_row public.prop_plans%rowtype;
    held_row public.paper_positions%rowtype;
    moment timestamptz := public.prop_now();
    session_day date := public.prop_session_day(public.prop_now());
    equity numeric(18, 2);
    profit numeric(18, 2);
    best_day numeric(18, 2);
    failed boolean;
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
    failed := equity <= account_row.loss_floor;
    if failed then
        update public.prop_accounts
        set status = 'failed', fail_reason = 'max_loss', ended_at = moment, updated_at = moment
        where id = p_account_id;
    end if;

    -- Positions and resting orders are cleared when the account fails and at the 16:45 close.
    if failed or public.prop_market_closed(moment) then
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
        set status = 'cancelled', cancelled_at = moment
        where account_id = p_account_id and status = 'pending';
        select * into account_row from public.prop_accounts where id = p_account_id;
    end if;
    if failed then
        return 'failed';
    end if;

    -- End of day: the day's result is recorded and the loss limit trails the highest closing balance
    -- until it locks just above the starting balance.
    if account_row.day_key <> session_day then
        equity := round(account_row.cash_balance + public.prop_open_value(p_account_id), 2);
        if equity <> account_row.eod_balance then
            insert into public.prop_days (account_id, day, profit, recorded_at)
            values (p_account_id, account_row.day_key, equity - account_row.eod_balance, moment)
            on conflict (account_id, day) do update set profit = public.prop_days.profit + excluded.profit;
        end if;
        account_row.eod_high := greatest(account_row.eod_high, equity);
        account_row.loss_floor := greatest(
            account_row.loss_floor,
            least(account_row.account_size + plan_row.lock_offset, account_row.eod_high - plan_row.max_loss)
        );
        account_row.eod_balance := equity;
        update public.prop_accounts
        set day_key = session_day, eod_balance = account_row.eod_balance, eod_high = account_row.eod_high,
            loss_floor = account_row.loss_floor, updated_at = moment
        where id = p_account_id;
    end if;

    if account_row.phase <> 'evaluation' then
        return 'active';
    end if;

    profit := account_row.cash_balance - account_row.account_size;
    if profit < plan_row.profit_target then
        return 'active';
    end if;
    if exists (select 1 from public.paper_positions where account_id = p_account_id and status = 'open')
       or exists (select 1 from public.paper_limit_orders where account_id = p_account_id and status = 'pending') then
        return 'active';
    end if;

    -- Consistency: the best day, today included, may not exceed its share of the total profit.
    select greatest(coalesce(max(day_row.profit), 0), account_row.cash_balance - account_row.eod_balance)
    into best_day
    from public.prop_days as day_row
    where day_row.account_id = p_account_id and day_row.recorded_at >= account_row.phase_started_at;
    if best_day > plan_row.consistency * profit then
        return 'active';
    end if;

    update public.prop_accounts
    set phase = 'funded',
        funded_at = moment,
        cash_balance = account_size,
        eod_balance = account_size,
        eod_high = account_size,
        loss_floor = account_size - plan_row.max_loss,
        cycle_start_balance = account_size,
        phase_started_at = moment,
        day_key = session_day,
        updated_at = moment
    where id = p_account_id;
    return 'advanced';
end;
$$;

-- Closing a position re-evaluates its account; the flag keeps the positions closed by an evaluation
-- from starting another one inside it.
create or replace function public.evaluate_prop_account(p_account_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
    outcome text;
begin
    if current_setting('tradio.prop_evaluating', true) = 'on' then
        return null;
    end if;
    perform set_config('tradio.prop_evaluating', 'on', true);
    outcome := public.prop_evaluate(p_account_id);
    perform set_config('tradio.prop_evaluating', 'off', true);
    return outcome;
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

    if position_row.account_id is not null then
        perform public.evaluate_prop_account(position_row.account_id);
    end if;

    return jsonb_build_object(
        'position_id', p_position_id, 'status', close_status, 'side', position_row.side,
        'price', final_price, 'realized_pnl', net_pnl, 'fees', position_row.fees_paid + close_fee,
        'cash_return', cash_return
    );
end;
$$;

-- Starting an evaluation is free: this is a simulation of the rules, not of the purchase.
create or replace function public.start_prop_account(p_plan_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    current_user_id uuid := auth.uid();
    plan_row public.prop_plans%rowtype;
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

    perform pg_advisory_xact_lock(hashtext(current_user_id::text));
    select count(*) into active_count
    from public.prop_accounts
    where user_id = current_user_id and status = 'active';
    if active_count >= 5 then
        raise exception 'Cinq comptes prop firm actifs au maximum' using errcode = '23514';
    end if;

    insert into public.prop_accounts (
        user_id, plan_id, account_size, cash_balance, phase, day_key,
        eod_balance, eod_high, loss_floor, cycle_start_balance
    )
    values (
        current_user_id, plan_row.id, plan_row.account_size, plan_row.account_size, 'evaluation',
        public.prop_session_day(public.prop_now()),
        plan_row.account_size, plan_row.account_size, plan_row.account_size - plan_row.max_loss, plan_row.account_size
    )
    returning id into new_account_id;

    return jsonb_build_object('account_id', new_account_id, 'plan_id', plan_row.id);
end;
$$;

-- Amount a funded account can pay out now (0 when a condition is missing), with the reason.
create or replace function public.prop_payout_state(p_account_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    account_row public.prop_accounts%rowtype;
    plan_row public.prop_plans%rowtype;
    good_days integer;
    amount numeric(18, 2) := 0;
    blocker text;
begin
    select * into account_row from public.prop_accounts where id = p_account_id;
    select * into plan_row from public.prop_plans where id = account_row.plan_id;

    select count(*) into good_days
    from public.prop_days as day_row
    where day_row.account_id = p_account_id
      and day_row.recorded_at >= account_row.phase_started_at
      and day_row.profit >= plan_row.qualifying_profit;

    if account_row.status <> 'active' or account_row.phase <> 'funded' then
        blocker := 'not_funded';
    elsif exists (select 1 from public.paper_positions where account_id = p_account_id and status = 'open')
       or exists (select 1 from public.paper_limit_orders where account_id = p_account_id and status = 'pending') then
        blocker := 'open_positions';
    elsif good_days < plan_row.qualifying_days then
        blocker := 'days';
    elsif account_row.cash_balance <= account_row.cycle_start_balance then
        blocker := 'cycle_profit';
    else
        amount := least(round((account_row.cash_balance - account_row.account_size) * plan_row.payout_rate, 2), plan_row.payout_max);
        if amount < plan_row.payout_min then
            amount := 0;
            blocker := 'minimum';
        elsif account_row.cash_balance - amount <= account_row.account_size + plan_row.lock_offset then
            amount := 0;
            blocker := 'minimum';
        end if;
    end if;

    return jsonb_build_object('amount', greatest(amount, 0), 'blocker', blocker, 'qualifying_days', good_days);
end;
$$;

drop function if exists public.request_prop_payout(uuid);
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
    state jsonb;
    amount numeric(18, 2);
    trader_part numeric(18, 2);
    is_last boolean;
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
    select * into plan_row from public.prop_plans where id = account_row.plan_id;

    state := public.prop_payout_state(p_account_id);
    amount := (state ->> 'amount')::numeric;
    if amount <= 0 then
        raise exception '%', case state ->> 'blocker'
            when 'not_funded' then 'Seul un compte financé actif permet un retrait'
            when 'open_positions' then 'Ferme tes positions et annule tes ordres avant un retrait'
            when 'days' then format('Il faut %s jours à au moins %s $ de gain depuis le dernier retrait', plan_row.qualifying_days, plan_row.qualifying_profit)
            when 'cycle_profit' then 'Le cycle doit être en gain pour demander un retrait'
            else format('Le retrait minimum est de %s $', plan_row.payout_min)
        end using errcode = '23514';
    end if;

    trader_part := round(amount * plan_row.trader_share, 2);
    is_last := account_row.payout_count + 1 >= plan_row.max_payouts;

    -- A payout moves the loss limit to its locked level and opens a new cycle.
    update public.prop_accounts
    set cash_balance = cash_balance - amount,
        eod_balance = cash_balance - amount,
        cycle_start_balance = cash_balance - amount,
        loss_floor = account_size + plan_row.lock_offset,
        total_payout = total_payout + trader_part,
        payout_count = payout_count + 1,
        phase_started_at = public.prop_now(),
        status = case when is_last then 'live' else status end,
        ended_at = case when is_last then public.prop_now() else ended_at end,
        updated_at = public.prop_now()
    where id = p_account_id;

    insert into public.prop_payouts (account_id, user_id, amount, trader_amount, created_at)
    values (p_account_id, current_user_id, amount, trader_part, public.prop_now());

    return jsonb_build_object(
        'account_id', p_account_id, 'amount', amount, 'trader_amount', trader_part,
        'payout_count', account_row.payout_count + 1, 'completed', is_last
    );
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
    plans jsonb;
    accounts jsonb;
    payouts jsonb;
begin
    if current_user_id is null then
        raise exception 'Authentication required' using errcode = '28000';
    end if;

    select coalesce(jsonb_agg(to_jsonb(plan_row) order by sort_order), '[]'::jsonb)
    into plans
    from (
        select id, account_size, profit_target, max_loss, lock_offset, consistency, qualifying_days,
               qualifying_profit, payout_min, payout_max, payout_rate, trader_share, max_payouts, sort_order
        from public.prop_plans
    ) as plan_row;

    select coalesce(jsonb_agg(to_jsonb(account_row) order by created_at desc), '[]'::jsonb)
    into accounts
    from (
        select owned.id, owned.plan_id, owned.account_size, owned.cash_balance, owned.phase, owned.status,
               owned.fail_reason, owned.total_payout, owned.payout_count, plan.max_payouts,
               owned.created_at, owned.ended_at, owned.funded_at, owned.loss_floor,
               round(owned.cash_balance + public.prop_open_value(owned.id), 2) as equity,
               case when owned.phase = 'evaluation' then owned.account_size + plan.profit_target else null end as target_equity,
               plan.consistency,
               (
                   select greatest(coalesce(max(day_row.profit), 0), owned.cash_balance - owned.eod_balance)
                   from public.prop_days as day_row
                   where day_row.account_id = owned.id and day_row.recorded_at >= owned.phase_started_at
               ) as best_day,
               plan.qualifying_days as qualifying_needed,
               plan.qualifying_profit,
               (
                   select count(*) from public.paper_positions as held
                   where held.account_id = owned.id and held.status = 'open'
               ) as open_positions,
               public.prop_payout_state(owned.id) as payout
        from public.prop_accounts as owned
        join public.prop_plans as plan on plan.id = owned.plan_id
        where owned.user_id = current_user_id
        order by owned.created_at desc
        limit 50
    ) as account_row;

    select coalesce(jsonb_agg(to_jsonb(payout_row) order by created_at desc), '[]'::jsonb)
    into payouts
    from (
        select paid.amount, paid.trader_amount, paid.created_at, owned.account_size
        from public.prop_payouts as paid
        join public.prop_accounts as owned on owned.id = paid.account_id
        where paid.user_id = current_user_id
        order by paid.created_at desc
        limit 20
    ) as payout_row;

    return jsonb_build_object(
        'market_closed', public.prop_market_closed(public.prop_now()),
        'plans', plans,
        'accounts', accounts,
        'payouts', payouts
    );
end;
$$;

revoke all on function public.prop_now() from public, anon, authenticated;
revoke all on function public.prop_market_closed(timestamptz) from public, anon, authenticated;
revoke all on function public.prop_session_day(timestamptz) from public, anon, authenticated;
revoke all on function public.paper_lock_cash(uuid, uuid) from public, anon, authenticated;
revoke all on function public.prop_evaluate(uuid) from public, anon, authenticated;
revoke all on function public.evaluate_prop_account(uuid) from public, anon, authenticated;
revoke all on function public.close_paper_position(uuid, uuid, numeric) from public, anon, authenticated;
revoke all on function public.prop_payout_state(uuid) from public, anon, authenticated;
revoke all on function public.start_prop_account(text) from public, anon;
revoke all on function public.request_prop_payout(uuid) from public, anon;
revoke all on function public.get_prop_overview() from public, anon;

grant execute on function public.prop_now() to service_role;
grant execute on function public.prop_market_closed(timestamptz) to service_role;
grant execute on function public.prop_session_day(timestamptz) to service_role;
grant execute on function public.paper_lock_cash(uuid, uuid) to service_role;
grant execute on function public.prop_evaluate(uuid) to service_role;
grant execute on function public.evaluate_prop_account(uuid) to service_role;
grant execute on function public.close_paper_position(uuid, uuid, numeric) to service_role;
grant execute on function public.prop_payout_state(uuid) to service_role;
grant execute on function public.start_prop_account(text) to authenticated;
grant execute on function public.request_prop_payout(uuid) to authenticated;
grant execute on function public.get_prop_overview() to authenticated;
