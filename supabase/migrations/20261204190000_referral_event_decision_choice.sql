begin;
set local lock_timeout = '5s';

-- Referral choices can coexist with the daily Decision Pack.
alter table public.decision_packs drop constraint decision_packs_status_check;
alter table public.decision_packs add constraint decision_packs_status_check
  check (status in ('pending', 'claimed') or (status = 'referral_pending' and is_compensation));

do $migration$
declare
  definition text := pg_get_functiondef('public.settle_referral_events()'::regprocedure);
  previous text := $old$    -- A fully claimed bonus Decision Pack: all five cards are kept. The existing
    -- bonus marker excludes it from the daily quota and pending-choice flow.
    insert into public.decision_packs(user_id,status,claimed_at,is_compensation)
     values(reward.user_id,'claimed',clock_timestamp(),true) returning id into pack;
    drawn:='[]'::jsonb;$old$;
  collection_insert text := $old$     insert into public.user_cards(user_id,card_id,date_obtention,rarity,is_shiny,is_evolved,is_first_owner)
      values(reward.user_id,picked.id,clock_timestamp(),'LR',shiny,false,true) returning id into copy;
     drawn:=drawn||jsonb_build_array(jsonb_build_object('id',picked.id,'name',picked.nom,
      'category',picked.categorie,'anime',picked.franchise,'rarity','LR','image',picked.image_url,
      'instanceId',copy,'shiny',shiny,'isEvolved',false));
$old$;
begin
  if strpos(definition, previous) = 0 or strpos(definition, collection_insert) = 0
    or strpos(definition, 'decision_pack_id=pack,cards=drawn') = 0 then
    raise exception 'REFERRAL_EVENT_DECISION_PATCH_MISMATCH';
  end if;
  definition := replace(definition, previous, $new$    insert into public.decision_packs(user_id,status,is_compensation)
     values(reward.user_id,'referral_pending',true) returning id into pack;$new$);
  definition := replace(definition, collection_insert, '');
  definition := replace(definition, ' copy uuid; drawn jsonb;', '');
  execute replace(definition, 'decision_pack_id=pack,cards=drawn', 'decision_pack_id=pack');
end;
$migration$;

create or replace function public.keep_decision_pack_card(p_choice_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  player_id uuid := auth.uid();
  choice record;
  copy_id uuid;
  kept_at timestamptz := clock_timestamp();
  reward integer := 0;
  result jsonb;
begin
  perform public.assert_player_not_banned();
  if player_id is null then raise exception 'AUTH_REQUIRED' using errcode = 'P0001'; end if;
  perform 1 from public.user_profiles where user_id = player_id for update;
  select choices.*, packs.status as pack_status, cards.nom, cards.categorie, cards.franchise, cards.image_url
    into choice
    from public.decision_pack_choices choices
    join public.decision_packs packs on packs.id = choices.pack_id
    join public.cards cards on cards.id = choices.card_id
    where choices.id = p_choice_id and packs.user_id = player_id
      and packs.status in ('pending', 'referral_pending')
    for update of packs, choices;
  if not found or choice.is_discarded then raise exception 'DECISION_CHOICE_UNAVAILABLE' using errcode = 'P0001'; end if;
  if choice.pack_status = 'pending' then
    select coalesce(sum(public.card_destruction_value(other_choices.rarity)), 0)::integer into reward
      from public.decision_pack_choices other_choices
      where other_choices.pack_id = choice.pack_id and other_choices.id <> choice.id and not other_choices.is_discarded;
  end if;
  insert into public.user_cards(user_id, card_id, date_obtention, rarity, is_shiny, is_evolved, is_first_owner)
    values(player_id, choice.card_id, kept_at, choice.rarity, choice.is_shiny, false, choice.rarity = 'LR')
    returning id into copy_id;
  update public.decision_pack_choices set is_discarded = true
    where pack_id = choice.pack_id and id <> choice.id and not is_discarded;
  update public.decision_packs set status = 'claimed', claimed_at = kept_at, kept_choice_id = choice.id
    where id = choice.pack_id;
  if reward <> 0 then
    perform public.credit_karas(player_id, reward);
  end if;
  result := jsonb_build_object('id',choice.card_id,'name',choice.nom,'category',choice.categorie,'liveFranchise',true,'anime',choice.franchise,
    'rarity',choice.rarity,'image',choice.image_url,'catalogueImage',choice.image_url,'customImageUrl',null,
    'instanceId',copy_id,'obtainedAt',kept_at,'shiny',choice.is_shiny,'isEvolved',false,
    'isFirstOwner',choice.rarity='LR','folderId',null,'karasReward',reward);
  if choice.pack_status = 'referral_pending' then
    update public.referral_event_rewards set cards = jsonb_build_array(result)
      where decision_pack_id = choice.pack_id and user_id = player_id;
  end if;
  return result;
end;
$$;

do $migration$
declare
  definition text := pg_get_functiondef('public.get_referral_event()'::regprocedure);
  previous text := $old$ 'rewardCards',coalesce((select r.cards from public.referral_event_rewards r where r.user_id=player and r.event_id=event_row.id and r.lr_cards>0),'[]'::jsonb),$old$;
begin
  if strpos(definition, previous) = 0 or strpos(definition, 'valid_count integer;') = 0
    or strpos(definition, ' return jsonb_build_object(') = 0 then
    raise exception 'REFERRAL_EVENT_REWARD_PATCH_MISMATCH';
  end if;
  definition := replace(definition, 'valid_count integer;', 'valid_count integer; reward_pack record;');
  definition := replace(definition, ' return jsonb_build_object(', $new$
 -- Unclaimed rewards remain available when the next monthly edition starts.
 select p.id, p.status, p.kept_choice_id, r.cards into reward_pack
 from public.referral_event_rewards r
 left join public.decision_packs p on p.id = r.decision_pack_id and p.user_id = r.user_id
 where r.user_id = player and r.lr_cards > 0
   and (p.status = 'referral_pending' or r.event_id = event_row.id)
 order by (p.status = 'referral_pending') desc nulls last, r.awarded_at, r.id
 limit 1;
 return jsonb_build_object($new$);
  execute replace(definition, previous, $new$ 'rewardCards',coalesce(reward_pack.cards,'[]'::jsonb),
 'rewardChoices',case when reward_pack.status = 'referral_pending' then public.decision_pack_cards(reward_pack.id) else '[]'::jsonb end,
 'rewardChoiceClaimed',reward_pack.kept_choice_id is not null,$new$);
end;
$migration$;

notify pgrst, 'reload schema';
commit;
