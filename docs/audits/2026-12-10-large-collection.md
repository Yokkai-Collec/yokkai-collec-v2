# Collection et classeurs : test de 100 000 exemplaires

Mesures locales du 10 décembre 2026 pour la PR #220. Aucune carte de production utilisée ou détruite.

## Données et protocole

Base isolée `binder_scale_220` dans Supabase Docker local, PostgreSQL 17.6.1.167. Rejeu des migrations, compte synthétique, 1 000 cartes de catalogue et 100 exemplaires de chacune, solde initial de 100 Karas. Les 100 000 exemplaires ont une valeur de destruction de 1 Kara. Ce scénario ne mesure pas 100 000 illustrations différentes, ni la charge concurrente de production.

`scripts/benchmark-large-collection.mjs --setup` crée la base sans écraser une base existante. `--atomic` mesure une transaction, force les contraintes différées, vérifie les compteurs puis annule la transaction. La variable `TEST_POSTGRES_CONTAINER` est obligatoire ; les contextes Docker distants sont refusés.

## Résultats

| Contrôle                                                        | Mesure locale                                   |
| --------------------------------------------------------------- | ----------------------------------------------- |
| Lecture compacte SQL de la sélection                            | 2,64 s ; réponse de 13 416 905 octets           |
| Ancienne suppression par 50 lots de 2 000                       | 12,76 s                                         |
| Nouvelle transaction SQL unique, contraintes différées incluses | 5,54 s                                          |
| Vraie lecture HTTP par PostgREST local                          | 2,95 s ; 100 000 exemplaires                    |
| Vraie suppression HTTP par PostgREST local                      | 5,23 s ; requête de 3 900 025 octets ; HTTP 200 |

Après la confirmation HTTP : zéro exemplaire restant, solde de 100 100 Karas, 100 000 lignes de provenance de retrait, zéro contrôle de bannière restant. Ce test a réellement validé le COMMIT sur la base synthétique. Le conteneur PostgREST jetable a été retiré ensuite. Aucun proxy public ni VPS n'a été testé avec cette charge.

Dans Chrome, application Next en développement et réponse compacte réelle injectée par interception réseau : sélection en 2,32 s, ouverture du récapitulatif en 499 ms, 60 visuels montés, 40 sur la dernière page, retrait individuel en 912 ms. Ces durées excluent PostgreSQL et le réseau réel et varient avec la charge du poste. La tâche principale la plus longue a duré 258 ms ; le test ne permet pas de promettre une absence totale de saccades sur tout appareil. Le parcours de confirmation a envoyé exactement une requête contenant 99 998 UUID distincts après deux retraits ; sa réponse était simulée pour ne pas détruire les données de l'application locale.

## Choix retenus et protections

- Une seule transaction de destruction : suppression, montant crédité et journal sont validés ensemble. Pas de traitement en arrière-plan ni de relance automatique d'une mutation.
- L'ancienne RPC reste limitée à 2 000 cartes ; la nouvelle RPC autorise jusqu'à 100 000. Elle reprend les gardes d'appartenance, de verrouillage, d'enchères et d'état du compte de la fonction actuelle.
- Les écritures du journal sont groupées, avec toujours une ligne par exemplaire. Les transferts de propriétaire conservent leur déclencheur.
- Le nettoyage de bannière reste différé jusqu'à la fin de transaction, y compris si un exemplaire de remplacement est acquis dans la même transaction.
- Les sélections lisent une réponse compacte ; le récapitulatif est paginé par 60 exemplaires, sans modifier la sélection totale.
- Verrouillage et déplacement utilisent des lots bornés ; un échec recharge l'état effectivement validé.

Les tests SQL couvrent l'annulation en cas d'identifiant étranger, dupliqué, verrouillé ou de dépassement de limite, le crédit exact, le journal exhaustif et le nettoyage différé des bannières. Les temps de production restent dépendants du matériel, de la concurrence, des doublons et de la connexion du joueur.
