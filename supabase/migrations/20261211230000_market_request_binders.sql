begin;

-- Reuse exact legacy / canonical binder membership, including event editions.
create function public.get_market_request_binder_cards_page(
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
      select c.id,c.nom,c.categorie,c.franchise,c.rarete_base,c.image_url,links.completion
      from public.cards c join links on links.card_id=c.id
      where (cardinality(categories)=0 or c.categorie=any(categories))
        and (cardinality(rarities)=0 or c.rarete_base::text=any(rarities))
        and (not coalesce(p_missing,false) or not exists(select 1 from public.user_cards uc where uc.user_id=auth.uid() and uc.card_id=c.id))
        and not exists(select 1 from terms where not (
          c.nom ilike '%'||terms.term||'%'
          or coalesce(c.franchise ilike '%'||terms.term||'%',false)
          or exists(select 1 from public.card_franchises f where f.card_id=c.id and f.franchise ilike '%'||terms.term||'%')
        ))
    ), page as (
      select * from matching order by completion desc,rarete_base desc,nom,id
      offset greatest(coalesce(p_offset,0),0) limit least(greatest(coalesce(p_limit,24),1),60)
    )
    select jsonb_build_object('items',coalesce((select jsonb_agg(jsonb_build_object(
      'id',id,'name',nom,'category',categorie,'anime',franchise,'rarity',rarete_base,'image',image_url
    ) order by completion desc,rarete_base desc,nom,id) from page),'[]'::jsonb),'total',(select count(*) from matching))
  );
end $$;

revoke all on function public.get_market_request_binder_cards_page(text,boolean,text,text,text,boolean,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.get_market_request_binder_cards_page(text,boolean,text,text,text,boolean,integer,integer) to authenticated;
notify pgrst,'reload schema';
commit;
