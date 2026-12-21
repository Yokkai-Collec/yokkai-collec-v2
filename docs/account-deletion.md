# Suppression de compte côté serveur

Les paramètres proposent la confirmation en retapant son pseudo. L’action serveur
vérifie la signature du JWT avec Supabase, l’identité encore active et une
authentification de moins de cinq minutes (`auth_time`, ou AMR signé password,
magiclink/otp ou OAuth si auth_time manque). `iat` seul ne suffit jamais ; une
preuve absente, invalide ou ancienne exige une reconnexion. L’UUID provient
uniquement de la session vérifiée, sans accepter un UUID du navigateur.

La clé `SUPABASE_SECRET_KEY` (ou `SUPABASE_SERVICE_ROLE_KEY`) reste exclusivement
dans l'environnement serveur. Ne jamais la préfixer `NEXT_PUBLIC_`, la journaliser
ou la transmettre au navigateur.

Le service procède dans cet ordre :

1. Enregistrer et valider le journal UUID/date dans une transaction distincte.
   Cette clôture attend les écritures en cours et interdit les nouvelles écritures
   du joueur et les références à ce joueur, y compris avec un ancien JWT valide.
2. Annuler ses ventes actives et rembourser les meilleurs enchérisseurs ; retirer
   ses mises gagnantes sur les ventes des autres, qui continuent au prix initial.
   Une vente finissant dans moins de trois minutes reçoit au moins cinq minutes.
3. Annuler les échanges en attente, effacer les données personnelles et détacher
   les identités des historiques. Les cartes conservées dans l'historique sont
   des instantanés du catalogue, sans images personnalisées.
4. Effacer les avatars via l'API Storage, puis l'identité, les sessions et les
   identités OAuth via `auth.admin.deleteUser(uuid, false)`.

Les deux RPC SQL sont exécutables uniquement par `service_role`. Elles ne
suppriment directement aucune ligne d'Auth ou de Storage. Le journal survit à
l'effacement et reste accessible au seul service ; son UUID reste une donnée
personnelle nécessaire à la réapplication des effacements après restauration.

Un échec conserve le journal et bloque les anciennes sessions. Une reprise par
le service avec le même UUID est idempotente : aucun double remboursement,
les avatars peuvent être retirés à nouveau et une identité déjà absente est
acceptée. Les autres erreurs Auth restent bloquantes. Aucun retry automatique.
Un objet appartenant au joueur dans un bucket autre que `avatars` exige une
revue administrative avant l'effacement : les ressources globales ne sont
jamais supprimées automatiquement.

Déploiement : les migrations de fondation et de suppression serveur doivent être
appliquées via `scripts/deploy-migrations.sh` avant d’activer cette interface.
Configurer la clé privée dans l’environnement serveur de l’application (jamais
dans une variable `NEXT_PUBLIC_`). Le bouton ne peut pas supprimer de compte sans
cette configuration ; aucun secret ne doit être envoyé dans une conversation.
Après succès, l’action déconnecte, efface les cookies Auth et redirige vers la
page publique `/account-deleted`.

## Reprendre une demande interrompue

Le serveur écrit `account_deletion_failed` avec l’étape et, si disponibles, un statut HTTP et un code autorisé. Les étapes sont CONFIG, SELF_REQUEST, START, PREPARATION, BILLING_REQUIRED, BILLING, STORAGE_MANIFEST, STORAGE, AUTH et AUTH_VERIFICATION. Si la réponse Auth est perdue, une lecture qui confirme `user_not_found` suffit. Le serveur écrit alors `account_deletion_verified_after_auth_error` sans renvoyer la suppression.

Après la migration `20261221180000_pending_self_deletion.sql`, rechercher les demandes éligibles dans une console SQL privée avec les droits du service. Les UUID doivent rester confidentiels.

```sql
select user_id, deleted_at
from public.account_deletion_log
where public.pending_self_deletion(user_id) is not null
order by deleted_at;
```

La fonction exige une demande personnelle déjà inscrite depuis au moins 15 minutes et une identité Auth encore présente. Une sanction, une demande sans origine prouvée ou une suppression terminée ne suffit pas. Vérifier le dossier et l’absence d’opération en cours. Un seul opérateur par compte.

Depuis le dépôt sur un poste d’administration privé, utiliser Node 22.15+ avec les dépendances installées, `NEXT_PUBLIC_SUPABASE_URL` du projet, sa clé privée de service et la configuration de facturation correspondante. Éviter les terminaux enregistrés et l’historique partagé.

1. Lancer `node scripts/resume-account-deletion.mjs <uuid>` pour le diagnostic en lecture seule. Seul `DRY_RUN_ELIGIBLE` signale une reprise possible.
2. Après validation, lancer `node scripts/resume-account-deletion.mjs <uuid> --apply`. Vérifier le projet et la date avant de recopier la confirmation interactive. La commande revérifie la même demande, passe par les contrôles de facturation, de stockage et de suppression Auth habituels, puis vérifie la disparition de l’identité.
3. Attendre `REMOVAL_VERIFIED`. En cas d’erreur, vérifier l’étape et refaire le diagnostic avant toute nouvelle décision. `NO_ELIGIBLE_REQUEST` signifie qu’aucune reprise n’est permise. Ne jamais automatiser cette commande ni relancer une suppression depuis le formulaire du joueur.
