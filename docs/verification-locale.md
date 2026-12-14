# Vérification locale

`npm run verify` reste disponible pour un lancement manuel facultatif par un développeur. La surveillance de la CI par les agents suit [AGENTS.md](../AGENTS.md). La CI GitHub Actions reste obligatoire en fonctionnement normal.

Hors blocage de facturation, un échec local du téléchargement des polices Google pour cause réseau ne bloque ni le push ni l'ouverture de la PR. Exécuter les contrôles disponibles (formatage, lint, TypeScript, tests unitaires et hook pre-push), mentionner la limitation réseau dans la PR et attendre la CI GitHub Actions verte avant de déclarer la PR prête à merger.

La commande exécute audit prod (high), lint, TypeScript, format, tous les tests suivis par Git, build production, contrôle des routes design-system, puis le test existant de rejeu complet des migrations sur base vierge avec droits Supabase par défaut, SECURITY DEFINER et unicité des numéros. Le test de migration-security est exécuté une fois dans sa phase dédiée, sans être doublé dans la suite complète. Les fichiers locaux non suivis ne sont ni exécutés ni modifiés.

Le build reçoit uniquement une configuration publique factice, sans session joueur. Sur Windows, Next.js utilise Webpack pour le build de production (la version installée de Turbopack a un problème local de chargement des polices) ; sur Linux, le build habituel reste utilisé. Aucun fichier de police ou de configuration produit n’est changé.

Si Docker local répond, le script existant crée un conteneur PostgreSQL17.6.1.136 jetable sans port exposé et y rejoue toutes les migrations sous postgres NOSUPERUSER, puis exécute les50 surenchères croisées et les tests de clôture des écritures lors d’une suppression. Il retire seulement ce conteneur à la fin. Docker distant est refusé. Si Docker est absent/inaccessible : avertissement explicite « PostgreSQL17 et concurrence NON EXECUTES » et résumé « OK AVEC AVERTISSEMENT DOCKER » ; le test n’est jamais annoncé réussi. Avec Docker disponible, toute erreur échoue le verify.

Le hook pre-push bloque uniquement les pushes directs sur master : il ne lance ni verify:quick ni aucune suite de tests. Le pre-commit conserve uniquement le formatage.

Les scripts `npm run ci`, `npm run ci:db`, `npm run verify` et `npm run verify:quick` restent disponibles pour un lancement manuel hors procédure de secours. GitHub Actions exécute automatiquement ci.yml pour les PR vers master et les pushes sur master ; workflow_dispatch reste disponible.

## CI locale obligatoire en cas de blocage de facturation

1. Confirmer que GitHub signale un blocage de facturation (paiement ou quota) qui empêche les jobs Actions de démarrer. Un échec de test ou un job simplement en attente ne déclenche pas cette procédure.
2. Mettre la branche à jour avec `origin/master` et valider le commit exact à fusionner depuis un checkout propre. Installer les dépendances avec Node.js 22 et `npm ci`, puis lancer `npm run ci` en mode complet. Exécuter le filtre `scripts/ci-sql-changes.mjs` comme dans le workflow de PR (`GITHUB_EVENT_NAME=pull_request`, `BASE_SHA`, `HEAD_SHA` et `GITHUB_OUTPUT`).
3. Après le build, exécuter `node tests/auth-overflow.browser.mjs` avec Chrome (`CHROME_PATH` si nécessaire). Si le filtre renvoie `sql=true`, exécuter tous les tests PostgreSQL 17 du [workflow CI](../.github/workflows/ci.yml). Docker indisponible bloque alors la validation. Reprendre la configuration du service PostgreSQL dans un conteneur local jetable, renseigner `TEST_POSTGRES_CONTAINER` avec son identifiant, puis supprimer le conteneur après les tests. Vérifier la couverture des jobs du workflow au commit testé et exécuter tout autre contrôle manquant.
4. Consigner dans la PR le motif GitHub, le SHA testé, le SHA d’`origin/master` et le résultat des contrôles. Tout échec ou contrôle omis bloque migration et fusion. Rejouer la validation si le commit ou la base change.
5. Une fois les contrôles réussis, appliquer les migrations requises selon le [processus VPS](COLLABORATION.md#6-migrations-supabase), puis fusionner via la PR. Dès le rétablissement de GitHub Actions, revenir à la CI GitHub obligatoire.

## Tests navigateur

Utiliser `$playwright-cli` pour ouvrir l’application locale et vérifier un parcours ou une mise en page. Le skill est distribué avec le dépôt. Il provient du [dépôt officiel Microsoft](https://github.com/microsoft/playwright-cli/tree/bca79d3697a752a0b7fbfaeb09bcff18b9dab0a2/skills/playwright-cli) et comprend sa licence Apache 2.0.

Le skill s’appuie sur la [CLI Playwright](https://playwright.dev/agent-cli/installation). Vérifier que `playwright-cli --help` fonctionne. Sans installation globale, utiliser `npm exec --package=@playwright/cli@0.1.25 -- playwright-cli --help`. Ouvrir l’URL locale du worktree, préférer les snapshots ciblés et prendre une capture quand le rendu visuel est en jeu. Les tests de parcours avec des données doivent viser Supabase local.
