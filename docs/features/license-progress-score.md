# Classement des licences

## Score v3 avec Prestige

La migration `20261220184633_license_prestige_score.sql` ajoute au score des cartes un bonus par classeur complet. Seul le palier actif le plus élevé compte. Prestige rapporte 3 points par carte obligatoire distincte, plafonnés à 15 points dès 5 cartes. La réponse expose ce taux dans `prestigePerCard` et le plafond dans `prestigeWeights[0]`. Élite vaut 50 points et Master 150, même avant le choix de la carte Diamant. Le passage d’Élite à Master augmente donc le score de 100 points. Le bonus est suspendu si une carte obligatoire manque et revient dès que le classeur est complet.

Le calcul précède le classement global, les filtres et la pagination. Les points des cartes restent en cache séparément. Le classement d’une licence précise reste exprimé en pourcentage. Le barème du PowerRanking est indépendant.

L’accueil et la page Licences lisent `global:progress-score` avec `scoreVersion=3`. La réponse indique les montants dans `prestigeWeights` et les nombres de classeurs dans `prestigeCounts`, dans l’ordre Prestige, Élite, Master. Le total `completionScore` inclut déjà `prestigeBonus`. L’historique repart avec la clé `licenses:progress-score:v3` pour éviter de comparer deux barèmes différents. Le suffixe `:legacy` reste disponible.

## Historique de la version 2

Le score v2 additionne la rareté de chaque carte distincte du catalogue actuellement possédée, même si aucun de ses classeurs n’est terminé. Pondération conservée : C = 1, R = 2, SR = 4, SSR = 8, LR = 15.

Une carte partagée entre plusieurs licences compte une fois. Les exemplaires supplémentaires, Shiny et Infinity n’ajoutent aucun bonus. Perdre une carte retire seulement ses points ; ajouter une nouvelle carte au catalogue ne retire pas les points déjà collectés. Le nombre de licences entièrement terminées reste une seconde mesure et départage les scores égaux. Si ces deux valeurs sont égales, le rang est partagé.

Le Home et la page Licences utilisent `global:progress-score` (suffixe `:legacy` si les classeurs stables sont désactivés). Le JSON conserve `metric=completion-score` et expose `scoreVersion=2` pour compatibilité d’affichage. Le mode v1 `global:completion-score` et tous ses tests SQL restent inchangés.

L’historique v2 utilise `licenses:progress-score:v2`, séparé des formules précédentes. Le premier relevé démarre le suivi : aucune flèche ne compare deux formules différentes. Les règles de confidentialité, les blocages, les gardes de compte et les limites de pagination sont inchangés.

Migration `20261031020000_license_progress_score.sql` : appliquée et enregistrée uniquement sur Supabase local, **pas appliquée sur le VPS**. Aucune nouvelle signature ou permission SQL. Sauvegarde locale de la fonction avant application. Le retour arrière `docs/rollback/license-progress-score.sql` a été vérifié en transaction annulée ; restaurer l’application précédente avant ce rollback, qui conserve les observations.

Validation : nouveau test SQL des classeurs incomplets, cinq raretés, alias, copies/variantes, départage, perte de carte, changement de catalogue, confidentialité, pagination, amis, mode legacy, historique séparé et droits. Test v1 conservé et passé. Test de sécurité de toutes les migrations passé.

Modification de test produit validée par Walid dans la conversation : seules les deux clés attendues dans `tests/home-ranking-carousel-data.test.mjs` deviennent `global:progress-score` et `global:progress-score:legacy`. Aucune assertion supprimée ou assouplie. À signaler explicitement dans la description de la PR #15.

Sur le compte local abdou : 135 cartes distinctes, 845 points v2 contre 10 points v1, deux licences terminées. Aucun déploiement demandé.
