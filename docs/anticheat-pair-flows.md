# Transferts répétés entre deux comptes

La migration `20261214000500_anticheat_pair_flows.sql` démarre en observation.
Elle ne modifie ni les seuils de bannissement, ni les soldes, ni les règles de parrainage.
Les dossiers existants de l’administration affichent les signaux sur la fiche des comptes liés.

## Fonctionnement

Chaque échange accepté remet les deux participants dans une file privée. Toutes les cinq minutes, un traitement recalcule les relations de 40 joueurs au maximum. Il réévalue également les fenêtres glissantes chaque jour. Le premier passage inclut les joueurs ayant échangé durant les 30 derniers jours. Les décisions antérieures à la dernière acceptation ne peuvent pas bloquer un transfert en attendant le recalcul.

L’analyse porte sur chaque direction, indépendamment de la personne qui a créé l’offre. Elle cumule les retours sur 30 jours et exige un lien réseau, appareil ou parrainage, cinq mouvements déséquilibrés sur trois jours distincts et au moins 50 cartes ou 10 000 Karas sur ces mouvements. Le rapport minimal est de cinq pour un. Les retours différés comptent aussi.

La valeur d’une carte repose sur la médiane des ventes de la même variante, avec cinq ventes et trois acheteurs et vendeurs distincts au minimum, hors membres du duo. Les poids de rareté ne sont jamais convertis en Karas. Un manque de prix en présence de contreparties, ou une vente entre les deux joueurs, limite le résultat à une observation. Un don sans aucun retour est identifiable même sans prix.

- **WATCH** conserve un signal pour la modération.
- **HIGH** exige aussi un appareil partagé ou au moins trois mouvements déséquilibrés avec signal réseau, et une concentration des échanges d’au moins 80 % ou des transferts rapides après ouverture de packs (70 % des cartes, sur au moins dix). Seuls les nouveaux dons dans cette direction sont concernés.
- **VERY_HIGH** exige au moins dix mouvements déséquilibrés et un parrainage, un appareil commun ou la combinaison concentration et transferts rapides. Ce niveau couvre également les transferts d’au moins 1 000 Karas avec au plus 20 % de retour en Karas et aucune carte en retour.

Le signal ne prouve pas une identité commune. Les valeurs sont des estimations et les données de connexion récentes peuvent expirer. Un rejeu rétrospectif décrit la situation à la date retenue avec les informations encore accessibles. Il ne restitue pas toutes les décisions intermédiaires.

## Vérification dans l’administration

Dans **Anti-triche → Échanges**, saisis un pseudo actuel exact pour afficher ses échanges acceptés, ou deux pour isoler un duo dans les deux sens. Ouvre une ligne pour vérifier les cartes et les Karas de chaque côté. Les raccourcis depuis les comptes liés et les quarantaines utilisent les identifiants des comptes, y compris après suppression, dans les limites de conservation de l’historique.

Le compteur **À traiter** additionne les quarantaines en attente de décision et les recours sans réponse. Pour retrouver un échange déjà annulé ou en cours d’analyse, change le filtre de quarantaine. Les dossiers individuels restent dans **Joueurs** et les enquêtes réseau dans **Groupes**.

## Exploitation par le propriétaire de la base

Vérifier la répartition des signaux, les temps de traitement et le retard de la file avant d’activer les mises en attente. Comparer les résultats aux cas confirmés et aux foyers connus. Les faux positifs nécessitent des exemples dont la légitimité est établie.

```sql
select decision, count(*) from public.anticheat_pair_flows group by decision;
select count(*),min(due_at) from public.anticheat_pair_queue where due_at<=now();
select jobname,active from cron.job where jobname in
  ('anticheat-refresh-pairs','anticheat-expire-pair-holds');
```

Le réglage `pair_flow_holds` dans `anticheat_runtime_flags` reste désactivé à l’installation. Son activation requiert aussi les réglages existants `quarantine_enforcement` et `quarantine_auto_release`, hors pause globale. Le désactiver arrête les nouvelles mises en attente liées aux duos. Les contrôles existants de connexion commune restent prioritaires.

La réservation utilise le délai habituel, de 5 minutes à 24 heures. Le propriétaire peut retirer son offre et les administrateurs conservent leurs actions habituelles. À échéance, le traitement dédié vérifie le dernier signal, annule l’offre restée en attente et libère les réservations. Les deux parties peuvent refaire une offre. Aucune ancienne offre ne se conclut automatiquement. La pause générale et la désactivation de l’expiration automatique suspendent aussi le traitement des échéances.
