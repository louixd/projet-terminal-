-- Forced liquidations on the perpetual contracts of Binance and Bybit, as the exchanges publish them.
-- Neither exchange offers a history, so a scheduled job listens to their public feeds every minute,
-- whether or not anyone has the site open. Nothing here is estimated: one row per liquidation received.

create table if not exists public.liquidation_events (
    exchange text not null check (exchange in ('binance', 'bybit')),
    base text not null,
    time_ms bigint not null,
    -- The side that was liquidated: a forced sell closes a long, a forced buy closes a short.
    side text not null check (side in ('long', 'short')),
    price double precision not null check (price > 0),
    quantity double precision not null check (quantity > 0),
    created_at timestamptz not null default now(),
    -- Two listening windows overlap by a few seconds: the same liquidation is then stored once.
    primary key (exchange, base, time_ms, side, price, quantity)
);

create index if not exists liquidation_events_base_time on public.liquidation_events (base, time_ms);

alter table public.liquidation_events enable row level security;
revoke all on table public.liquidation_events from anon, authenticated;
grant select on table public.liquidation_events to anon, authenticated;
grant select, insert, update, delete on table public.liquidation_events to service_role;

-- Public market data: anyone may read it, only the server writes it.
drop policy if exists "Liquidations are public" on public.liquidation_events;
create policy "Liquidations are public" on public.liquidation_events for select to anon, authenticated using (true);

create or replace function public.schedule_liquidation_recording()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    existing_job_id bigint;
begin
    for existing_job_id in
        select jobid from cron.job where jobname = 'minutely-liquidation-recording'
    loop
        perform cron.unschedule(existing_job_id);
    end loop;

    perform cron.schedule(
        'minutely-liquidation-recording',
        '* * * * *',
        $job$
        -- Ninety days are kept.
        delete from public.liquidation_events where time_ms < (extract(epoch from now()) * 1000)::bigint - 90::bigint * 86400000;
        with fresh as (
            insert into public.paper_cron_tokens default values returning token
        )
        select net.http_post(
            url := 'https://bxayvygrogqaomlfhktq.supabase.co/functions/v1/record-liquidations',
            headers := jsonb_build_object(
                'Content-Type', 'application/json',
                'x-cron-token', (select token::text from fresh)
            ),
            body := '{}'::jsonb,
            timeout_milliseconds := 90000
        );
        $job$
    );
end;
$$;

revoke all on function public.schedule_liquidation_recording() from public, anon, authenticated;

select public.schedule_liquidation_recording();
