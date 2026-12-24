# Détection des ouvertures automatisées

La migration `20261224193000_anticheat_pack_sync.sql` programme `anticheat-pack-sync` aux minutes 08, 23, 38 et 53. Chaque tirage temporisé enregistre son échéance dans la ligne privée existante. Les calculs et l’envoi Discord se font en arrière-plan.

## Signaux individuels

Sur les dernières 24 heures, le contrôle cherche les comportements suivants parmi les lots de Regular Packs obtenus par recharge. Les lots mixtes et les bonus sont exclus. Un signal doit avoir été observé dans la dernière heure.

| Signal             | Critère                                                                                                                      | Priorité seule |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------- | -------------- |
| Cadence régulière  | 10 intervalles consécutifs de 2 minutes ou plus entre lots de même taille, avec au plus 2 secondes entre les durées extrêmes | 70             |
| Réaction immédiate | Au moins 9 lots sur 10 ouverts dans la seconde suivant leur disponibilité                                                    | 75             |
| Activité prolongée | Au moins 20 heures sans pause de plus de 65 minutes entre deux lots                                                          | 60             |

Deux signaux donnent une priorité de 85 et trois donnent 100. Cette échelle sert à trier les vérifications manuelles. Elle ne mesure aucune probabilité de fraude et ne contribue pas au score de risque. Des pauses, une réserve déjà pleine et la latence peuvent modifier les écarts.

Le calcul du délai utilise l’échéance du premier pack du lot et ajoute un intervalle de recharge par pack supplémentaire. Il ne faut pas utiliser la dernière échéance enregistrée, car le serveur recale la réserve lorsqu’elle est pleine. Les anciens tirages sans échéance ne comptent pas pour ce signal.

## Paires sans réseau commun observé

Il faut au moins six coïncidences sur des lots temporisés de même taille à 250 ms ou moins, réparties sur deux heures ou plus dans la fenêtre de 24 heures. Une coïncidence à moins de dix minutes de la précédente ne compte pas. La plus récente retenue doit dater de moins d’une heure. Priorité de 85.

## Paires sur réseau commun

- Les deux comptes ont été observés sur un réseau commun dans les 24 dernières heures. Le réseau exact au moment de chaque ouverture reste inconnu. Les administrateurs et les comptes exemptés sont exclus.
- Un lot de Regular Packs compte une fois, à l’heure serveur du premier pack de la transaction. Cela inclut les bonus inscrits dans ce même historique. Un Decision Pack compte à sa création, hors compensations. Les choix de cartes ne comptent pas.
- Deux ouvertures de la même famille correspondent si elles sont à une seconde ou moins et si chacune est la plus proche de l’autre. Plusieurs réseaux communs ne multiplient pas les correspondances.
- Il faut trois correspondances sur 24 heures avec au moins dix minutes entre chacune des trois retenues. La dernière doit dater d’au plus une heure. Le total affiché comprend aussi les autres correspondances de la fenêtre.
- Le serveur mesure les heures de traitement. Un foyer partagé ou deux joueurs qui jouent ensemble peuvent déclencher une alerte. Il faut examiner le contexte avant de conclure.

## Exploitation

Le contrôle écrit un événement opérationnel `PACK_AUTOMATION_REVIEW` pour un compte ou `PACK_SYNC_REVIEW` pour une paire et son entrée dans la file Discord existante. Une paire sur réseau commun reçoit une priorité de 70. Les comptes administrateurs et exemptés sont exclus de toutes les règles. Aucun score de risque, solde ou droit des joueurs ne change. Le verrou de transaction évite deux passages simultanés. Sur 24 heures, chaque compte peut recevoir une alerte individuelle et chaque paire une alerte commune. Les tentatives de livraison suivent le mécanisme Discord existant.

La configuration Discord anti-cheat et le drapeau `discord_alerts_v2` doivent être actifs. Les profils sont liés dans le message, sans adresse IP ni identifiant réseau. Les mentions sont désactivées.

Contrôle en lecture seule par l’opérateur après migration

```sql
select jobname, schedule, active from cron.job where jobname='anticheat-pack-sync';
select count(*) from public.anticheat_pack_sync_candidates();
select count(*) from public.anticheat_pack_automation_candidates();
select count(*) as alertes, count(d.dispatched_at) as livrees
from public.anticheat_events e
join public.anticheat_discord_outbox d on d.event_id=e.id
where e.event_type='anticheat_operational_alert'
  and e.metadata->>'category' in ('PACK_SYNC_REVIEW','PACK_AUTOMATION_REVIEW')
  and e.occurred_at>=now()-interval '24 hours';
```

Pour suspendre uniquement ce contrôle, l’opérateur peut désactiver la tâche `anticheat-pack-sync` dans pg_cron. Les alertes déjà en file continuent leur traitement.
