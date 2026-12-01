do $$
declare
    constraint_row record;
    function_row record;
begin
    for constraint_row in
        select con.conrelid::regclass as table_name, con.conname
        from pg_constraint con
        where con.conrelid in ('public.paper_positions'::regclass, 'public.paper_limit_orders'::regclass)
          and con.contype = 'c'
          and pg_get_constraintdef(con.oid) like '%symbol ~%'
    loop
        execute format('alter table %s drop constraint %I', constraint_row.table_name, constraint_row.conname);
    end loop;

    for function_row in
        select p.oid
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'
          and p.prokind = 'f'
          and pg_get_functiondef(p.oid) like '%^[A-Z][A-Z0-9.-]{0,14}$%'
    loop
        execute replace(pg_get_functiondef(function_row.oid), '^[A-Z][A-Z0-9.-]{0,14}$', '^[A-Z0-9][A-Z0-9./-]{0,19}$');
    end loop;
end;
$$;

alter table public.paper_positions
    add constraint paper_positions_symbol_check check (symbol ~ '^[A-Z0-9][A-Z0-9./-]{0,19}$');
alter table public.paper_limit_orders
    add constraint paper_limit_orders_symbol_check check (symbol ~ '^[A-Z0-9][A-Z0-9./-]{0,19}$');
