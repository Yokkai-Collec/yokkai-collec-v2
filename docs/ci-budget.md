# CI GitHub Actions — réactivation du 14/10/2026

## Adaptation au dépôt privé — 10/12/2026

Le dépôt est désormais privé. Le runner standard `ubuntu-latest` dispose de
2 CPU et 8 Go de mémoire, contre 4 CPU et 16 Go pour un dépôt public
([référence GitHub](https://docs.github.com/en/actions/reference/runners/github-hosted-runners)).
Le job principal du run 48579934887 a atteint sa limite de 30 minutes pendant
les tests, qui continuaient à produire des résultats réussis jusqu'à l'arrêt.

`npm test` fixe la concurrence à deux fichiers de tests. La CI répartit le même
glob complet `tests/*.test.mjs` sur quatre runners via le partitionnement natif
de Node (`--test-shard=1/4` à `4/4`), avec deux fichiers à la fois sur chaque
runner. Chaque lot dispose de 30 minutes. Aucun test, aucune assertion métier
ni aucun rejeu de migration n'est supprimé ou remplacé par un résultat en cache.
`fail-fast: false` permet de terminer les quatre lots même si l'un échoue.

Le contrôle requis `checks` attend les quatre lots et vérifie explicitement
leur succès : un lot en échec ne peut pas produire un contrôle requis vert
simplement parce que le job a été ignoré. Ce job conserve lint, TypeScript,
format, build et vérifications navigateur, avec un plafond de 30 minutes.
Les contrôles PostgreSQL17 et de sécurité des migrations restent actifs.
Les deux plafonds successifs sont des limites de sécurité, pas une durée cible.

La latence devrait baisser grâce aux quatre machines indépendantes. Les lots
peuvent avoir des durées différentes : Node répartit les fichiers, pas leur
coût mesuré. Les installations répétées peuvent augmenter les minutes runner
facturées ; aucun gain de coût ni facteur d'accélération exact n'est revendiqué.
La durée et le coût effectifs restent à mesurer sur le premier run complet.

La CI automatique reste active pour les Pull Requests ciblant `master` et les
pushes sur `master`. Le lancement manuel reste disponible avec `workflow_dispatch`.

Les contrôles locaux complets sont facultatifs. Aucune PR mergée sans CI GitHub Actions verte sur la branche à jour avec origin/master. Le hook pre-push bloque uniquement les pushes directs sur master.

## Budget historique — 12/10/2026

## Changements

- Concurrency et `cancel-in-progress: true` étaient déjà présents : conservés, testés. Les nouveaux pushes d’une même PR annulent l’exécution précédente.
- Cache npm via setup-node était déjà actif sur les quatre jobs : conservé.
- Le job checks calcule le diff complet base…head de la PR (pas seulement le dernier commit). PostgreSQL17 et les50 surenchères concurrentes ne démarrent que pour migrations, scripts ou tests SQL ; chaque push master les exécute toujours.
- Les tests SQL sont reconnus par les chemins -db, postgres17, migration-security, SECURITY DEFINER, drop-rates, fichiers .sql, et les sources utilisant replayMigrations/bootstrapSQL/PGlite. Pour une suppression, le contenu est lu depuis la base Git. Un diff impossible ou des SHA invalides font échouer le contrôle ; aucune désactivation silencieuse.
- `.next/cache` est persisté avec une clé OS/Node22/lockfile/sources et repli sur la même version de dépendances. Cache de compilation uniquement, pas de remplacement du build ni des tests.

Le filtre est exécuté dans checks : aucun cinquième runner facturé. PostgreSQL17 dépend donc de checks et attend sa fin ; il tourne sur master même si checks échoue (sauf annulation du run), et sur une PR SQL dont le filtre a réussi. Compromis : jusqu’à88 secondes de latence supplémentaire, pas de hausse du temps runner PostgreSQL lui-même. Lint, tsc, format, tous les tests, audit prod, rejeu PGlite et build restent inchangés.

## Estimation des minutes consommées

Référence verte : run38173772862, 11/10/2026, durées GitHub started_at/completed_at. Les minutes facturées sont arrondies par job ; elles ne sont pas le temps mural du workflow parallèle.

| Job                      | Durée observée | Minutes arrondies |
| ------------------------ | -------------- | ----------------- |
| Audit prod               | 30 s           | 1                 |
| PostgreSQL17/concurrence | 88 s           | 2                 |
| checks                   | 458 s          | 8                 |
| migration-security       | 35 s           | 1                 |
| Total                    | 611 s runner   | 12                |

| Cas                                   | Avant  | Après estimé |
| ------------------------------------- | ------ | ------------ |
| PR uniquement front/docs/tests client | 12 min | 10–11 min    |
| PR SQL/scripts                        | 12 min | 12–13 min    |
| Push master                           | 12 min | 12–13 min    |

La fourchette tient compte du fetch de l’historique, de la restauration/sauvegarde du cache et de l’arrondi. Le cache Next pourrait économiser environ0–15 secondes sur le build de33 secondes, pas plusieurs minutes ; aucune économie supplémentaire revendiquée pour npm/concurrency déjà en place. À mesurer après rétablissement de la CI. Exemple10 PR front +10 merges master :240 minutes avant, environ220–240 après selon caches et arrondis. Tests de filtre verts localement, CI indisponible : ne pas merger avant CI verte.

Références : [Next.js CI Build Caching](https://nextjs.org/docs/pages/guides/ci-build-caching), [GitHub workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax).
