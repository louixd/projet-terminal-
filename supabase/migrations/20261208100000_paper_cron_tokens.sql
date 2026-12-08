-- Runs the paper market cycle every minute for every account, whether or not anyone has the site open.
-- The scheduled job proves its identity with a single-use token it writes just before calling the
-- edge function, so no shared secret has to be configured by hand.

create table if not exists public.paper_cron_tokens (
    token uuid primary key default gen_random_uuid(),
    created_at timestamptz not null default now()
);

alter table public.paper_cron_tokens enable row level security;
revoke all on table public.paper_cron_tokens from anon, authenticated;
grant select, delete on table public.paper_cron_tokens to service_role;

create or replace function public.schedule_paper_market_refresh()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    existing_job_id bigint;
begin
    for existing_job_id in
        select jobid
        from cron.job
        where jobname in ('hourly-paper-market-refresh', 'minutely-paper-market-refresh')
    loop
        perform cron.unschedule(existing_job_id);
    end loop;

    perform cron.schedule(
        'minutely-paper-market-refresh',
        '* * * * *',
        $job$
        delete from public.paper_cron_tokens where created_at < now() - interval '10 minutes';
        with fresh as (
            insert into public.paper_cron_tokens default values returning token
        )
        select net.http_post(
            url := 'https://bxayvygrogqaomlfhktq.supabase.co/functions/v1/refresh-paper-market',
            headers := jsonb_build_object(
                'Content-Type', 'application/json',
                'x-cron-token', (select token::text from fresh)
            ),
            body := '{}'::jsonb,
            timeout_milliseconds := 50000
        );
        $job$
    );
end;
$$;

revoke all on function public.schedule_paper_market_refresh() from public, anon, authenticated;

select public.schedule_paper_market_refresh();

-- On an open position the stop may be moved past the entry to lock in a gain (and the target moved
-- likewise): the levels only have to stay on the right side of each other. A level the market has
-- already crossed still closes the position at once.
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

    direction := public.paper_direction(position_row.side);
    if (p_take_profit is not null and (p_take_profit <= 0 or p_take_profit > 1000000))
       or (p_stop_loss is not null and (p_stop_loss <= 0 or p_stop_loss > 1000000))
       or (p_take_profit is not null and p_stop_loss is not null
           and direction * (p_take_profit - p_stop_loss) <= 0) then
        raise exception 'Niveaux de sortie invalides : en long, le TP doit rester au-dessus du SL ; en short, en dessous'
            using errcode = '22023';
    end if;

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

revoke all on function public.set_paper_position_brackets(uuid, uuid, numeric, numeric, numeric) from public, anon, authenticated;
grant execute on function public.set_paper_position_brackets(uuid, uuid, numeric, numeric, numeric) to service_role;
