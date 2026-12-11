import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const container = "supabase_db_yokkai-market-requests";
const docker = args =>
  execFileSync("docker", args, { encoding: "utf8", windowsHide: true }).trim();
assert.equal(docker(["context", "show"]), "desktop-linux", "Local Docker only");
const ports = JSON.parse(
  docker(["inspect", "--format", "{{json .NetworkSettings.Ports}}", container])
);
assert.ok(
  ports["5432/tcp"]?.some(port => port.HostPort === "47322"),
  "Isolated local Supabase only"
);
const cards = JSON.parse(
  readFileSync(new URL("../data/blackout-cards.json", import.meta.url), "utf8")
);
for (const card of cards)
  assert.ok(
    existsSync(new URL("../public" + card.artwork, import.meta.url)),
    card.artwork
  );
const payload = JSON.stringify(cards).replaceAll("'", "''");
const audit = `select jsonb_build_object(
  'balances',(select jsonb_agg(jsonb_build_array(user_id,karas_balance) order by user_id) from public.user_profiles),
  'inventory',(select jsonb_agg(jsonb_build_array(id,card_id,rarity,is_locked,is_shiny) order by id) from public.user_cards where user_id=buyer),
  'requests',(select jsonb_agg(jsonb_build_array(id,status,price) order by id) from public.market_requests),
  'auctions',(select jsonb_agg(jsonb_build_array(id,status,current_price) order by id) from public.auctions),
  'transfers',(select count(*) from public.regular_pack_card_transfers))`;
const sql = `begin;
do $$
declare buyer uuid; seller uuid; audit_before jsonb;
begin
  select id into buyer from auth.users where email='marche-local@example.com';
  select id into seller from auth.users where email='acheteur-local@example.com';
  if buyer is null or seller is null then raise exception 'Seeded local test accounts required'; end if;
  audit_before := (${audit});
  insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url)
    select 'local-market-missing',item.id,item.name,'ANIME/MANGA',item.anime,'LR',item.artwork
    from jsonb_to_recordset('${payload}'::jsonb) item(id text,name text,anime text,artwork text)
    where not exists(select 1 from public.cards c where lower(c.nom)=lower(item.name))
    on conflict(source,source_id) do nothing;
  insert into public.card_franchises(card_id,franchise,position)
    select c.id,'Classeur test local',free.position
    from public.cards c
    cross join lateral (select n::smallint position from generate_series(0,9) n where not exists(select 1 from public.card_franchises f where f.card_id=c.id and f.position=n) order by n limit 1) free
    where (c.source='local-market-missing' or c.nom in ('ASTA (CHRISTMAS)','HISOKA (CHRISTMAS)','SATORU GOJO'))
      and not exists(select 1 from public.card_franchises f where f.card_id=c.id and lower(f.franchise)='classeur test local');
  insert into public.user_cards(user_id,card_id,rarity,is_shiny,is_evolved)
    select seller,c.id,c.rarete_base,false,false from public.cards c
    where c.source='local-market-missing' and not exists(select 1 from public.user_cards uc where uc.user_id=seller and uc.card_id=c.id);
  if audit_before is distinct from (${audit}) then raise exception 'Existing player inventory or finances changed'; end if;
end $$;
commit;
select jsonb_build_object('binder','Classeur test local',
  'cards',count(*),
  'missing',count(*) filter(where not exists(select 1 from public.user_cards uc join auth.users u on u.id=uc.user_id where u.email='marche-local@example.com' and uc.card_id=c.id)))
from public.cards c join public.card_franchises f on f.card_id=c.id where f.franchise='Classeur test local';`;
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
  { input: sql, encoding: "utf8", windowsHide: true }
);
if (result.status !== 0) throw new Error(result.stderr);
console.log(result.stdout.trim());
