begin;

alter table public.christmas_event alter column tree_goal set default 250000;

update public.christmas_event
set tree_goal = 250000,
    tree_total = least(250000, greatest(tree_total, tree_donated_total))::integer
where singleton;

commit;
