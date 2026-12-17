# Surveillance des transferts répétés

La migration `20261217030000_anticheat_recurring_transfers.sql` installe un contrôle horaire à la minute 17. Le mode initial observe et alerte. Il ne modifie aucun compte. Cette règle complète la détection réseau et celle des abus de parrainage. Elle fonctionne sans se fonder sur un pseudo ou sur l’ancienneté Discord.

## Quand un dossier est ouvert

Le contrôle examine les réseaux de 3 à 10 comptes sur les 7 derniers jours. Le bénéficiaire et chaque source doivent avoir au moins deux réseaux en commun, et l’ensemble des participants doit partager au moins un de ces réseaux. Plusieurs réseaux ne multiplient jamais le nombre de dons. Les comptes administrateurs, exemptés ou déjà bannis sont exclus. Un classement sans suite dans les revues de fraude du réseau partagé écarte la paire.

Sur 45 jours glissants, au moins deux sources plus récentes que le bénéficiaire doivent atteindre **chacune** les seuils suivants.

- 20 dons sur 10 dates UTC ou plus, au moins 30 cartes et 10 000 Karas. Dernier envoi sous 72 heures.
- Au moins 80 % des dons acceptés dans la minute. Sur 5 dates UTC distinctes au moins, une carte du pack temporisé de la source est donnée dans les 10 minutes suivant son ouverture.
- Au moins 90 % des transactions dans ce sens et au plus une carte en retour pour dix envoyées. Aucun retour en Karas, échange bilatéral ou achat aux enchères du bénéficiaire auprès de la source sur cette période.
- Pour chaque LR rendue, au moins quatre LR reçues. Même contrôle sur le total LR et SSR. Les exemplaires sont dédoublonnés pour ces ratios. Une rareté inconnue dans le sens retour bloque la décision.

Le sens dépend des actifs et non du créateur de l’offre. Les chaînes de bénéficiaires déjà candidates, les sources qui alimentent plusieurs bénéficiaires qualifiés et les groupes de plus de six sources qualifiées ne sont pas traités automatiquement. Un membre du réseau sans flux suffisants ne fait pas partie des comptes à sanctionner.

Ces seuils détectent un comportement. Ils ne prouvent pas que les comptes appartiennent à la même personne. Les familles et les groupes qui mettent leurs ressources en commun peuvent être concernés. Les montants marchands des cartes ne sont pas estimés. Un échange bilatéral ou un retour symbolique en Karas peut écarter un dossier. Les alertes réseau et la modération manuelle restent disponibles pour ces cas.

## Exploitation

Le traitement passe par la file Discord anti-triche existante, avec les mentions désactivées. Le premier message contient les profils, les volumes et la référence du dossier. La livraison doit être confirmée depuis 24 h minimum. L’ensemble des sources doit rester qualifié et chacune doit refaire un don après la première observation, la livraison et l’activation. Un changement de sources ou une absence de constat de plus de trois heures réinitialise l’observation. Les dossiers sans nouvelle observation expirent au bout de 45 jours. Les reçus des sanctions restent dans le journal existant.

Les exemples SQL suivants sont réservés à l’opérateur de la base. Pour examiner les dossiers avant toute activation, contrôler aussi le fonctionnement de la file Discord et le temps du traitement horaire.

```sql
select w.case_id, p.pseudo, cardinality(w.sources) as nb_sources,
       w.first_seen, w.last_seen, d.dispatched_at, w.applied_at, w.dismissed, w.last_error
from public.anticheat_transfer_watch w
join public.user_profiles p on p.user_id=w.beneficiary
left join public.anticheat_discord_outbox d on d.event_id=w.alert_event
order by w.last_seen desc;

select jobname,active from cron.job where jobname='anticheat-recurring-transfers';
```

Écarter un dossier avant application en renseignant la référence de l’alerte. Pour une exception durable, utiliser le mécanisme d’exemption existant.

```sql
update public.anticheat_transfer_watch set dismissed=true
where case_id=:'case_id'::uuid and applied_at is null;
```

Activer seulement après validation des cas observés et vérification de la configuration du marché noir et du webhook. Le réglage est indépendant de la politique de parrainage. La pause générale `automatic_decisions_paused` reste prioritaire et `discord_alerts_v2` est requis.

```sql
update public.anticheat_transfer_policy set enforce_since=now()
where singleton and enabled and enforce_since is null;
```

Pour revenir à l’observation, sans annuler les décisions déjà prises, remettre `enforce_since` à NULL. Pour arrêter aussi le traitement, mettre `enabled` à false.

## Décision et recours

Le traitement verrouille les comptes et relit le dossier. Une enchère active ou une offre en attente ou en quarantaine impliquant une source, une carte engagée ou le stock désactivé bloquent le lot. Une erreur annule toutes les mutations du dossier, enregistre le code SQL et produit une alerte unique. Les passages suivants réessaient si les conditions restent remplies.

Les sources qualifiées sont bannies définitivement. Le bénéficiaire reçoit un seul avertissement, avec les quantités par rareté et le recours Discord. Le débit est limité aux dons directs et au solde hors réservations. Le solde disponible est imputé aux reçus par ordre d’identifiant de source, sans créer de dette. Les originaux encore détenus sont retirés, y compris les exemplaires verrouillés personnellement. Les LR et SSR vont au stock privé immédiat. Les autres raretés sont retirées avec instantané. Le contrôle exclut les exemplaires identifiés comme déjà sortis ou récupérés, les évolutions, les remplacements et le produit des reventes. Aucun retrait chez un tiers.

Le message final indique les comptes bannis, le bénéficiaire averti et les montants réellement retirés. Vérifier les reçus de la décision avant toute correction manuelle, notamment si un exemplaire du stock privé a depuis été vendu. La référence Discord correspond à `evidence->>'caseId'` dans `anticheat_smurf_sanctions` et à `metadata->>'caseId'` dans `admin_audit_logs`. L’automate n’exécute aucune restauration en cas de recours.
