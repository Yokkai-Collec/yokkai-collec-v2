import test from "node:test";
import assert from "node:assert/strict";
import { replayCatalogueFixtures } from "./helpers/replay-catalogue-fixtures.mjs";

test("event imports use the ordinary license spelling without changing completion", async t => {
  const { db } = await replayCatalogueFixtures();
  t.after(() => db.close());
  await db.exec(`
    insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url)
    values ('manual','base-jon','Jon Snow','SERIE','GAME OF THRONES','LR','/jon.webp'),
           ('manual','base-shawn','Shawn Frost','VIDEO GAMES','INAZUMA ELEVEN','LR','/shawn.webp'),
           ('manual','other-category','Other','VIDEO GAMES','Game of Thrones','R','/other.webp'),
           ('manual','other-game','Other game','VIDEO GAMES','INAZUMA ELEVEN GO','R','/go.webp');

    insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url,event_only)
    values ('manual','christmas-jon-snow','Jon Snow (Christmas)','SERIE','Game of Thrones','LR','/c1.webp',true),
           ('manual','christmas-shawn-frost','Shawn Frost (Christmas)','VIDEO GAMES',' Inazuma Eleven ','LR','/c2.webp',true);
  `);
  const result = await db.query(`
    select c.source_id, c.franchise, l.display_name, l.counts_for_completion,
      exists(select from public.catalogue_binder_links b
        where b.binder_key=l.binder_key and b.counts_for_completion and b.card_id<>l.card_id) as shared
    from public.cards c join public.catalogue_binder_links l on l.card_id=c.id
    where c.source_id in ('christmas-jon-snow','christmas-shawn-frost')
    order by c.source_id, l.counts_for_completion
  `);
  assert.deepEqual(
    result.rows,
    [
      ["christmas-jon-snow", "GAME OF THRONES"],
      ["christmas-shawn-frost", "INAZUMA ELEVEN"]
    ].flatMap(([source_id, franchise]) => [
      {
        source_id,
        franchise,
        display_name: franchise,
        counts_for_completion: false,
        shared: true
      },
      {
        source_id,
        franchise,
        display_name: "Christmas",
        counts_for_completion: true,
        shared: true
      }
    ])
  );

  await db.exec(`
    insert into public.card_franchises(card_id,franchise,position)
    select id,'inazuma Eleven GO',1 from public.cards where source_id='christmas-shawn-frost';
    update public.card_franchises set franchise='gAmE oF THRONES'
      where card_id=(select id from public.cards where source_id='christmas-jon-snow');
  `);
  assert.deepEqual(
    (
      await db.query(`
    select f.franchise from public.card_franchises f join public.cards c on c.id=f.card_id
    where c.source_id in ('christmas-jon-snow','christmas-shawn-frost','other-category')
    order by c.source_id,f.position
  `)
    ).rows.map(r => r.franchise),
    [
      "GAME OF THRONES",
      "INAZUMA ELEVEN",
      "INAZUMA ELEVEN GO",
      "Game of Thrones"
    ]
  );

  await db.exec(`
    insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url)
    values ('manual','ambiguous','Ambiguous','SERIE','Game of Thrones','R','/amb.webp');
  `);
  await assert.rejects(
    db.exec(`
    update public.cards set franchise='gaMe of thrones' where source_id='christmas-jon-snow'
  `),
    /AMBIGUOUS_EVENT_LICENSE/
  );
});
