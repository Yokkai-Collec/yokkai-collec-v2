# Démo Noël

L’aperçu utilise Supabase local. `NEXT_PUBLIC_CHRISTMAS_PREVIEW=true` affiche le bandeau, la page `/events/christmas` et le booster `/boosters#christmas`.

1. Appliquer dans l’ordre les migrations de Noël de `20261201030000_christmas_event.sql` à `20261202101000_christmas_builtin_effect.sql` au Supabase de développement.
2. Appliquer `supabase/recipes/christmas_preview.sql` à la même base. La recette prend dix cartes du catalogue local et les décline en dix éditions LR. Elle ouvre les quinze cases dès la première visite et conserve l’avancement des joueurs lors d’une relance.
3. Démarrer l’application avec `npm run dev -- --hostname 127.0.0.1 --port 3141` et se connecter avec un compte local. Si `node_modules` est une jonction Windows, ajouter `--webpack`.

Les dix éditions de Noël sont LR. La sélection comprend Asta, Karina, Jon Snow, Shoto Todoroki, Shawn Frost, Erza Scarlet, Batman, Shanks, Makima et Nezuko Kamado. Chaque booster de Noël classique contient trois LR distinctes.

Le booster classique coûte 750 Karas dans la démo et tire trois cartes de Noël. Le sélecteur permet d’acheter jusqu’à dix boosters par commande, dans la limite du solde disponible. Les quatorze premières cases offrent des Regular Packs, des Decision Packs, cinq effets de la Boutique et 1 000 Karas. Leur contenu apparaît seulement après l’ouverture. Les anciens cadeaux en Karas restent acquis et les cases concernées acceptent une seule nouvelle réclamation. La dernière case ajoute à la réserve un booster avec une LR de Noël garantie. L’objectif du sapin est de 250 000 Karas. Pendant l’événement, chaque compte reçoit une fois chaque récompense débloquée en consultant le sapin. Une fenêtre présente chaque cadeau à sa première découverte. À 25 %, l’effet Glace et givre SSR. À 50 %, un Regular Pack avec une SSR garantie. À 75 %, un Regular Pack avec deux SSR distinctes garanties. Ces packs rejoignent la réserve de Regular Packs et sont ouverts en priorité, dans l’ordre des paliers. À 100 %, un booster avec une LR événement garantie. Ses trois éditions LR, Sunset, Blackout et Noël, ont chacune la même chance. Le dos Étoile de Noël coûte 2 500 Karas.

L’onglet Boosters et Avent reprend la collection et la boutique de Blackout. Le sapin a son propre onglet à `/events/christmas?tab=tree`, avec le classement, l’historique défilant des 50 derniers dons et le chat.

Le sapin continue à accepter les dons après son objectif, jusqu’à la clôture. Le chat est réservé aux donateurs et passe en lecture seule à la clôture. Le classement départage les dons égaux en favorisant le joueur qui a atteint son total en premier. La tâche planifiée fige les places et déverrouille « Sugar Daddy », « Grosse moula » et « Petite moula » dans les profils des trois premiers.

L’effet de Noël associe une neige animée et des guirlandes lumineuses aux coins. La Boutique propose la version SSR à 2 000 Karas et la version LR à 2 500 Karas jusqu’à la fin de l’événement. Les éditions de Noël l’intègrent par défaut et la personnalisation permet de le désactiver pour chaque exemplaire.

Les dates de production pourront être choisies séparément. Pour terminer les quinze cases le 25 décembre, la première case ouvre le 11 décembre.

## Visuels

La collection combine des illustrations du catalogue Yokkai et les visuels dédiés de l’événement. Les références des cartes de base sont dans `data/christmas-cards.json`. Le sachet réutilise le Regular Pack avec une recoloration rouge. Le dos combine le monogramme exact du dos standard et le cadre ornementé de la première direction artistique, dans une palette rouge et blanc.

Le fond d’invocation et le cadre ornementé ont été générés avec ImageGen intégré. Le logo Yokkai a été repris du dos standard.

> Landscape 16:9 Christmas card-game summoning background, original atmospheric premium dark fantasy concept painting. A moonlit snowy mountain forest made predominantly of snow white and silver needles, framing the left and right sides with icy branches. Cranberry-red holiday ribbon, red holly berries and rich red lanterns only on the edges, slow falling snow. The central 55 percent is deep burgundy and subdued, clear quiet empty space for animated cards on top. Strong red and snow-white Christmas mood, room for dark UI. Palette limited to crimson, burgundy, white, and neutral silver, natural shadows. Full bleed, no text, no characters, no cards, no typography or frames, no green highlights.

> Full-bleed flat portrait 5:7 collectible card back artwork, exact rectangle, premium original Christmas exclusive for Yokkai collectible game. Center an original geometric luminous eight-point poinsettia-and-snowflake sigil made of brushed silver and pearl-white enamel inside a snow-crystal wreath. Rich garnet red velvet background fading into dark burgundy, detailed engraved white-silver border with intricate frost, symmetrical balanced composition, beautiful white corner ornaments with safe margin, highly readable at thumbnail size. Only scarlet red, dark cranberry, snow white and silver. No gold or green, no words, no digits, no mockup, no perspective, artwork fills frame.

> A single large full-height elegant Christmas tree for the centerpiece of a premium collectible card game community event. Sophisticated game key art with realistic material, dimensional branching and abundant ivory snow flocking almost covering the pine. A few dark cranberry glass baubles and matte burgundy ribbons, small silver and ivory ornaments, delicate mostly unlit warm-white LED strands and a luminous white star at top. A few tasteful wrapped presents around the trunk in ivory and red. Strong restrained crimson, burgundy and snow-white palette, only muted pine in the shadows of branches. Straight-on gentle 3D perspective, balanced broad tree triangle, the entire silhouette, star and presents visible with clean edges and little margin. Authentic winter holiday art direction, elegant not gaudy. Isolated on actual transparent background, no text, scenery, floor, frame, people or logos.
