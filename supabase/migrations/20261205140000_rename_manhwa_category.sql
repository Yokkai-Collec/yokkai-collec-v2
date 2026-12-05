begin;
set local lock_timeout = '3s';

lock table public.cards, public.card_categories in share row exclusive mode;

create or replace function public.normalize_card_category()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.categorie := case regexp_replace(upper(btrim(new.categorie)), '[[:space:]]*/[[:space:]]*', '/', 'g')
    when 'ANIME/MANGA' then 'ANIME/MANGA'
    when 'MANGA/ANIME' then 'ANIME/MANGA'
    when 'MANGA' then 'ANIME/MANGA'
    when 'MANWHA' then 'MANHWA'
    when 'SERIES' then 'SERIE'
    when 'SÉRIE' then 'SERIE'
    when 'SÉRIES' then 'SERIE'
    when 'ARTISTE' then 'ARTIST'
    when 'VIDEO GAME' then 'VIDEO GAMES'
    else upper(btrim(new.categorie))
  end;
  return new;
end;
$$;

-- Keep the existing achievement IDs and their completion and claim records.
-- The catalogue lazily registers missing tiers using the category in the ID.
do $$
declare
  definition text := pg_get_functiondef('public.evaluate_achievement_catalogue(boolean)'::regprocedure);
  old_expression text := 'md5(c.categorie)';
  new_expression text := 'md5(case when c.categorie = ''MANHWA'' then ''MANWHA'' else c.categorie end)';
begin
  if strpos(definition, old_expression) > 0 then
    execute replace(definition, old_expression, new_expression);
  elsif strpos(definition, new_expression) = 0 then
    raise exception 'Unexpected achievement category ID expression';
  end if;
end;
$$;

update public.achievement_catalogue
set condition_categorie = 'MANHWA'
where condition_categorie = 'MANWHA';

update public.user_legacy_specialist_categories
set category = 'MANHWA'
where category = 'MANWHA';

-- A source binder's key is derived from its category and license. Use the
-- historical spelling only when computing the key so existing links work.
do $$
declare
  routine regprocedure;
  definition text;
  old_expression text := 'c.categorie || chr(31)';
  new_expression text := '(case when c.categorie = ''MANHWA'' then ''MANWHA'' else c.categorie end) || chr(31)';
begin
  definition := pg_get_viewdef('public.catalogue_binder_links_unmerged'::regclass);
  if strpos(definition, old_expression) > 0 then
    execute 'create or replace view public.catalogue_binder_links_unmerged as '
      || replace(definition, old_expression, new_expression);
  elsif strpos(definition, '''MANHWA''') = 0 then
    raise exception 'Unexpected catalogue binder key expression';
  end if;

  foreach routine in array array[
    'public.get_binder_cards_page(uuid,text,text,text,text,boolean,integer,integer,text)'::regprocedure,
    'public.get_license_leaderboard(text,integer,integer,text,boolean)'::regprocedure
  ] loop
    definition := pg_get_functiondef(routine);
    if strpos(definition, old_expression) > 0 then
      execute replace(definition, old_expression, new_expression);
    elsif strpos(definition, new_expression) = 0 then
      raise exception 'Unexpected binder key expression in %', routine;
    end if;
  end loop;
end;
$$;

with legacy_counters as (
  delete from public.user_progress_counters
  where metric in ('owned_category:MANWHA', 'peak_category:MANWHA')
  returning user_id, metric, value
)
insert into public.user_progress_counters (user_id, metric, value)
select user_id, replace(metric, ':MANWHA', ':MANHWA'), value from legacy_counters
on conflict (user_id, metric) do update
set value = case
  when excluded.metric = 'owned_category:MANHWA'
    then public.user_progress_counters.value + excluded.value
  else greatest(public.user_progress_counters.value, excluded.value)
end;

with legacy_links as (
  delete from public.card_categories
  where categorie = 'MANWHA'
  returning card_id
)
insert into public.card_categories (card_id, categorie)
select card_id, 'MANHWA' from legacy_links
on conflict (card_id, categorie) do nothing;

update public.cards
set categorie = 'MANHWA'
where categorie = 'MANWHA';

commit;
