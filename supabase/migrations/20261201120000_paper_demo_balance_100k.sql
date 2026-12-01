alter table public.paper_wallets alter column initial_balance set default 100000;
alter table public.paper_wallets alter column cash_balance set default 100000;

update public.paper_equity_snapshots snapshot
set equity = snapshot.equity + 90000
from public.paper_wallets wallet
where wallet.user_id = snapshot.user_id
  and wallet.initial_balance = 10000;

update public.paper_wallets
set initial_balance = 100000,
    cash_balance = cash_balance + 90000,
    updated_at = now()
where initial_balance = 10000;
