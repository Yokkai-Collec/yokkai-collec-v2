begin;
set local lock_timeout = '2s';

-- Internal only: callers already enforce collection visibility. Select one
-- actual copy so artwork, evolution and equipped effects always agree.
create function public.binder_card_presentation(p_owner uuid, p_card uuid)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce((
    select public.profile_card_json(c, uc)
    from public.user_cards uc join public.cards c on c.id = uc.card_id
    where uc.user_id = p_owner and uc.card_id = p_card
    order by (exists(select 1 from public.card_cosmetic_equipment e
                where e.card_id = uc.id and e.user_id = uc.user_id)
              or nullif(btrim(uc.custom_image_url), '') is not null) desc,
      uc.date_obtention desc, uc.id desc
    limit 1
  ), '{}'::jsonb)
$$;
revoke all on function public.binder_card_presentation(uuid,uuid)
  from public, anon, authenticated, service_role;

-- Enrich only the bounded page, preserving filtering, counts and access checks.
do $patch$
declare patch record; definition text;
begin
  for patch in select * from (values
    ('public.get_binder_cards_page(uuid,text,text,text,text,boolean,integer,integer,text)',
      $old$'customImageUrl',custom_image_url,'owned',owned)$old$,
      $new$'customImageUrl',custom_image_url,'owned',owned) || public.binder_card_presentation(owner_id,id)$new$),
    ('public.get_friend_panini_album_cards_page(uuid,text,text,text,boolean,integer,integer,text)',
      $old$'image', selected.image_url, 'owned', selected.owned
      )$old$,
      $new$'image', selected.image_url, 'owned', selected.owned
      ) || public.binder_card_presentation(p_friend_id,selected.id)$new$),
    ('public.get_license_folder_cards(uuid,text,boolean,integer,integer)',
      $old$'catalogueImage', c.image_url, 'customImageUrl', art.custom_image_url, 'owned', c.owned
        )$old$,
      $new$'catalogueImage', c.image_url, 'customImageUrl', art.custom_image_url, 'owned', c.owned
        ) || public.binder_card_presentation(folder.user_id,c.id)$new$)
    ,('public.get_friend_collection(uuid)',
      $old$'folderId',null$old$,
      $new$'folderId',null,'cosmetics',(public.profile_card_json(c,uc)->'cosmetics')$new$)
  ) as patches(signature,old_text,new_text) loop
    definition := replace(pg_get_functiondef(patch.signature::regprocedure), chr(13), '');
    if strpos(definition,patch.old_text)=0 then
      raise exception 'BINDER_PRESENTATION_PATCH_MISSING: %',patch.signature;
    end if;
    execute replace(definition,patch.old_text,patch.new_text);
  end loop;
end $patch$;
commit;
