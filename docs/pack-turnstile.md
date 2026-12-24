# Vérification des ouvertures de packs

La migration crée une politique **désactivée par défaut**. Elle n’installe aucun détecteur et n’envoie aucun message. Le contrôle utilise les priorités privées de la PR #309. Les notifications Discord sont indépendantes de la vérification.

## Préparer l’activation

1. Appliquer la #309 avant la #311. Vérifier en environnement de test que la tâche `anticheat-pack-sync` alimente `public.pack_review_priorities` avec des comptes fictifs, y compris avec Discord désactivé. En l’absence de cette table ou de priorités récentes, le contrôle ne demande aucune vérification.
2. Créer un widget Turnstile dédié aux packs, en mode géré, restreint au domaine de l’application. Conserver le widget de connexion séparé. Vérifier que les visiteurs arrivent sur l’origine HTTPS exacte de `NEXT_PUBLIC_SITE_URL`, y compris depuis les éventuels alias.
3. Configurer `PACK_TURNSTILE_SITE_KEY` et `PACK_TURNSTILE_SECRET_KEY` côté serveur, ainsi que la clé serveur Supabase existante (`SUPABASE_SECRET_KEY` ou `SUPABASE_SERVICE_ROLE_KEY`). Seule la clé publique du widget est renvoyée au navigateur.
4. Déployer la migration et l’application en environnement de test. Vérifier que le site peut joindre Siteverify et charger le widget. Activer dans cet environnement et tester avec un compte dédié signalé, puis un compte sans alerte. Contrôler une annulation, un échec et une réussite avec un lot ×10. Vérifier le stock et la pity à chaque étape. Un test simulé ne valide pas les clés réelles.
5. Pour une activation autorisée, exécuter avec un rôle d’administration de la base la commande suivante.

```sql
update public.pack_verification_policy set enabled = true where singleton;
```

## Fonctionnement

La base lit la priorité maximale observée pour le joueur au cours des dernières 24 heures. Le détecteur actualise les priorités toutes les 15 minutes. Une hausse enregistrée, même dans la même catégorie sans nouvelle notification Discord, interrompt le délai dès l’ouverture suivante. Les exemptions anti-cheat restent applicables. Un partage de réseau seul ne déclenche rien. En dessous de 60, aucun widget ne se charge.

Le serveur vérifie la session, l’origine, le domaine renvoyé par Cloudflare, l’action et l’identifiant unique du défi. Le joueur a 90 secondes après validation pour relancer lui-même l’ouverture dans la même session pour le même type de pack. Le serveur consomme l’autorisation dans la transaction du tirage, y compris pour un lot. Une erreur de tirage annule cette consommation. Aucune sanction automatique.

| Score de revue | Après une ouverture validée                     |
| -------------- | ----------------------------------------------- |
| 60 à 74        | Nouvelle vérification après 50 à 70 minutes     |
| 75 à 89        | Nouvelle vérification après 15 à 25 minutes     |
| 90 à 100       | Nouvelle vérification à chaque ouverture ou lot |

Ces délais valent pour toute la session tant que le score n’augmente pas. Les tentatives de création de défi sont espacées de cinq secondes par compte.

## Arrêt

Si le fournisseur ou la configuration est indisponible, les ouvertures soumises au contrôle restent en attente. Désactiver le contrôle avant un retour à une version antérieure ou le retrait des clés.

```sql
update public.pack_verification_policy set enabled = false where singleton;
```

Les contrôles habituels des stocks, des droits et des bannissements restent actifs. Ne jamais journaliser les jetons ou les clés secrètes.
