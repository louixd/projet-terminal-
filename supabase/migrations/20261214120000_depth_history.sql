-- History of the order book for the liquidity map. The exchange publishes no past order book, so a
-- scheduled job records it every 30 seconds for a few cryptos, whether or not anyone has the site open.
-- One row per crypto and minute; each row holds the samples of that minute, already grouped by price level.

create table if not exists public.depth_minutes (
    base text not null,
    minute bigint not null,
    columns jsonb not null,
    primary key (base, minute)
);

alter table public.depth_minutes enable row level security;
revoke all on table public.depth_minutes from anon, authenticated;
grant select on table public.depth_minutes to anon, authenticated;
grant select, insert, update, delete on table public.depth_minutes to service_role;

-- Public market data: anyone may read it, only the server writes it.
drop policy if exists "Depth history is public" on public.depth_minutes;
create policy "Depth history is public" on public.depth_minutes for select to anon, authenticated using (true);

create or replace function public.schedule_depth_recording()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    existing_job_id bigint;
begin
    for existing_job_id in
        select jobid from cron.job where jobname = 'minutely-depth-recording'
    loop
        perform cron.unschedule(existing_job_id);
    end loop;

    perform cron.schedule(
        'minutely-depth-recording',
        '* * * * *',
        $job$
        -- Two days are kept: 60 * 48 minutes.
        delete from public.depth_minutes where minute < floor(extract(epoch from now()) / 60) - 2880;
        with fresh as (
            insert into public.paper_cron_tokens default values returning token
        )
        select net.http_post(
            url := 'https://bxayvygrogqaomlfhktq.supabase.co/functions/v1/record-depth',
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

revoke all on function public.schedule_depth_recording() from public, anon, authenticated;

select public.schedule_depth_recording();
