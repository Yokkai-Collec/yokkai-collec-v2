begin;
set local lock_timeout='3s';

-- Reserve the cosmetic for the original account even if its display name changes.
insert into public.player_title_catalog(id) values ('bbw_ceo');
alter table public.player_title_unlocks add constraint bbw_ceo_owner_only
  check (title_id <> 'bbw_ceo' or user_id = '9810465e-0cd2-4d5d-830d-cda2c4b0ab31'::uuid);

insert into public.player_title_unlocks(user_id,title_id)
select user_id,'bbw_ceo' from public.user_profiles
where user_id='9810465e-0cd2-4d5d-830d-cda2c4b0ab31'::uuid;

commit;
