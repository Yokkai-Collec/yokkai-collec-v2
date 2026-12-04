begin;

insert into public.card_cosmetic_offers(id, kind, price, for_sale, event_only)
values ('christmas_star', 'back', 2500, true, true)
on conflict (id) do update set event_only = excluded.event_only;

commit;
