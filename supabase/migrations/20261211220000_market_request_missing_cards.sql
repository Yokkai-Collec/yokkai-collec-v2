begin;

-- Same name / attached-license AND search and filters as get_catalogue_cards_page.
-- Ownership is excluded before counting or paging, using the collection's RLS.
create function public.get_missing_market_request_cards_page(
  p_query text default '',p_category text default '',p_rarity text default '',
  p_offset integer default 0,p_limit integer default 24
) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  categories text[]:=public.card_filter_values(p_category);
  rarities text[]:=public.card_filter_values(upper(coalesce(p_rarity,'')));
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  perform public.assert_player_not_banned();
  return (
    with terms as materialized (
      select term from regexp_split_to_table(lower(btrim(coalesce(p_query,''))),'[[:space:]]+') term where term<>''
    ), matching as materialized (
      select c.id,c.nom,c.categorie,c.franchise,c.rarete_base,c.image_url from public.cards c
      where (cardinality(categories)=0 or c.categorie=any(categories))
        and (cardinality(rarities)=0 or c.rarete_base::text=any(rarities))
        and not exists(select 1 from public.user_cards uc where uc.user_id=auth.uid() and uc.card_id=c.id)
        and not exists(select 1 from terms where not (
          c.nom ilike '%'||terms.term||'%'
          or coalesce(c.franchise ilike '%'||terms.term||'%',false)
          or exists(select 1 from public.card_franchises links where links.card_id=c.id and links.franchise ilike '%'||terms.term||'%')
        ))
    ), page as (
      select * from matching order by rarete_base desc,nom,id
      offset greatest(coalesce(p_offset,0),0) limit least(greatest(coalesce(p_limit,24),1),60)
    )
    select jsonb_build_object('items',coalesce((select jsonb_agg(jsonb_build_object(
      'id',id,'name',nom,'category',categorie,'anime',franchise,'rarity',rarete_base,'image',image_url
    ) order by rarete_base desc,nom,id) from page),'[]'::jsonb),'total',(select count(*) from matching))
  );
end $$;

revoke all on function public.get_missing_market_request_cards_page(text,text,text,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.get_missing_market_request_cards_page(text,text,text,integer,integer) to authenticated;
notify pgrst,'reload schema';
commit;
