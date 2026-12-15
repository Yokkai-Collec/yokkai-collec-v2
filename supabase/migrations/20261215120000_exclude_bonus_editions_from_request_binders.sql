begin;

-- Event editions are requestable in their dedicated binder, not as bonus cards in a series.
create or replace function public.get_market_request_binder_cards_page(
  p_binder text,p_stable boolean default false,p_query text default '',
  p_category text default '',p_rarity text default '',p_missing boolean default false,
  p_offset integer default 0,p_limit integer default 24
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  categories text[]:=public.card_filter_values(p_category);
  rarities text[]:=public.card_filter_values(upper(coalesce(p_rarity,'')));
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  perform public.assert_player_not_banned();
  if btrim(coalesce(p_binder,''))='' then raise exception 'INVALID_REQUEST'; end if;
  return (
    with links as materialized (
      select card_id,bool_or(counts_for_completion) as completion from (
        select card_id,counts_for_completion from public.catalogue_legacy_binder_links
          where not coalesce(p_stable,false) and franchise=p_binder
        union all
        select card_id,counts_for_completion from public.catalogue_binder_links
          where coalesce(p_stable,false) and binder_key=p_binder
      ) membership group by card_id
    ), terms as materialized (
      select term from regexp_split_to_table(lower(btrim(coalesce(p_query,''))),'[[:space:]]+') term where term<>''
    ), matching as materialized (
      select c.id,c.nom,c.categorie,c.franchise,c.rarete_base,c.image_url,links.completion,
        (select r.price from public.market_requests r where r.buyer_id=auth.uid() and r.card_id=c.id
          and r.rarity=c.rarete_base and not r.is_shiny and not r.is_evolved and r.status='open' and r.expires_at>now()) as requested_price
      from public.cards c join links on links.card_id=c.id
      where links.completion
        and (cardinality(categories)=0 or c.categorie=any(categories))
        and (cardinality(rarities)=0 or c.rarete_base::text=any(rarities))
        and public.market_request_has_seller(auth.uid(),c.id,c.rarete_base,false,false)
        and (not coalesce(p_missing,false) or not exists(select 1 from public.user_cards uc where uc.user_id=auth.uid() and uc.card_id=c.id))
        and not exists(select 1 from terms where not (
          c.nom ilike '%'||terms.term||'%'
          or coalesce(c.franchise ilike '%'||terms.term||'%',false)
          or exists(select 1 from public.card_franchises f where f.card_id=c.id and f.franchise ilike '%'||terms.term||'%')
        ))
    ), page as (
      select * from matching order by completion desc,rarete_base desc,nom,id
      offset greatest(coalesce(p_offset,0),0) limit least(greatest(coalesce(p_limit,24),1),1000)
    )
    select jsonb_build_object('items',coalesce((select jsonb_agg(jsonb_build_object(
      'id',id,'name',nom,'category',categorie,'anime',franchise,'rarity',rarete_base,'image',image_url,'requestedPrice',requested_price,'ownedCount',(select count(*) from public.user_cards uc where uc.user_id=auth.uid() and uc.card_id=page.id)
    ) order by completion desc,rarete_base desc,nom,id) from page),'[]'::jsonb),'total',(select count(*) from matching)) || case when exists(select 1 from matching where requested_price is not null) then jsonb_build_object('available',(select count(*) from matching where requested_price is null)) else '{}'::jsonb end
  );
end $$;

create or replace function public.get_requestable_binder_cards_page(
  p_binder text, p_stable boolean, p_query text, p_category text, p_rarity text,
  p_offset integer, p_limit integer, p_sort text
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  categories text[]:=public.card_filter_values(p_category);
  rarities text[]:=public.card_filter_values(upper(coalesce(p_rarity,'')));
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  perform public.assert_player_not_banned();
  if btrim(coalesce(p_binder,''))='' then raise exception 'INVALID_REQUEST'; end if;
  return (
    with links as materialized (
      select membership.card_id, bool_or(counts_for_completion) as completion,
        exists(select 1 from public.user_cards uc
          where uc.user_id=auth.uid() and uc.card_id=membership.card_id) as owned
      from (
        select card_id,counts_for_completion from public.catalogue_legacy_binder_links
          where not coalesce(p_stable,false) and franchise=p_binder
        union all
        select card_id,counts_for_completion from public.catalogue_binder_links
          where coalesce(p_stable,false) and binder_key=p_binder
      ) membership group by card_id
    ), terms as materialized (
      select term from regexp_split_to_table(lower(btrim(coalesce(p_query,''))),'[[:space:]]+') term where term<>''
    ), matching as materialized (
      select c.id,c.nom,c.categorie,c.franchise,c.rarete_base,c.image_url,links.completion
      from public.cards c join links on links.card_id=c.id
      where links.completion and not links.owned
        and not exists(select 1 from public.market_requests r
          where r.buyer_id=auth.uid() and r.card_id=c.id and r.rarity=c.rarete_base
            and not r.is_shiny and not r.is_evolved and r.status='open' and r.expires_at>now())
        and (cardinality(categories)=0 or c.categorie=any(categories))
        and (cardinality(rarities)=0 or c.rarete_base::text=any(rarities))
        and public.market_request_has_seller(auth.uid(),c.id,c.rarete_base,false,false)
        and not exists(select 1 from terms where not (
          c.nom ilike '%'||terms.term||'%'
          or coalesce(c.franchise ilike '%'||terms.term||'%',false)
          or exists(select 1 from public.card_franchises f where f.card_id=c.id and f.franchise ilike '%'||terms.term||'%')
        ))
    ), page as (
      select *, row_number() over (order by completion desc,
        case when p_sort='name' then nom end, rarete_base desc, nom, id) as position
      from matching order by position
      offset greatest(coalesce(p_offset,0),0) limit least(greatest(coalesce(p_limit,24),1),60)
    )
    select jsonb_build_object('items',coalesce((select jsonb_agg(jsonb_build_object(
      'id',id,'name',nom,'category',categorie,'anime',franchise,'rarity',rarete_base,'image',image_url,'owned',false,
      'countsForCompletion',completion
    ) order by position) from page),'[]'::jsonb),
    'total',(select count(*) from matching),
    'binderTotal',(select count(*) from links where completion),
    'binderOwned',(select count(*) from links where completion and owned))
  );
end $$;

commit;
