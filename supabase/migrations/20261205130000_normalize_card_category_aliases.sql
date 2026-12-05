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

-- Reinsert legacy links through the normalizing trigger. A card may already
-- have the canonical link, so use the composite key to deduplicate it.
with legacy_links as (
  delete from public.card_categories
  where categorie not in ('ANIME/MANGA', 'SERIE')
    and regexp_replace(upper(btrim(categorie)), '[[:space:]]*/[[:space:]]*', '/', 'g')
      in ('ANIME/MANGA', 'MANGA/ANIME', 'MANGA', 'SERIE', 'SERIES', 'SÉRIE', 'SÉRIES')
  returning card_id, categorie
)
insert into public.card_categories (card_id, categorie)
select card_id, categorie from legacy_links
on conflict (card_id, categorie) do nothing;

-- Updating the column runs the same trigger for cards already in the catalogue.
update public.cards
set categorie = categorie
where categorie not in ('ANIME/MANGA', 'SERIE')
  and regexp_replace(upper(btrim(categorie)), '[[:space:]]*/[[:space:]]*', '/', 'g')
    in ('ANIME/MANGA', 'MANGA/ANIME', 'MANGA', 'SERIE', 'SERIES', 'SÉRIE', 'SÉRIES');

commit;
