begin;
set local lock_timeout = '5s';

do $$
declare
  signature text;
  definition text;
  marker text := E'\nbegin\n';
begin
  foreach signature in array array[
    'christmas_event_action(text,integer,uuid)',
    'claim_christmas_tree_shop_gift(text)',
    'open_christmas_booster(uuid)',
    'open_christmas_boosters(uuid[])',
    'open_tree_ssr_pack(integer)',
    'send_christmas_tree_message(text,uuid,text)',
    'sync_christmas_tree_rewards(integer)'
  ] loop
    definition := pg_get_functiondef(('public.' || signature)::regprocedure);
    if array_length(string_to_array(definition, marker), 1) <> 2 then
      raise exception 'Christmas ban guard location missing for %', signature;
    end if;
    execute replace(definition, marker, marker || E'  perform public.assert_player_not_banned();\n');
  end loop;

  definition := pg_get_functiondef('public.christmas_tree_milestone_notices(integer[])'::regprocedure);
  execute replace(definition, $old$begin
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  if p_seen is null then
    perform public.assert_player_not_banned();
  else$old$, $new$begin
  perform public.assert_player_not_banned();
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  if p_seen is not null then$new$);
end;
$$;

create or replace function public.open_regular_pack() returns jsonb
language sql security definer set search_path = '' as $$
  select public.assert_player_not_banned();
  select public.open_regular_pack_for_kind(false, null);
$$;

create or replace function public.open_gold_pack() returns jsonb
language sql security definer set search_path = '' as $$
  select public.assert_player_not_banned();
  select public.open_regular_pack_for_kind(true, null);
$$;

commit;
