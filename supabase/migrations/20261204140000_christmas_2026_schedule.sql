begin;

-- Each date begins at the event's 20:00 Paris reset, including the closing date.
insert into public.christmas_event(starts_on, ends_on)
values (date '2026-12-10', date '2026-12-25')
on conflict (singleton) do nothing;

commit;
