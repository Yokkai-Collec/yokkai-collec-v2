# Collaboration — workflow à deux sur Yokkai Collec'

Deux développeurs travaillent en parallèle sur ce repo, chacun avec ses propres agents de code
(Claude Code, Codex…). Ces règles valent pour les humains **et** pour les agents.

## 0. Prérequis : installer le hook git (une fois, après le clone)

```bash
npm run setup
```

Ça active les hooks `.githooks/pre-commit` (formatage des fichiers indexés) et `.githooks/pre-push` (refus des pushes directs sur `master`). Le premier
`npm install` le fait aussi automatiquement (script `prepare`) ; `npm run setup` reste utile si
les dépendances étaient déjà installées. Vérifier :
`git config core.hooksPath` doit afficher `.githooks`.

> **GitHub Actions déclenche la CI automatiquement.** Une Pull Request
> vers `master` déclenche les contrôles complets ; un push sur `master` les rejoue après le merge.
> La protection de branche doit être configurée côté GitHub pour rendre ces contrôles obligatoires.

Ne jamais utiliser `--no-verify`, pour les humains comme pour les agents. Le hook pre-commit utilise Prettier déjà installé, respecte `.prettierignore`, réindexe uniquement le contenu staged et préserve les modifications non indexées et les fichiers non suivis.

> La protection de branche (« Require a pull request before merging » et contrôles requis) est
> à conserver dans les paramètres GitHub.

Le hook pre-push et la CI sont deux garde-fous distincts : le hook local bloque un push direct sur
`master`, tandis que la CI vérifie le code d'une PR et surveille aussi les pushes sur `master`.

## 1. Jamais de commit direct sur `master`

Toute tâche part d'une branche créée depuis un `master` à jour :

```bash
git fetch origin
git checkout -b <branche> origin/master
```

On ne pousse jamais sur `master` : on y merge via Pull Request. Le hook pre-push local reste une
protection supplémentaire, même lorsque la règle GitHub est active.

## 2. Nom de branche : `<initiales>/<description-courte>`

Exemples : `wz/market-realtime`, `xx/collection-filters`.
On voit d'un coup d'œil sur GitHub qui travaille sur quoi.

## 3. Avant de commencer une tâche

```bash
git status            # rien d'inattendu en local ?
git fetch origin
git branch -r         # branches en cours de l'autre dev
gh pr list            # PR ouvertes (si le CLI GitHub est dispo)
```

Repérer si une branche ou PR ouverte touche les mêmes fichiers que la tâche prévue. En cas de
recoupement : se coordonner sur Discord avant de commencer.

## 4. Merge via Pull Request uniquement

- Jamais de merge local poussé directement sur `master`.
- Tout échec d’un contrôle CI exécuté bloque la fusion. Si la facturation empêche les jobs de démarrer, appliquer la procédure de CI locale obligatoire.
- Ouvrir la PR **dès que le travail est prêt à être relu**, pas en fin de chantier (une PR en
  draft est très bien).
- Remplir le template de PR, en particulier la liste des fichiers/zones touchées et les
  migrations.

## CI — GitHub Actions et blocage de facturation

[AGENTS.md](../AGENTS.md) définit les contrôles à lancer et qui surveille la CI. En cas de blocage de facturation confirmé, suivre la [procédure de CI locale obligatoire](verification-locale.md#ci-locale-obligatoire-en-cas-de-blocage-de-facturation). Après validation, appliquer les migrations VPS nécessaires selon la section 6, puis fusionner via la PR.

Si un contrôle GitHub requis empêche encore la fusion, seul un mainteneur habilité peut utiliser une dérogation ponctuelle limitée à cette PR. Sans dérogation disponible, attendre le rétablissement de GitHub Actions pour fusionner.

## 5. Pushes groupés

Regrouper les commits puis pousser une version relisible et ouvrir la PR en brouillon. Ne repousser ensuite que les corrections nécessaires, notamment celles de CI. Ne jamais pousser directement sur master.

## 6. Migrations Supabase

- **Une seule personne à la fois** applique des migrations sur le VPS applicatif actif
  (`62.83.37.242` au 2 novembre 2026). Vérifier l’hôte réellement utilisé par le
  conteneur applicatif avant chaque intervention ; ne pas se fier à une ancienne IP.
  Prévenir sur Discord **avant** de le faire.
- Avant d'appliquer une migration, **vérifier l'état réel** de la prod au lieu de le supposer :

  ```sql
  select version, name
  from supabase_migrations.schema_migrations
  order by version desc
  limit 20;
  ```

- Chaque PR indique les migrations qu'elle contient et si elles sont **déjà appliquées** sur le
  VPS ou non.

### Surveillance temporaire du 18 décembre 2026

La tâche anti-triche `disposable-login-20261218` se retire automatiquement le
26 décembre vers 00 h 30 UTC. Elle est facultative hors migrations. Jusqu’à
00 h 31 UTC, le contrôle accepte uniquement sa commande vérifiée par empreinte
SHA-256 sur le serveur, active chaque minute sous `postgres` dans la base
`postgres`. Tout changement ou maintien après cette échéance bloque la livraison.
Ne pas copier la commande dans le dépôt ou les journaux. En cas d’écart, vérifier
la tâche sur le VPS avant toute intervention. Aucune action à l’expiration normale.

## 7. Vérification locale

Utiliser Supabase local ou une base de test jetable pour les vérifications. Vérifier la cible avant toute commande qui écrit des données. Consulter le processus VPS ci-dessus pour une intervention sur la production. Pour les vérifications de données sans modification en production, utiliser une transaction en lecture seule.

## Graphify

Chaque worktree utilise son propre graphe local dans `graphify-out/graph.json`. Pour initialiser ou actualiser le graphe du code sans appel LLM, lancer `graphify update .` depuis la racine du worktree. Si le graphe ou le CLI manque, utiliser la recherche dans les sources. Pour une question d’architecture, utiliser `graphify query`, `graphify path` ou `graphify explain` avec une demande ciblée. Le wiki et `GRAPH_REPORT.md` servent aux revues d’ensemble.

Installer Graphify avec l’option SQL (`graphifyy[sql]`) pour inclure les migrations Supabase et les fonctions d’événement.

Le hook `post-commit` actualise le graphe en arrière-plan après un commit de code ou de SQL. Il crée le graphe au premier passage si Graphify est installé. La sortie du travail est enregistrée dans `graphify-out/refresh.log`. Utiliser `GRAPHIFY_SKIP_HOOK=1` pour ignorer ponctuellement cette mise à jour.

Suivre le skill si le développeur demande explicitement `/graphify`. Quand le CLI et le graphe sont disponibles, actualiser le graphe après une modification de code si nécessaire. Les fichiers générés restent locaux.

## Ponytail

Utiliser `$ponytail lite` pour demander explicitement un correctif ciblé ou un petit refactor. Codex ne l’active pas automatiquement. Le dépôt inclut le [skill upstream](https://github.com/DietrichGebert/ponytail/blob/ebd8654c2c627f721eb8f9c0d1bd4090a29f9e10/skills/ponytail/SKILL.md) et sa licence MIT.

## Langue du produit : anglais source + français

- Anglais source + fr dans la même PR : tout nouveau texte joueur passe par les catalogues en/fr, jamais de texte construit par concaténation. Cela inclut erreurs, états vides, textes accessibles et métadonnées.
- Les données de cartes, personnages, licences, catégories, images, raretés, Karas et noms Regular Pack / Decision Pack restent inchangés. Les données interpolées passent en paramètres ICU ; les pluriels utilisent ICU.
- Pour un reset ou une échéance (packs, missions, enchères), afficher un compte à rebours plutôt qu'une heure fixe. Jamais « heure de Paris » / « Paris time » dans un texte joueur. UTC en base, fuseau du navigateur à l'affichage, sans divergence d'hydratation.
- Les routes restent anglaises, minuscules et avec tirets ; aucun préfixe de locale. Les fonctions SQL renvoient des codes stables ; la traduction reste dans l'interface.
- Le français reste caché derrière le flag, désactivé par défaut jusqu'au merge des PR 1 et 2 et à la validation de PhyesGG. Relecture du français par PhyesGG, zone par zone.
- PR, commits et documentation interne peuvent rester en français.

## Responsive obligatoire pour les interfaces web

- Toute création ou modification de site, page ou composant doit fonctionner sur mobile, tablette et ordinateur dès son ajout. Le responsive fait partie des critères de réalisation, même sans demande explicite.
- Concevoir pour les petits écrans en premier (mobile-first), dès 320 px, puis adapter la mise en page au contenu avec les conventions et points de rupture du projet. Préférer les dimensions fluides, Flexbox/Grid et les images adaptatives aux largeurs fixes.
- Éviter tout débordement horizontal de la page, texte tronqué, chevauchement ou contenu inaccessible. Pour les tableaux ou contenus qui nécessitent un défilement horizontal, le limiter à leur conteneur sans masquer les informations utiles.
- Adapter navigation, menus, fenêtres modales, formulaires, images et grilles ; conserver des textes lisibles, des commandes accessibles au clavier et des zones tactiles suffisantes. Aucune interaction essentielle ne doit dépendre uniquement du survol.
- Vérifier les zones modifiées dans un navigateur à 320, 375, 768, 1024 et 1440 px, ainsi que les tailles intermédiaires pertinentes ; vérifier aussi le zoom à 200 %. Corriger les régressions avant de déclarer la tâche terminée. Si une vérification est impossible, indiquer explicitement ce qui reste non vérifié.
