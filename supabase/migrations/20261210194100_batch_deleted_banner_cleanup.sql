begin;
set local lock_timeout='3s';

-- Keep the original deferred ownership check for transfers. On DELETE, queue
-- only profiles whose actual banner card was removed, once per profile rather
-- than once per deleted copy. The deferred trigger still observes the final
-- transaction state, including a replacement copy inserted before COMMIT.
drop trigger clear_unowned_profile_banner on public.user_cards;
create constraint trigger clear_unowned_profile_banner after update on public.user_cards
  deferrable initially deferred for each row execute function public.clear_unowned_profile_banner();

create table public.deleted_banner_checks(user_id uuid primary key);
alter table public.deleted_banner_checks enable row level security;
revoke all on table public.deleted_banner_checks from public,anon,authenticated,service_role;

create function public.queue_deleted_banner_checks()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into public.deleted_banner_checks(user_id)
    select distinct p.user_id from public.user_profiles p
    join removed_banner_cards r on r.user_id=p.user_id and r.card_id=p.banner_card_id
    on conflict do nothing;
  return null;
end; $$;

create function public.finish_deleted_banner_check()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  update public.user_profiles p set banner_card_id=null,banner_url=null,banner_frame=null,banner_frame_source=null
    where p.user_id=new.user_id and p.banner_card_id is not null
      and not exists(select 1 from public.user_cards u where u.user_id=p.user_id and u.card_id=p.banner_card_id);
  delete from public.deleted_banner_checks where user_id=new.user_id;
  return null;
end; $$;
revoke all on function public.queue_deleted_banner_checks(),public.finish_deleted_banner_check() from public,anon,authenticated,service_role;
create trigger queue_deleted_profile_banners after delete on public.user_cards
  referencing old table as removed_banner_cards for each statement execute function public.queue_deleted_banner_checks();
create constraint trigger finish_deleted_profile_banners after insert on public.deleted_banner_checks
  deferrable initially deferred for each row execute function public.finish_deleted_banner_check();
commit;
