# Démo Noël

L’aperçu utilise Supabase local. En mode développement, `NEXT_PUBLIC_CHRISTMAS_PREVIEW=true` active la démo et ses dates définies en base. Retirer la variable pour vérifier le compte à rebours et le verrou avant le 10 décembre 2026 à 20 h, heure de Paris. Le build de production utilise toujours le calendrier réel.

1. Appliquer les migrations Noël en attente dans l’ordre au Supabase de développement.
2. Appliquer `supabase/recipes/christmas_preview.sql` à la même base. La recette publie les dix éditions LR, ouvre les quinze cases dès la première visite et conserve l’avancement des joueurs lors d’une relance.
3. Démarrer l’application avec `npm run dev -- --hostname 127.0.0.1 --port 3141` et se connecter avec un compte local. Si `node_modules` est une jonction Windows, ajouter `--webpack`.

## Tester la révélation d’une LR de Noël

Avec l’UUID du compte de test dans Supabase Auth et le nom du conteneur de base local affiché par `docker ps`, exécuter cette recette depuis la racine du dépôt.

```powershell
Get-Content -Raw supabase/recipes/christmas_guaranteed_booster.sql |
  docker exec -i NOM_DU_CONTENEUR_LOCAL psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 -v player_id=UUID_DU_COMPTE_LOCAL
```

Le premier booster à ouvrir en ×1 sur `/boosters#christmas` contient deux cartes classiques et une LR de Noël. Attendre la fin de la révélation pour voir apparaître la neige, le bonnet et le houx. La recette peut être relancée après l’ouverture pour refaire le test. La garantie s’applique uniquement aux boosters crédités par cette recette locale.

## Contenu de l’événement

Les dix éditions de Noël sont LR et portent le suffixe « (Christmas) ». La sélection comprend Asta, Karina, Jon Snow, Shoto Todoroki, Shawn Frost, Erza Scarlet, Batman, Shanks, Makima et Nezuko Kamado. Les éditions font progresser le classeur Christmas et restent visibles dans les éditions événementielles de leurs licences d’origine, en dehors du calcul de progression de ces licences.

L’événement dure 15 jours. Chaque journée commence à 20 h, heure de Paris. Elle permet d’acheter jusqu’à trois boosters de Noël à 150 Karas chacun, soit 6 750 Karas pour les 45 achats possibles. Elle donne aussi un booster gratuit par compte, ou deux avec Pro. Les gratuits des journées écoulées sont crédités automatiquement lors du chargement de l’événement, selon le statut du compte au moment du crédit. Les boosters crédités restent ouvrables après la fin des achats. Le tirage donne trois cartes distinctes. Chaque booster de Noël, gratuit ou acheté, a environ 0,371 % de chance de remplacer une carte du catalogue classique par une LR de Noël. La probabilité d’obtenir au moins une LR de Noël est de 20 % avec les 60 boosters du parcours standard et d’environ 24,34 % avec les 75 du parcours Pro. Le booster du sapin a son propre tirage.

Le jour 1 offre 10 Regular Packs, le jour 5 offre 500 Karas et le jour 10 offre 1 000 Karas. Le jour 11 offre un dos de carte tiré parmi les dos de la Boutique que le joueur ne possède pas, hors dos Étoile de Noël. Si le joueur possède tous les dos admissibles, il reçoit 1 200 Karas. Le contenu des cases apparaît seulement après l’ouverture et les cadeaux déjà réclamés restent acquis. La dernière case offre un Gold Pack de cinq cartes avec une LR garantie du catalogue classique. Une fois le cadeau réclamé, le carrousel des Packs donne accès à sa réserve dédiée.

Le jour 3 offre 2 Decision Packs. Le jour 6 offre 1 booster de Noël en plus du quota d’achat. Les jours 4, 8, 13 et 14 offrent respectivement Vitre brisée, l’effet Cœur, le filtre Noir et blanc et l’effet de Noël pour les cartes LR.

Le Gold Pack et les paliers 50 %, 75 % et 100 % du sapin utilisent le reçu de vérification Discord existant. Un même identifiant Discord ne déverrouille ces cadeaux que pour un seul compte Yokkai. Les autres récompenses restent accessibles pendant l’événement. Les cartes obtenues se vendent et s’échangent comme les autres exemplaires.

L’objectif du sapin est de 250 000 Karas. Pendant l’événement, chaque compte reçoit une fois chaque récompense débloquée en consultant le sapin. Une fenêtre présente chaque cadeau à sa première découverte. À 25 %, l’effet Glace et givre SSR. À 50 %, un booster du sapin avec une SSR garantie. À 75 %, un booster du sapin avec deux SSR distinctes garanties. Les deux variantes donnent cinq cartes du catalogue classique. Leur réserve dédiée apparaît dans le carrousel des Packs et le joueur choisit quelle garantie ouvrir. À 100 %, un booster avec une LR événement garantie. Ses trois éditions LR, Sunset, Blackout et Noël, ont chacune la même chance. Le dos Étoile de Noël est en vente à 2 500 Karas pendant l’événement. La Boutique affiche le temps restant et les joueurs qui le possèdent peuvent continuer à l’équiper après la clôture.

L’onglet Boosters et Avent reprend la collection et la boutique de Blackout. Un clic sur une carte ouvre sa fiche avec les propriétaires et la valeur de marché. Le sapin a son propre onglet à `/events/christmas?tab=tree`, avec le classement, l’historique défilant des 50 derniers dons et le chat.

Le booster du sapin apparaît dans le carrousel dès qu’un cadeau à 50 % ou 75 % est crédité et disponible. Il disparaît après l’ouverture du dernier booster de la réserve. Si l’autre palier est ensuite crédité, le booster réapparaît avec la garantie correspondante. Si les deux ont déjà été crédités, le joueur peut les ouvrir dans l’ordre de son choix.

Le sapin continue à accepter les dons après son objectif, jusqu’à la clôture. Le chat est réservé aux donateurs et passe en lecture seule à la clôture. Le classement départage les dons égaux en favorisant le joueur qui a atteint son total en premier. La tâche planifiée fige les places et déverrouille « Sugar Daddy », « Grosse moula » et « Petite moula » dans les profils des trois premiers.

L’effet de Noël affiche une neige animée à 65 % de la vitesse de la vidéo d’origine. La Boutique le propose à 2 500 Karas pour les LR jusqu’à la fin de l’événement. Les éditions de Noël l’intègrent par défaut et la personnalisation permet de le désactiver pour chaque exemplaire.

L’édition 2026 commence le 10 décembre à 20 h et ferme le 25 décembre à 20 h, heure de Paris. Les cases portent leurs dates du 10 au 24 décembre. Le compte à rebours figure sur la prochaine case, qui s’ouvre à 20 h. La dernière reste disponible pendant 24 h. La tâche planifiée publie les cartes dans le catalogue à partir du début de l’événement.

## Visuels

La collection combine des illustrations du catalogue Yokkai et les visuels dédiés de l’événement. Les références des cartes de base sont dans `data/christmas-cards.json`. Le sachet réutilise le Regular Pack avec une recoloration rouge. Le dos Velours gravé associe un fond rouge en relief, des flocons blancs et le monogramme Yokkai coiffé d’un bonnet de Noël.

Le fond d’invocation et le visuel Velours gravé ont été générés avec ImageGen intégré, à partir du dos Étoile de Noël pour le visuel.

> Landscape 16:9 Christmas card-game summoning background, original atmospheric premium dark fantasy concept painting. A moonlit snowy mountain forest made predominantly of snow white and silver needles, framing the left and right sides with icy branches. Cranberry-red holiday ribbon, red holly berries and rich red lanterns only on the edges, slow falling snow. The central 55 percent is deep burgundy and subdued, clear quiet empty space for animated cards on top. Strong red and snow-white Christmas mood, room for dark UI. Palette limited to crimson, burgundy, white, and neutral silver, natural shadows. Full bleed, no text, no characters, no cards, no typography or frames, no green highlights.

> Full-bleed flat portrait 5:7 collectible card back artwork, exact rectangle, premium original Christmas exclusive for Yokkai collectible game. Center an original geometric luminous eight-point poinsettia-and-snowflake sigil made of brushed silver and pearl-white enamel inside a snow-crystal wreath. Rich garnet red velvet background fading into dark burgundy, detailed engraved white-silver border with intricate frost, symmetrical balanced composition, beautiful white corner ornaments with safe margin, highly readable at thumbnail size. Only scarlet red, dark cranberry, snow white and silver. No gold or green, no words, no digits, no mockup, no perspective, artwork fills frame.

> A single large full-height elegant Christmas tree for the centerpiece of a premium collectible card game community event. Sophisticated game key art with realistic material, dimensional branching and abundant ivory snow flocking almost covering the pine. A few dark cranberry glass baubles and matte burgundy ribbons, small silver and ivory ornaments, delicate mostly unlit warm-white LED strands and a luminous white star at top. A few tasteful wrapped presents around the trunk in ivory and red. Strong restrained crimson, burgundy and snow-white palette, only muted pine in the shadows of branches. Straight-on gentle 3D perspective, balanced broad tree triangle, the entire silhouette, star and presents visible with clean edges and little margin. Authentic winter holiday art direction, elegant not gaudy. Isolated on actual transparent background, no text, scenery, floor, frame, people or logos.
