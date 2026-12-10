# Objectif du sapin de Noël : audit des Karas actifs

Relevé de production du 10 décembre 2026 à 16 h 21 (Europe/Paris), avant l'ouverture à 20 h. Recommandation : conserver l'objectif de **250 000 Karas**. Il représente 9,8 % des soldes des joueurs vus sur sept jours et reste finançable sur quinze jours. Son atteinte dépend surtout du nombre de donateurs et de leur volonté de contribuer.

## Méthode et périmètre

Lectures SSH sur l'hôte applicatif actif, conteneur PostgreSQL `supabase-db-gawq4yyxiise96wens0dt1ex`. Application observée au commit `8c68103296d3622b850291bf954490ab459260d6`. Requêtes en transactions explicitement READ ONLY, avec délai maximal de 30 secondes pour les agrégations. Aucun solde ni paramètre de production modifié. Les résultats publiés sont agrégés, sans identifiant ni pseudo joueur.

Un joueur actif est un compte dont `user_profiles.last_seen_at` appartient à la fenêtre glissante considérée ; les comptes supprimés ou actuellement bannis sont exclus. « Vu sur 24 h » ne signifie pas « se connecte tous les jours ». La régularité est estimée séparément avec les dates d'ouverture de Regular Packs. Les cohortes se recouvrent et ne doivent pas être additionnées.

Les soldes sont les Karas actuellement dans les portefeuilles, pas le prix de revente estimé des cartes. Les actifs sur sept jours ont aussi 6 002 Karas engagés dans des enchères actives, exclus des soldes ci-dessous, et aucun Kara en retenue d'échange anti-triche. Pas de reconstitution de l'ensemble des flux monétaires : les missions et quelques crédits disposant de reçus sont mesurés séparément.

## Soldes observés

| Présence récente | Joueurs | Karas en portefeuille | Médiane | Moyenne | Discord validé | Karas des comptes Discord validés |
| ---------------- | ------: | --------------------: | ------: | ------: | -------------: | --------------------------------: |
| 24 heures        |     152 |             2 137 611 |   9 805 |  14 063 |             44 |                           975 068 |
| 7 jours          |     217 |             2 548 312 |   6 528 |  11 743 |             54 |                         1 095 183 |
| 30 jours         |     375 |             2 823 809 |   1 518 |   7 530 |             66 |                         1 133 124 |

Sur sept jours, le premier quartile est à 1 250 Karas, le troisième à 15 827 et le 90e percentile à environ 26 561. Les dix soldes les plus élevés détiennent 683 046 Karas (26,8 %), les trente premiers 1 276 418 (50,1 %). L'objectif ne doit donc pas être jugé seulement sur la moyenne.

Parmi les 217 actifs hebdomadaires, 189 ont au moins 250 Karas, 170 au moins 1 000, et 121 au moins 5 000. Sur 24 h, ces effectifs sont respectivement 144, 135 et 101.

## Participation et effort demandé

L'objectif est confirmé en base à 250 000, avec une progression initiale de zéro.

| Donateurs participant au financement | Contribution moyenne pour atteindre 100 % |
| ------------------------------------ | ----------------------------------------: |
| 217 (tous les actifs sur 7 jours)    |                               1 152 Karas |
| 152 (tous les actifs sur 24 h)       |                               1 645 Karas |
| 120                                  |                               2 083 Karas |
| 100                                  |                               2 500 Karas |
| 54                                   |                               4 630 Karas |
| 50                                   |                               5 000 Karas |

Ce sont des répartitions hypothétiques, pas des prévisions. Avec 100 donateurs à 2 500 Karas, la moyenne demandée vaut environ 38 % du solde médian hebdomadaire ; les contributions ne seront vraisemblablement pas égales.

Sur les sept dernières journées glissantes, 208 des actifs hebdomadaires ont ouvert au moins un Regular Pack, 163 l'ont fait sur au moins trois dates, 135 sur au moins cinq et 120 sur au moins sept. Une fenêtre glissante peut toucher huit dates civiles : le dernier effectif est un indicateur de régularité, pas une preuve de sept connexions consécutives.

Discord n'est pas nécessaire pour donner ; il intervient dans l'attribution des récompenses garanties. Seulement 54 actifs hebdomadaires disposent déjà du reçu de vérification Discord (24,9 %). Leurs soldes cumulés suffisent à financer le sapin, mais l'objectif absorbe alors 22,8 % de leur richesse actuelle. Si seulement une cinquantaine de joueurs veut participer, l'effort devient sensiblement plus élevé ; faciliter la vérification Discord peut améliorer la participation sans baisser l'objectif.

## Budget complet de Noël

Le tarif serveur est confirmé à 150 Karas par booster, avec au maximum trois achats par journée et quinze journées : **6 750 Karas** pour les 45 boosters payants. Le calendrier donne **1 500 Karas** au total, confirmé par `christmas_advent_rewards()`. Le budget net maximal des boosters est donc 5 250 Karas pour un joueur qui récupère ces deux cadeaux. Les packs gratuits peuvent réduire le besoin d'acheter ; le plafond n'est pas une dépense obligatoire.

Sur l'ensemble des actifs hebdomadaires, la somme des soldes excédant 6 750 Karas est de 1 608 827 Karas. En tenant compte d'un futur calendrier entièrement récupéré, la somme des excédents au-dessus de 5 250 est de 1 776 369. Ces capacités théoriques sont concentrées chez les joueurs les plus aisés : elles ne garantissent pas que chaque joueur puisse acheter tous ses boosters et contribuer. Elles ne réservent rien pour le marché, la boutique ou d'autres dépenses.

Exemple : tous les boosters payants, le calendrier récupéré et un don de 2 500 Karas coûtent net 7 750 Karas. Cela dépasse le solde médian hebdomadaire de 6 528 mais reste inférieur au solde médian des comptes vus sur 24 h (9 805), avant les gains futurs. L'événement doit rester présenté comme un financement collectif avec dons libres, sans montant individuel obligatoire.

## Récompenses récentes mesurables

Pour les comptes de la cohorte active sur sept jours, reçus datés sur les sept derniers jours :

| Source                             | Karas crédités | Bénéficiaires distincts |
| ---------------------------------- | -------------: | ----------------------: |
| Missions (`user_milestone_claims`) |        188 619 |                     173 |
| Compléments de succès              |          2 700 |                       3 |
| Événement de parrainage            |          3 950 |                       2 |

Les bénéficiaires de ces lignes peuvent se recouper. Les seules missions représentent environ 26 946 Karas par jour pour ce groupe. À cadence identique, cela donnerait environ 404 184 Karas sur quinze jours ; c'est un scénario, pas un revenu garanti. Le calendrier pourrait créditer au maximum 325 500 Karas si les 217 joueurs récupéraient tous les 1 500 Karas. La participation, les fenêtres de récupération et les autres dépenses peuvent réduire fortement l'argent réellement donné.

Les crédits de succès historiques, cadeaux et destructions de cartes ne sont pas tous inclus. Les ventes et échanges entre joueurs redistribuent la monnaie ; ils ne sont pas assimilés ici à de nouveaux Karas créés. Les sorties de monnaie hors sapin n'ont pas été exhaustivement auditées : aucun taux d'inflation ni solde net de création n'est déduit de ces seuls reçus.

## Décision proposée

**Garder 250 000 Karas au lancement.** C'est un objectif collectif raisonnable, correspondant à 9,8 % des portefeuilles actifs sur sept jours, ou environ 16 667 Karas par jour sur quinze jours. Le groupe régulier et les gains de missions donnent une capacité suffisante, sans que cela prouve la volonté de donner.

Ne pas l'augmenter avant d'observer les premiers dons : la concentration des soldes et les 54 validations Discord limitent l'intérêt d'une estimation fondée uniquement sur la masse totale. Une baisse immédiate n'est pas justifiée par les soldes observés non plus.

À titre de repère de rythme seulement, 20 % au bout de trois jours et 47 % au bout de sept jours correspondent à une progression linéaire ; les dons peuvent arriver par vagues, notamment avec les cadeaux du calendrier. Si la progression reste faible, distinguer manque de visibilité, difficulté Discord, faible nombre de donateurs et manque de Karas avant de modifier le prix ou l'objectif. Aucun changement de l'objectif n'est inclus dans cette PR.
