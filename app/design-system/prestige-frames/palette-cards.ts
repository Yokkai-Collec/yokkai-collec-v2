// Public catalogue artwork for the local preview. No player inventory or live database connection.
const images =
  "https://api.yokkai-collec.com/storage/v1/object/public/card-images/";
export const paletteCards = {
  monarch: {
    name: "SATORU GOJO",
    category: "ANIME/MANGA",
    anime: "JUJUTSU KAISEN",
    rarity: "LR",
    image:
      images +
      "0b122eaf3920635bf8ad4335f6e75947899db377c029d236b9430aae01891103-af096724-bd5a-454c-984b-26e07822ea94"
  },
  seraph: {
    name: "NEZUKO KAMADO",
    category: "ANIME/MANGA",
    anime: "Demon Slayer: Kimetsu no Yaiba",
    rarity: "LR",
    image:
      images +
      "e45a72bc1ad1830ff4aa4050f226654e5129f0f8ba0257665a7631413998dff4-2f005d6dec768b3f"
  },
  shinobi: {
    name: "ITACHI UCHIHA",
    category: "ANIME/MANGA",
    anime: "Naruto",
    rarity: "LR",
    image:
      images +
      "0945d625057b159a33a9488e54a0158e739f5821955906d0685ad252449254ff-137a4418-ca04-46dc-a1c4-3f47689108a6"
  },
  emerald: {
    name: "ZORO RORONOA",
    category: "ANIME/MANGA",
    anime: "One Piece",
    rarity: "LR",
    image:
      images +
      "e894b200ac89eea5ac776cebce5c9ab23279d94b41e79b112dc7d5af60eb7885-b3cbb8e0-1f16-485f-8b5c-9518106a6be0"
  },
  amethyst: {
    name: "SUNG JIN-WOO",
    category: "ANIME/MANGA",
    anime: "Solo Leveling",
    rarity: "LR",
    image:
      images +
      "729e3c5364cf4db6b8874ece22af5f487789b1976b4d6bcf2db7142184811633"
  },
  ruby: {
    name: "MAKIMA",
    category: "ANIME/MANGA",
    anime: "Chainsaw Man",
    rarity: "LR",
    image:
      images +
      "ce38a70d11f3b057d14867f8e822726909c357b9f8936f4465336758d4fc2d8f"
  },
  gold: {
    name: "SON GOKU",
    category: "ANIME/MANGA",
    anime: "Dragon Ball",
    rarity: "LR",
    image:
      images +
      "a54cbb9bbfe343a11177bb4d804f8766311025577281795b36d83ecc9b73e131-76a20d00-7295-4807-98fe-00c038ed60f1"
  },
  diamond: {
    name: "KILLUA ZOLDYCK",
    category: "ANIME/MANGA",
    anime: "Hunter x Hunter",
    rarity: "LR",
    image:
      images +
      "9963df467dc982162604080bb255e55683ec100cd6e6ccec06f005b50b07dbe4-abf9b860-8a4f-4d2b-aa5d-3a6a773cc261"
  },
  lotus: {
    name: "KIRBY",
    category: "VIDEO GAMES",
    anime: "Kirby Super Star Ultra",
    rarity: "LR",
    image:
      images +
      "a6ecf2d1186f261f5dc158fa998259bfdb8926eaf2adfbffffab33ba5fcc3e7c"
  },
  bronze: {
    name: "GUTS",
    category: "ANIME/MANGA",
    anime: "Berserk",
    rarity: "LR",
    image:
      images +
      "4be2d74e3b81cbdf72d880c9ef66e0eb963bb8417baf2a879d2372e6c8a7377e-7dbef174-048a-4ea0-af59-96709d6cc613"
  },
  silver: {
    name: "2B",
    category: "VIDEO GAMES",
    anime: "Nier Automata",
    rarity: "LR",
    image:
      images +
      "1d5901b85ea0dd04b17526f95929e75cd274a836b82fb9548fd0984a66c8b972"
  },
  platinum: {
    name: "JINX",
    category: "VIDEO GAMES",
    anime: "Arcane",
    rarity: "LR",
    image:
      images +
      "cf3dd309e02bb68b94d23f9189d323cf243cb8e011c82a6ba3d1b7cef9835191-c78427a0-826b-4f1b-b156-ea2314deecfa"
  },
  azure: {
    name: "NEYMAR JR",
    category: "SPORT",
    anime: "FOOTBALL",
    rarity: "LR",
    image:
      images +
      "484d8731fb43e588fbfffe636ccb0bcf9b975e264ff3acdd6acb7a34382e6e98"
  }
} as const;
