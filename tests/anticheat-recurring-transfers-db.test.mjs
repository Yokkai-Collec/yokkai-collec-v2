import assert from "node:assert/strict";
import test from "node:test";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("recurring transfers require independent donors, a delivered alert and new activity before atomic enforcement", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const one = async sql => Object.values((await db.query(sql)).rows[0])[0];
  const run = () =>
    db.exec("select public.run_anticheat_recurring_transfers()");
  const plans = () =>
    one("select count(*)::int from public.anticheat_recurring_transfers()");
  const bans = () =>
    one("select count(*)::int from auth.users where banned_until='infinity'");
  const alerts = () =>
    one(
      "select count(*)::int from public.anticheat_discord_outbox d join public.anticheat_events e on e.id=d.event_id where e.metadata->>'category' like 'TRANSFER_%'"
    );
  await db.exec(`
   alter table auth.users add column created_at timestamptz not null default now(), add column banned_until timestamptz, add column updated_at timestamptz;
   create table auth.sessions(user_id uuid);
   create temp table players as select i,gen_random_uuid() id from generate_series(1,5) i;
   insert into auth.users(id,created_at,raw_user_meta_data)
   select id,now()-interval '90 days'+i*interval '1 day',jsonb_build_object('pseudo','Observer'||i) from players;
   insert into public.friendships(user_id,friend_id,status) select a.id,b.id,\'accepted\' from players a cross join players b where a.i=1 and b.i between 2 and 4;
   update public.user_profiles set karas_balance=700 where user_id=(select id from players where i=1);
   insert into public.anticheat_network_observations(network_identity,user_id)
   select 'v1:'||repeat(k,64),id from players cross join unnest(array['a','b','c']) k where i<5;
   update public.anticheat_runtime_flags set enabled=true where flag='discord_alerts_v2';
   update public.anticheat_runtime_flags set enabled=false where flag='automatic_decisions_paused';
   insert into public.anticheat_discord_config(webhook_url) values('https://discord.com/api/webhooks/123456/dummy');
   create temp table gifts as select p.i, p.id src, m.id dst, gen_random_uuid() cid,gen_random_uuid() pack,
     j,now()-interval '12 hours'*j tm from players p cross join players m cross join generate_series(0,29) j
     where m.i=1 and p.i in (2,3);
   insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url)
     -- Keep the fixture binder incomplete so only the recovery affects the balance.
     values('test','recurring','Test','Test','Test','LR','https://example.invalid/t.png'),
           ('test','recurring-extra','Missing','Test','Test','C','https://example.invalid/m.png');
   insert into public.regular_pack_openings(id,opened_by,source,opened_at)
     select pack,src,'timed',tm-interval '2 minutes' from gifts;
   insert into public.regular_pack_opening_cards(card_instance_id,pack_opening_id,card_id,original_owner_id)
     select cid,pack,c.id,src from gifts cross join public.cards c where c.source_id='recurring';
   insert into public.user_cards(id,user_id,card_id,rarity,is_locked)
     select cid,case when j=2 then (select id from players where i=5) else dst end,c.id,'LR',false
       from gifts cross join public.cards c where c.source_id='recurring';
   -- Ordinary reciprocal exchanges in the same household.
   insert into public.trade_offers(from_user,to_user,status,offered_karas,requested_karas)
     select a.id,b.id,'accepted',100,100 from players a cross join players b cross join generate_series(1,34)
     where a.i=4 and b.i=1;
 `);
  assert.equal(await plans(), 0);
  await db.exec(`insert into public.trade_offers(from_user,to_user,status,offered_card_ids,offered_karas,created_at,updated_at)
 select src,dst,'accepted',array[cid],500,tm-interval '8 seconds',tm from gifts where i=2`);
  assert.equal(await plans(), 0);
  await db.exec(`insert into public.trade_offers(from_user,to_user,status,requested_card_ids,requested_karas,created_at,updated_at)
 select dst,src,'accepted',array[cid],500,tm-interval '8 seconds',tm from gifts where i=3`);
  await db.exec(
    "update public.user_cards set is_locked=true where id in(select cid from gifts)"
  );
  assert.equal(await plans(), 1);
  await db.exec(
    "begin;insert into public.anticheat_account_exemptions(user_id,reason) select id,'Approved household' from players where i=3"
  );
  assert.equal(await plans(), 0);
  await db.exec(
    "rollback;begin;insert into public.admin_users(user_id) select id from players where i=1"
  );
  assert.equal(await plans(), 0);
  await db.exec(
    "rollback;begin;insert into public.trade_offers(from_user,to_user,status,offered_karas,requested_karas) select src,dst,'accepted',50,50 from gifts where j=0"
  );
  assert.equal(await plans(), 0);
  await db.exec(
    "rollback;begin;delete from public.anticheat_network_observations where network_identity<>'v1:'||repeat('a',64)"
  );
  assert.equal(await plans(), 0, "one network is insufficient");
  await db.exec(
    "rollback;begin;update public.trade_offers set created_at=updated_at-interval '5 minutes'"
  );
  assert.equal(await plans(), 0, "slow acceptances");
  await db.exec(
    "rollback;begin;insert into public.trade_offers(from_user,to_user,status,offered_card_ids) select dst,src,'accepted',array[gen_random_uuid()] from gifts where j=0"
  );
  assert.equal(await plans(), 0, "unknown value in the reverse direction");
  await db.exec("rollback");
  await run();
  await run();
  assert.equal(await alerts(), 1);
  assert.equal(await bans(), 0);
  assert.equal(
    await one("select enforce_since from public.anticheat_transfer_policy"),
    null
  );
  assert.equal(
    await one(
      "select has_function_privilege('service_role','public.run_anticheat_recurring_transfers()','EXECUTE')"
    ),
    false
  );
  await db.exec(
    "update public.anticheat_transfer_policy set enforce_since=now()-interval '2 days'"
  );
  await run();
  assert.equal(await bans(), 0);
  await db.exec(
    "update public.anticheat_discord_outbox set dispatched_at=now()-interval '25 hours'"
  );
  await run();
  assert.equal(await bans(), 0, "no fresh transfers");
  await db.exec(
    "update public.anticheat_transfer_watch set first_seen=now()-interval '26 hours';update public.anticheat_runtime_flags set enabled=true where flag='automatic_decisions_paused'"
  );
  await run();
  assert.equal(await bans(), 0);
  await db.exec(
    "update public.anticheat_runtime_flags set enabled=false where flag='automatic_decisions_paused';update public.black_market_config set enabled=true"
  );
  await db.exec(
    "begin;update public.anticheat_transfer_watch set dismissed=true"
  );
  await run();
  assert.equal(await bans(), 0);
  await db.exec(
    "rollback;begin;update public.anticheat_discord_outbox set dispatched_at=now()-interval '3 hours'"
  );
  await run();
  assert.equal(await bans(), 0);
  await db.exec("rollback");
  // Fail after both bans to check that no partial mutation survives.
  await db.exec(
    "alter table public.player_warnings add constraint simulate_failure check(false) not valid"
  );
  await run();
  assert.equal(await bans(), 0);
  assert.equal(
    await one("select last_error from public.anticheat_transfer_watch"),
    "23514"
  );
  assert.equal(
    await one("select count(*)::int from public.anticheat_smurf_sanctions"),
    0
  );
  assert.equal(
    await one(
      "select count(*)::int from public.user_cards c join gifts g on g.cid=c.id"
    ),
    60
  );
  await db.exec(
    "alter table public.player_warnings drop constraint simulate_failure"
  );
  await run();
  await run();
  assert.equal(
    await one("select last_error from public.anticheat_transfer_watch"),
    null
  );
  assert.equal(await bans(), 2);
  assert.equal(
    await one(
      "select array_agg(i order by i)::text from players join auth.users using(id) where banned_until='infinity'"
    ),
    "{2,3}"
  );
  assert.equal(
    await one(
      "select karas_balance from public.user_profiles join players on user_id=id where i=1"
    ),
    0
  );
  assert.equal(
    await one("select count(*)::int from public.black_market_stock"),
    58
  );
  assert.equal(
    await one(
      "select count(*)::int from public.user_cards c join players p on p.id=c.user_id where i=5"
    ),
    2
  );
  assert.equal(
    await one(
      "select count(*)::int from public.player_warnings w join players p on p.id=w.user_id where i=1 and reason like '%58 cartes et 700 Karas%'"
    ),
    1
  );
  assert.equal(
    await one(
      "select count(*)::int from public.anticheat_asset_recovery_notices"
    ),
    0
  );
  assert.equal(await alerts(), 3);
  const payload = await one(
    "select d.payload from public.anticheat_discord_outbox d join public.anticheat_events e on e.id=d.event_id where e.metadata->>'category'='TRANSFER_APPLIED'"
  );
  assert.deepEqual(payload.allowed_mentions.parse, []);
  assert.match(JSON.stringify(payload), /58 cartes et 700 Karas/);
  assert.doesNotMatch(JSON.stringify(payload), /v1:|Observer4|Observer5/);
});
