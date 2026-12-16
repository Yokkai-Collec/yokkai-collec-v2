begin;
set local lock_timeout='3s';

-- Locked copies still circulate. SSR fusions also have the legacy shiny flag
-- and are Infinity cards, so restrict the index and query to LR.
create index user_cards_shiny_lr_catalogue on public.user_cards(card_id)
  include (user_id,is_evolved) where rarity='LR' and is_shiny;

-- Report current stock, never the mint history or owner identifiers.
create function public.get_shiny_catalogue_page(
  p_query text default '', p_category text default '', p_rarity text default '',
  p_offset integer default 0, p_limit integer default 24
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  categories text[] := public.card_filter_values(p_category);
  rarities text[] := public.card_filter_values(upper(coalesce(p_rarity,'')));
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  perform public.assert_player_not_banned();
  return (
    with terms as materialized (
      select term from regexp_split_to_table(lower(coalesce(p_query,'')), '[[:space:]]+') term
      where term <> ''
    ), circulating as (
      select u.card_id,count(*) copies,bool_and(u.is_evolved) evolved
      from public.user_cards u join public.user_profiles p on p.user_id=u.user_id
      where u.rarity='LR' and u.is_shiny
        and not exists (select 1 from public.account_deletion_log d where d.user_id=u.user_id)
      group by u.card_id
    ), matching as materialized (
      select c.id,c.nom,c.categorie,c.franchise,c.rarete_base,c.image_url,s.copies,s.evolved
      from circulating s join public.cards c on c.id=s.card_id
      where c.rarete_base='LR'
        and (cardinality(categories)=0 or c.categorie=any(categories))
        and (cardinality(rarities)=0 or 'LR'=any(rarities))
        and not exists (
          select 1 from terms t where not (
            c.nom ilike '%' || t.term || '%'
            or coalesce(c.franchise,'') ilike '%' || t.term || '%'
            or exists (
              select 1 from public.card_franchises l
              where l.card_id=c.id and l.franchise ilike '%' || t.term || '%'
            )
          )
        )
    ), page as (
      select * from matching order by nom,id
      offset greatest(0,coalesce(p_offset,0)) limit least(60,greatest(1,coalesce(p_limit,24)))
    )
    select jsonb_build_object(
      'total',(select count(*) from matching),
      'items',coalesce(jsonb_agg(jsonb_build_object(
        'id',id,'name',nom,'category',categorie,'anime',franchise,
        'rarity',rarete_base,'image',image_url,'shiny',true,'isEvolved',evolved,'shinyCopies',copies
      ) order by nom,id),'[]'::jsonb)
    ) from page
  );
end;
$$;
revoke all on function public.get_shiny_catalogue_page(text,text,text,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.get_shiny_catalogue_page(text,text,text,integer,integer) to authenticated;
notify pgrst,'reload schema';
commit;
