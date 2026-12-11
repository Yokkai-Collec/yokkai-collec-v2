import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";

const source = "supabase_db_Kara";
const target = "supabase_db_yokkai-market-requests";
const docker = args =>
  execFileSync("docker", args, { encoding: "utf8", windowsHide: true }).trim();
assert.equal(docker(["context", "show"]), "desktop-linux", "Local Docker only");
for (const [container, port] of [
  [source, "45322"],
  [target, "47322"]
]) {
  const ports = JSON.parse(
    docker([
      "inspect",
      "--format",
      "{{json .NetworkSettings.Ports}}",
      container
    ])
  );
  assert.ok(
    ports["5432/tcp"]?.some(item => item.HostPort === port),
    "Unexpected local database port"
  );
}
function sql(container, input) {
  const result = spawnSync(
    "docker",
    [
      "exec",
      "-i",
      container,
      "psql",
      "-X",
      "-qAt",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1"
    ],
    { input, encoding: "utf8", windowsHide: true, maxBuffer: 128 * 1024 * 1024 }
  );
  if (result.status !== 0) throw new Error(result.stderr);
  return result.stdout.trim();
}
const snapshot = sql(
  source,
  `begin isolation level repeatable read read only;
select jsonb_build_object('cards',(select jsonb_agg(to_jsonb(c) order by id) from public.cards c),
  'franchises',(select jsonb_agg(to_jsonb(f) order by card_id,position) from public.card_franchises f));
commit;`
);
const data = JSON.parse(snapshot);
assert.ok(data.cards.length > 1000, "A complete source catalogue is required");
assert.equal(new Set(data.cards.map(card => card.id)).size, data.cards.length);
assert.ok(data.franchises.length >= data.cards.length);
console.log(
  `Read-only local snapshot: ${data.cards.length} cards, ${data.franchises.length} license links.`
);
const audit = `select jsonb_build_object(
  'balances',(select jsonb_agg(jsonb_build_array(user_id,karas_balance) order by user_id) from public.user_profiles),
  'inventory',(select jsonb_agg(to_jsonb(uc) order by id) from public.user_cards uc),
  'requests',(select jsonb_agg(to_jsonb(r) order by id) from public.market_requests r),
  'auctions',(select jsonb_agg(to_jsonb(a) order by id) from public.auctions a),
  'notifications',(select count(*) from public.notifications),
  'transfers',(select count(*) from public.regular_pack_card_transfers),
  'discord',(select count(*) from public.card_rarity_discord_outbox))`;
const payload = snapshot.replaceAll("'", "''");
console.log(
  sql(
    target,
    `begin;
set local lock_timeout='10s';
set local statement_timeout='120s';
select pg_advisory_xact_lock(hashtext('local-catalogue-import'));
do $$ begin
  if exists(select 1 from public.card_rarity_discord_config where enabled) then raise exception 'External announcements must be disabled locally'; end if;
  if not exists(select 1 from auth.users where email='marche-local@example.com') then raise exception 'Seeded local test account required'; end if;
  if not exists(select 1 from pg_trigger where tgrelid='public.cards'::regclass and tgname='cards_add_default_franchise_after_insert' and tgenabled='O') then raise exception 'Unexpected franchise trigger state'; end if;
end $$;
create temp table catalogue_before on commit drop as select (${audit}) payload;
create temp table existing_cards on commit drop as select * from public.cards;
create temp table catalogue_snapshot(payload jsonb) on commit drop;
insert into catalogue_snapshot values('${payload}'::jsonb);
create temp table incoming_cards on commit drop as
  select c.* from catalogue_snapshot s cross join lateral jsonb_populate_recordset(null::public.cards,s.payload->'cards') c;
create temp table incoming_franchises on commit drop as
  select f.* from catalogue_snapshot s cross join lateral jsonb_to_recordset(s.payload->'franchises') f(card_id uuid,franchise text,position smallint);
create temp table imported_cards(id uuid primary key) on commit drop;
-- Import the exact source links in one statement instead of generating a default per row.
alter table public.cards disable trigger cards_add_default_franchise_after_insert;
with added as (
  insert into public.cards(id,source_id,nom,categorie,franchise,franchise_romaji,rarete_base,image_url,favoris_count,description,source,date_ajout,event_only)
  select id,source_id,nom,categorie,franchise,franchise_romaji,rarete_base,image_url,favoris_count,description,source,date_ajout,coalesce(event_only,false) from incoming_cards
  on conflict do nothing returning id
) insert into imported_cards select id from added;
alter table public.cards enable trigger cards_add_default_franchise_after_insert;
insert into public.card_franchises(card_id,franchise,position)
  select f.card_id,f.franchise,f.position from incoming_franchises f
  join imported_cards i on i.id=f.card_id;
do $$ begin
  if (select payload from catalogue_before) is distinct from (${audit}) then raise exception 'Existing player data or finances changed'; end if;
  if exists(select 1 from existing_cards b left join public.cards c on c.id=b.id where to_jsonb(b) is distinct from to_jsonb(c)) then raise exception 'An existing local card changed'; end if;
  if exists(select 1 from incoming_cards i where not exists(select 1 from public.cards c where c.source=i.source and c.source_id=i.source_id)) then raise exception 'Incomplete catalogue import'; end if;
  if exists(select f.* from incoming_franchises f join imported_cards i on i.id=f.card_id except select f.* from public.card_franchises f join imported_cards i on i.id=f.card_id)
    or exists(select f.* from public.card_franchises f join imported_cards i on i.id=f.card_id except select f.* from incoming_franchises f join imported_cards i on i.id=f.card_id)
    then raise exception 'License links differ from source'; end if;
end $$;
select jsonb_build_object('imported',(select count(*) from imported_cards),'localCards',(select count(*) from public.cards),'sourceLatest',(select max(date_ajout) from incoming_cards),'playerDataUnchanged',true);
commit;`
  )
);
