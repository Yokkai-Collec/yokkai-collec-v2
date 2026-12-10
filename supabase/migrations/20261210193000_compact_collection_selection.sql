begin;
set local lock_timeout='3s';

-- One filtered scan for Select All instead of sorting the entire collection
-- again for each screen-sized page. Share catalogue fields between copies.
create function public.get_collection_selection(p_filters jsonb default '{}'::jsonb, p_binder_key text default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare player uuid:=auth.uid(); f jsonb:=coalesce(p_filters,'{}'::jsonb);
  ordering text:=coalesce(f->>'sort','rarity'); chosen text;
begin
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  if ordering not in ('rarity','recent','oldest','name') or char_length(coalesce(f->>'query',''))>200
    or jsonb_typeof(f)<>'object' then raise exception 'COLLECTION_PAGE_INVALID'; end if;
  if p_binder_key is not null then
    chosen:=public.canonical_binder_key(p_binder_key);
    if chosen is null or chosen !~ '^(series:[0-9a-f-]{36}|source:[0-9a-f]{64})$' then raise exception 'BINDER_KEY_REQUIRED'; end if;
  end if;
  if nullif(f->'cosmetic'->>'id','') is not null and not exists(
    select 1 from public.card_cosmetic_offers where id=f->'cosmetic'->>'id' and kind in ('animation','filter')
  ) then raise exception 'COLLECTION_PAGE_INVALID'; end if;
  return (
    with duplicate_keys as materialized (
      select u.card_id::text||':'||c.rarete_base::text||':'||
        case when u.is_evolved then 'evolved' when u.is_shiny and c.rarete_base<>'LR' then 'shiny' else 'normal' end as key
      from public.user_cards u join public.cards c on c.id=u.card_id
      where u.user_id=player and coalesce((f->>'duplicatesOnly')::boolean,false)
      group by 1 having count(*)>1
    ), ranked as materialized (
      select r.* from public.collection_ranked_copies(player,coalesce(f->>'query',''),
        array(select jsonb_array_elements_text(f->'category')),array(select jsonb_array_elements_text(f->'rarity')),
        coalesce((f->>'shinyOnly')::boolean,false),nullif(f->>'folder',''),
        coalesce((f->>'auctionOnly')::boolean,false),coalesce((f->>'lockedOnly')::boolean,false),ordering) r
      where (not coalesce((f->>'duplicatesOnly')::boolean,false) or r.group_key in(select key from duplicate_keys))
        and (chosen is null or exists(select 1 from public.catalogue_binder_links l
          where l.card_id=(r.copy->>'id')::uuid and l.binder_key=chosen))
        and case when nullif(f->'cosmetic'->>'id','') is null then true
          when coalesce((f->'cosmetic'->>'equippedOnly')::boolean,false) then exists(
            select 1 from public.card_cosmetic_equipment e where e.user_id=player
              and e.card_id=(r.copy->>'instanceId')::uuid and e.cosmetic_id=f->'cosmetic'->>'id')
          else public.can_equip_card_cosmetic(f->'cosmetic'->>'id',(r.copy->>'rarity')::public.card_rarity,(r.copy->>'isEvolved')::boolean) end
    ), grouped as (
      select group_key,min(global_rank) position,
        (array_agg(copy order by newest_rank))[1] - array['instanceId','obtainedAt','folderId','customImageUrl','isFirstOwner','shiny','isEvolved','locked','frozen','christmasEffectDisabled','image'] as card,
        jsonb_agg(jsonb_build_array(copy->'instanceId',copy->'obtainedAt',copy->'folderId',copy->'customImageUrl',
          copy->'isFirstOwner',copy->'shiny',copy->'isEvolved',copy->'locked',copy->'frozen',copy->'christmasEffectDisabled') order by newest_rank) copies
      from ranked group by group_key
    )
    select jsonb_build_object('groups',coalesce(jsonb_agg(jsonb_build_object('card',card,'copies',copies) order by position),'[]'::jsonb)) from grouped
  );
end; $$;
revoke all on function public.get_collection_selection(jsonb,text) from public,anon,authenticated,service_role;
grant execute on function public.get_collection_selection(jsonb,text) to authenticated;
notify pgrst,'reload schema';
commit;
