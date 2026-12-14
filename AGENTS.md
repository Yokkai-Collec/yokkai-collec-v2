# Yokkai Collec’

[Guide de collaboration](docs/COLLABORATION.md).

## Git, PR et CI

- Commencer par `git status` et `git fetch origin`. Créer les nouvelles branches `<initiales>/<description>` depuis `origin/master`. Réutiliser la branche de la PR quand la tâche concerne une PR existante.
- Ouvrir ou mettre à jour une PR pour chaque tâche. Regrouper les pushes et communiquer le lien de la PR. Ne jamais pousser sur `master`. En fonctionnement normal, la CI GitHub Actions doit être verte avant toute migration VPS liée à une PR. Aucune PR mergée sans CI GitHub Actions verte sur la branche à jour avec origin/master. Si la facturation bloque le démarrage des jobs, la [CI locale complète](docs/verification-locale.md#ci-locale-obligatoire-en-cas-de-blocage-de-facturation) doit réussir avant ces deux opérations.
- Conserver les hooks Git. Si nécessaire, activer les hooks avec `npm run setup`. Le hook pre-commit formate les fichiers indexés. Ne jamais le contourner avec `--no-verify`.
- Exécuter des vérifications ciblées en local. En dehors du blocage de facturation confirmé, les agents se limitent aux vérifications locales ciblées. Garder les triggers de CI actifs sauf accord explicite de PhyesGG. Après le push, PhyesGG surveille les runs. Consulter la CI ou ses logs uniquement à sa demande.
- Ne pas affaiblir les tests. Signaler toute modification d’une assertion qui protège une décision produit dans la PR et obtenir la validation de PhyesGG.
- Dans la PR, résumer les contrôles passés ou les causes d’échec. Lister les migrations et préciser leur état sur le VPS. Consulter le [processus de migration](docs/COLLABORATION.md#6-migrations-supabase) avant toute intervention en production.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Instructions par tâche

- Interface et traductions : textes joueur via les catalogues en/fr et contrôle responsive. Voir [langue du produit](docs/COLLABORATION.md#langue-du-produit--anglais-source--français) et [vérifications web](docs/COLLABORATION.md#responsive-obligatoire-pour-les-interfaces-web). PR, commits et documentation interne peuvent être en français.
- Nouvel événement à packs : reprendre le [modèle Sunset](docs/modele-evenement-packs.md).
- Tests navigateur : utiliser le skill `$playwright-cli` selon les [instructions de vérification](docs/verification-locale.md#tests-navigateur).
- Architecture : utiliser Graphify à la demande ou pour une recherche d’architecture si le graphe local et le CLI sont disponibles. Voir [Graphify](docs/COLLABORATION.md#graphify).
