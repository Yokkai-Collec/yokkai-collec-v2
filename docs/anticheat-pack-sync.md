# Ouvertures de packs synchronisées

La migration `20261224193000_anticheat_pack_sync.sql` programme `anticheat-pack-sync` aux minutes 08, 23, 38 et 53. Le contrôle utilise les historiques existants, sans ajouter de traitement aux ouvertures.

## Lecture d’une alerte

- Les deux comptes ont été observés sur un réseau commun dans les 24 dernières heures. Le réseau exact au moment de chaque ouverture reste inconnu. Les administrateurs et les comptes exemptés sont exclus.
- Un lot de Regular Packs compte une fois, à l’heure serveur du premier pack de la transaction. Cela inclut les bonus inscrits dans ce même historique. Un Decision Pack compte à sa création, hors compensations. Les choix de cartes ne comptent pas.
- Deux ouvertures de la même famille correspondent si elles sont à une seconde ou moins et si chacune est la plus proche de l’autre. Plusieurs réseaux communs ne multiplient pas les correspondances.
- Il faut trois correspondances sur 24 heures avec au moins dix minutes entre chacune des trois retenues. La dernière doit dater d’au plus une heure. Le total affiché comprend aussi les autres correspondances de la fenêtre.
- Le serveur mesure les heures de traitement. Un foyer partagé ou deux joueurs qui jouent ensemble peuvent déclencher une alerte. Il faut examiner le contexte avant de conclure.

## Exploitation

La règle écrit uniquement un événement opérationnel `PACK_SYNC_REVIEW` et son entrée dans la file Discord existante. Elle ne modifie ni les scores, ni les soldes, ni les droits des joueurs. Le verrou de transaction évite deux passages simultanés. Il y a au plus une mise en file par paire sur 24 heures. Les tentatives de livraison suivent le mécanisme Discord existant.

La configuration Discord anti-cheat et le drapeau `discord_alerts_v2` doivent être actifs. Les profils sont liés dans le message, sans adresse IP ni identifiant réseau. Les mentions sont désactivées.

Contrôle en lecture seule par l’opérateur après migration

```sql
select jobname, schedule, active from cron.job where jobname='anticheat-pack-sync';
select count(*) from public.anticheat_pack_sync_candidates();
select count(*) as alertes, count(d.dispatched_at) as livrees
from public.anticheat_events e
join public.anticheat_discord_outbox d on d.event_id=e.id
where e.event_type='anticheat_operational_alert'
  and e.metadata->>'category'='PACK_SYNC_REVIEW'
  and e.occurred_at>=now()-interval '24 hours';
```

Pour suspendre uniquement ce contrôle, l’opérateur peut désactiver la tâche `anticheat-pack-sync` dans pg_cron. Les alertes déjà en file continuent leur traitement.
