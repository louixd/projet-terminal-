-- Duels are removed from the site, so their tables go too. The daily challenge keeps its own table.
drop table if exists public.duel_moves;
drop table if exists public.duels;
