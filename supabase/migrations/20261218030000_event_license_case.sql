begin;
set local lock_timeout = '3s';

-- Source binder keys include the exact spelling. Match only ordinary cards
-- in the same category, including secondary licenses. Never fold all keys.
create function public.event_license_spelling(p_category text, p_license text)
returns text language plpgsql strict set search_path = '' as $$
declare
  first_name text;
  last_name text;
  exact_match boolean;
begin
  select min(f.franchise), max(f.franchise), bool_or(f.franchise = p_license)
    into first_name, last_name, exact_match
  from public.card_franchises f
  join public.cards c on c.id = f.card_id
  where c.categorie = p_category and not c.event_only
    and lower(btrim(f.franchise)) = lower(btrim(p_license));

  if exact_match or first_name is null then
    return p_license;
  end if;
  if first_name <> last_name then
    raise exception 'AMBIGUOUS_EVENT_LICENSE: % / %', p_category, p_license;
  end if;
  return first_name;
end;
$$;
revoke all on function public.event_license_spelling(text,text) from public, anon, authenticated, service_role;

-- Resolve the primary label before the default link and announcement are made.
create or replace function public.normalize_card_franchise_before_write()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.franchise := nullif(btrim(new.franchise),'');
  if current_setting('yokkai.anilist_source_import',true)='on' and new.source='anilist' and new.categorie='ANIME/MANGA' then return new; end if;
  new.franchise := case when upper(btrim(new.categorie))='ANIME/MANGA' then public.normalize_anime_franchise(new.franchise)
    else public.normalize_card_franchise(new.franchise) end;
  if new.event_only then
    new.franchise := public.event_license_spelling(new.categorie, new.franchise);
  end if;
  return new;
end $$;

-- Bulk imports can supply the links themselves instead of using the default.
create or replace function public.normalize_card_franchise_link_before_write()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  card_category text;
  is_event boolean;
begin
  select c.categorie, c.event_only into card_category, is_event
  from public.cards c where c.id = new.card_id;

  new.franchise := case
    when upper(btrim(card_category)) = 'ANIME/MANGA'
      then public.normalize_anime_franchise(new.franchise)
    else public.normalize_card_franchise(new.franchise)
  end;
  if is_event then
    new.franchise := public.event_license_spelling(card_category, new.franchise);
  end if;
  return new;
end $$;

-- Idempotent on production, where these two links were repaired separately.
update public.cards c set franchise = upper(c.franchise)
where c.source = 'manual' and c.event_only and (c.source_id,c.categorie,c.franchise) in (
  ('christmas-jon-snow','SERIE','Game of Thrones'),
  ('christmas-shawn-frost','VIDEO GAMES','Inazuma Eleven')
) and exists (
  select from public.cards base join public.card_franchises f on f.card_id = base.id
  where not base.event_only and base.categorie = c.categorie and f.franchise = upper(c.franchise)
);
update public.card_franchises f set franchise = c.franchise
from public.cards c where f.card_id = c.id and f.position = 0 and c.source = 'manual' and c.event_only
  and (c.source_id,c.categorie,c.franchise,f.franchise) in (
    ('christmas-jon-snow','SERIE','GAME OF THRONES','Game of Thrones'),
    ('christmas-shawn-frost','VIDEO GAMES','INAZUMA ELEVEN','Inazuma Eleven')
  );
commit;
