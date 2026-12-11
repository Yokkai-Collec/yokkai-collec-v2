# Marché des demandes — V1

Une demande concerne une seule copie : identifiant catalogue, rareté, Shiny et Evolved doivent tous correspondre. Les éditions ont des identifiants distincts. La création retire le prix du solde disponible avec `debit_karas` ; le prix de la demande ouverte constitue la réserve. Le minimum de 10 Karas reprend celui du marché.

La vente verrouille la demande, les profils par identifiant puis la copie. Les clôtures concurrentes se sérialisent sur la demande ; les autres opérations de marché et d'échange se sérialisent sur les mêmes profils et copies. Un trigger d'admission des offres d'échange revérifie leur propriété après acquisition de ces verrous, pour empêcher qu'une offre créée pendant une vente utilise une ancienne lecture de propriété.

Le règlement reprend le journal `auctions`, lié par `buy_request_id`. La transition active → sold reste entièrement dans la transaction et n'est jamais publiée comme une enchère ouverte : aucun délai, aucune enchère et aucune approbation de l'acheteur. Les triggers existants enregistrent la provenance, la progression, les observations anti-triche et la notification du vendeur. Les cosmétiques équipés passent par `transfer_auction_card_cosmetics`. Le vendeur reçoit 100 % du prix, conformément au règlement actuel ; aucun frais nouveau.

Les annulations et expirations remboursent avec `credit_karas` une seule fois. La suppression d'un compte ferme et rembourse ses demandes avant l'enregistrement de sa clôture. Les créations utilisent une clé client conservée lors d'un retry ; le même identifiant de demande/copie rend aussi une vente répétée idempotente. Une expiration est revérifiée après l'attente des verrous et avant la conclusion, même sans passage du cron.

La durée par défaut est de 7 jours. L'opérateur peut modifier `market_request_config.lifetime` pour les futures demandes, sans accès joueur à cette configuration. Le job privé `expire-market-requests` traite jusqu'à 100 demandes par minute. La date limite interdit la vente immédiatement ; le remboursement automatique suit au passage du job. Les demandes expirées de l'acheteur proposent aussi le remboursement dans l'interface.

Les nouvelles demandes utilisent les notifications et le dispatch push existants. L'option dédiée est désactivée par défaut, activable dans Demandes. Seuls les propriétaires d'une copie actuellement éligible sont ciblés ; un destinataire ne reçoit au plus qu'une notification par carte catalogue sur 24 heures. Les notifications de règlement de marché vont à l'acheteur et au vendeur. Les demandes ne déclenchent pas une fausse notification de mise aux enchères aux wishlists.

Le marché présente deux sections distinctes : Marché des enchères et Marché des demandes. Le sélecteur, ses vignettes et ses compteurs se trouvent dans la barre au-dessus des cartes, à côté du titre sur ordinateur. Mes enchères et Mes demandes se choisissent dans « Trier par » du panneau de filtres ; les liens utilisent `view=mine`, conservé au rechargement, et les filtres de statut des enchères personnelles restent disponibles. Les demandes reprennent les cartes complètes du marché, la même ligne compacte sablier / compteur HH:MM:SS / prix en Karas et le traitement doré du bouton d'enchère pour leur bouton de vente. Elles affichent leur auteur avec un lien de profil, `StyledPlayerName` et `StyledPlayerAvatar`. L'identité publique et les cosmétiques viennent de `billing_profile_cosmetics` côté serveur ; les avatars GIF conservent leur URL d'origine et leur animation. Recherche, préférence et création restent accessibles dans le panneau de filtres mobile.

Les compteurs globaux viennent de `get_market_counts`, réservé aux joueurs authentifiés et non bannis, et se rafraîchissent lorsque le marché est visible. Ils restent indépendants de la pagination et des filtres. Le total des enchères reprend la projection catalogue existante ; celui des demandes exclut les échéances dépassées même avant le passage du job. Cette lecture ne modifie ni solde ni historique.

Les deux marchés montent le même composant `MarketFilterPanel` : en-tête et fermeture du tiroir mobile, réinitialisation, recherche, groupe de tri, raretés et catégories. Les options propres aux demandes (copies possédées, notifications, création) se trouvent juste sous la recherche, avant le tri. Les catégories, la sélection multiple de raretés et le tri s'appliquent côté serveur avant la pagination ; les catégories restent accessibles lorsqu'une combinaison donne zéro résultat. Le tri par défaut reste prix décroissant puis ancienneté, avec les choix explicites de prix croissant et échéance proche.

Le badge « Vous possédez la carte » apparaît sous les visuels lorsque la projection serveur fournit au moins une copie éligible. Il reprend le badge doré du marché. Le vouvoiement de ce seul libellé est demandé explicitement ; le test de langue protège son texte exact et conserve la règle de tutoiement pour toutes les autres clés.

Le choix principal utilise deux onglets compacts avec icône et soulignement actif. La grille des demandes reprend exactement les dimensions de cartes des enchères. Les libellés des boutons peuvent revenir à la ligne et restent intégralement visibles. La fenêtre de vente atteint 1040 px sur ordinateur et présente le visuel de carte à côté des informations de règlement ; sur mobile, elle s'empile et reste défilable dans l'écran.

## Migration

`20261211160000_market_requests.sql` : tables privées, RLS et ACL explicites, réservation/règlement/remboursement, configuration de durée, cron d'expiration, notification et verrouillage des copies lors de l'admission d'un échange. Aucun test existant n'est affaibli. Migration uniquement rejouée sur des bases locales jetables ; **non appliquée au VPS**. Aucun déploiement ni merge.

`20261211170000_market_request_authors.sql` : ajoute pseudo, avatar et cosmétiques publics à la projection de lecture, sans changer les opérations financières ni les permissions. Rejouée sur les bases de test et appliquée uniquement au Supabase local isolé ; **non appliquée au VPS**.

`20261211180000_market_counts.sql` : compteurs globaux en lecture seule, ACL authentifiée et garde de bannissement. Rejouée sur les bases de test et appliquée uniquement au Supabase local isolé ; **non appliquée au VPS**.

`20261211190000_market_request_filters.sql` : étend la lecture des demandes avec catégorie, sélection multiple de raretés, tri et catégories disponibles, avant pagination. Les paramètres précédents restent utilisables grâce aux valeurs par défaut ; mêmes droits authentifiés et contrôles de bannissement. Rejouée sur les bases de test et appliquée uniquement au Supabase local isolé ; **non appliquée au VPS**.

## Validation

- Dernière passe : 137 tests ciblés réussis, avec filtres combinés, pagination serveur, compteurs globaux, historique financier et rejeu des migrations/ACL. Le budget gzip inclut le composant de filtres extrait et garde son seuil inchangé.
- Le script `tests/market-filter-panel.browser.mjs` compare le DOM commun des deux marchés et vérifie raretés multiples, catégorie, résultat vide, réinitialisation, tri, placement des trois options au-dessus du tri et tiroir mobile/Escape, en FR/EN de 320 à 1440 px.
- Tests ciblés PGlite : création et réservation, retries, fonds insuffisants, prix invalides, édition/variante différente, propriété, copie verrouillée/listée/engagée, auto-vente, remboursements et expiration sans doublon, tri et pagination, permissions, notifications désactivées et propriétaires non éligibles, transfert des cosmétiques et suppression de compte. Les scénarios financiers vérifient les soldes, la réserve et le journal ; les erreurs n'altèrent pas l'historique.
- PostgreSQL `supabase/postgres:17.6.1.136` jetable : deux vendeurs (quatre courses), même copie sur deux demandes, annulation/vente dans les deux ordres, courses avec les enchères et offres d'échange dans les deux ordres, création répétée simultanée, deux jobs d'expiration et vente ayant attendu au-delà de l'échéance. Soldes, réserves, reçus, provenance et notifications sont contrôlés après chaque course. Ce test rejoint le job PostgreSQL existant de CI.
- Interface réelle montée sur `/design-system/market-requests-preview`, inaccessible en production : session d'un compte de test local authentifié, réponses RPC de la feature simulées uniquement dans ce navigateur isolé. FR/EN, choix de copie et montant net, vente, création, annulation, préférence ; largeurs 320, 375, 540, 768, 1024 et 1440 px, zoom CSS 200 %, sans débordement horizontal. Les transactions sont testées séparément sur les bases locales, pas sur la production. Le zoom du navigateur via sa barre d'outils n'est pas automatisé.
- TypeScript, ESLint ciblé, parité ICU FR/EN et contrôle des droits des fonctions. Les résultats exacts sont consignés dans la PR. La CI GitHub reste à valider par PhyesGG, sans surveillance par l'agent.
- Parcours réel `/market` et `/market/requests` avec Supabase local : navigation des quatre vues puis rechargement, visuels de cartes, auteurs Basic/Pro, lien de profil, effets de pseudo, cadres et chargement d'avatars GIF ; FR/EN à 320/375/540/768/1024/1440/1920 px et zoom CSS 200 %. Le script `tests/market-navigation.browser.mjs` utilise une session locale authentifiée et des données préparées ; il n'effectue aucune vente.
- La projection des auteurs est testée en base : identité Basic, droits Pro actifs puis expirés, conservation du GIF, refus anonyme et absence d'écriture financière lors de la lecture.

Pour reproduire le contrôle visuel, lancer Next en développement sur `127.0.0.1:3118`, connecté à un Supabase **local** avec le compte de test `marche-local@example.com` / `YokkaiLocal!2026`, `NEXT_PUBLIC_I18N_ENABLED=true` et `MAINTENANCE_MODE=false`, puis :

```sh
npm exec --package=@playwright/cli@0.1.25 -- playwright-cli -s=requests open http://127.0.0.1:3118/design-system/market-requests-preview --browser=chrome
npm exec --package=@playwright/cli@0.1.25 -- playwright-cli -s=requests run-code --filename=tests/market-requests.browser.mjs
```

Les captures sont enregistrées dans `.playwright-cli/`. Le test de concurrence exige `TEST_POSTGRES_CONTAINER` désignant le conteneur local jetable ; il vérifie l'image et crée une base dédiée sans utiliser de configuration de production.
