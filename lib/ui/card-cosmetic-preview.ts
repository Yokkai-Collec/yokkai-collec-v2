import type { YokaiCardProps } from "@/components/yokai-card";
import { AUTH_EVOLUTION_CARDS } from "@/lib/auth/showcase-cards";
import {
  CARD_COSMETIC_DISPLAY,
  cardCosmeticFinish,
  cardCosmeticPreviewLoadout,
  cosmeticNameId,
  type CardCosmeticTier
} from "@/lib/ui/card-cosmetics";

const DEFAULT_PREVIEW_CARD = {
  name: "Satoru Gojo",
  category: "ANIME/MANGA",
  anime: "Jujutsu Kaisen",
  image: "/assets/premium-examples/gojo-original.png"
};

const [gogetaPreview, hawksPreview] = AUTH_EVOLUTION_CARDS;

const COSMETIC_PREVIEW_CARDS: Partial<
  Record<string, Pick<YokaiCardProps, "name" | "category" | "anime" | "image">>
> = {
  christmas_frame_lr: {
    name: "Sasuke Uchiha",
    category: "ANIME/MANGA",
    anime: "Naruto",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/d176b66e5ff7f769ba1d62314f74a6497e0f0f33e1ad8c3b5492fb6dff7bcff0-c6f1e7f3-c0f0-46f4-b9da-9410dd1f699b"
  },
  showcase_love_ssr: {
    name: "Ahri",
    category: "VIDEO GAMES",
    anime: "K/DA",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/af015720bcef64537375a5e4d0bfcd888c077850cfdb1b3733534ede1648e81f-7a703ade-016c-457a-8533-c4cfc370487c"
  },
  showcase_love_lr: {
    name: "Usagi Tsukino",
    category: "ANIME/MANGA",
    anime: "Sailor Moon",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/25ad1918b82201eceb2cb2cad36eeeae00e31cc396aae9cf328a76cdcb2031fd-27e493973f208a46"
  },
  frame_halo_ssr: {
    name: "Alien X",
    category: "SERIE",
    anime: "Ben 10",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/c00d2aff19b660c8dc6cfc7d204812849e7d922bedb1dc1fe969d60bc9204a87"
  },
  frame_halo_lr: {
    name: "Zelda",
    category: "VIDEO GAMES",
    anime: "The Legend of Zelda",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/ab7d88d5e4850041c6672217ca73ba1ae778840dc07a7081e2d8fe2ae0d374b2"
  },
  showcase_vhs_ssr: {
    name: "Nightmare",
    category: "VIDEO GAMES",
    anime: "Five Nights at Freddy's",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/7b1de535f8681eafd9cfcac49ef3288e9beff402426cf4338483fbb58db9c26b"
  },
  showcase_vhs_lr: {
    name: "Jinx",
    category: "VIDEO GAMES",
    anime: "Arcane",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/cf3dd309e02bb68b94d23f9189d323cf243cb8e011c82a6ba3d1b7cef9835191-c78427a0-826b-4f1b-b156-ea2314deecfa"
  },
  showcase_cyber_ssr: {
    name: "Doja Cat",
    category: "ARTIST",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/4723a30f988da246da0548acf53296c7eb6a48077679099f930038f17013bf30"
  },
  showcase_cyber_lr: {
    name: "Mitsuha Miyamizu",
    category: "ANIME/MANGA",
    anime: "Your Name.",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/eff2161dfbe349bab4c21210294a9cfb00686ac92ee3fe64d84e91f929beb806-c4a63624a7d947f5"
  },
  showcase_sakura_ssr: {
    name: "Byakuya Kuchiki",
    category: "ANIME/MANGA",
    anime: "Bleach",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/e0679ec74939064e800eaa602c693aba2c4118472fa060b3ea7ed5bdff6bd622-181449b7-7d5c-4c92-8097-1bffb29a97a9"
  },
  showcase_sakura_lr: {
    name: "Violet Evergarden",
    category: "ANIME/MANGA",
    anime: "Violet Evergarden",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/f7124cf981204554e2f033982c9039ec9639b29435d9e81472c4b6fa5c8e7f72-d21c7a684ec20c1b"
  },
  showcase_frost_ssr: {
    name: "Aokiji Kuzan",
    category: "ANIME/MANGA",
    anime: "One Piece",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/f54c330d1ae60f71162c9abd2ccac4a6a4da63999accdd0534fe1e50ed3c2b79-46aae05fa390de13"
  },
  showcase_frost_lr: {
    name: "Toshiro Hitsugaya",
    category: "ANIME/MANGA",
    anime: "Bleach",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/ff91ce70bca3636ba8e7b382b3728b63d8ac28da41d945a6d10a20726f7b4c1e-638cd7a0-ff71-4e76-8709-f6ff3f587a7c"
  },
  showcase_embers_ssr: {
    name: "Heatblast",
    category: "SERIE",
    anime: "Ben 10",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/1c2013473fbecc67e7518fd302ba167d917233c5b0d23c7a674fd939e994b497"
  },
  showcase_embers_lr: {
    name: "Endeavor",
    category: "ANIME/MANGA",
    anime: "My Hero Academia",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/14b9a1d94fa14f5b4f1e472ec7ce2e4d66de70ff4d2cf9b3db8249bbae222db6-5e716beb-2eb1-40fe-9756-1ba0fd1ba43f"
  },
  showcase_sparkles_ssr: {
    name: "Jeff Buckley",
    category: "ARTIST",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/519a13eb58d1014739dea2d4d4d9b01698c365f3c2348362107cea6797e23782-6ddff2da-42d4-4e1a-bc05-cf1f7519cce2"
  },
  showcase_sparkles_lr: {
    name: "Ranni",
    category: "VIDEO GAMES",
    anime: "Elden Ring",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/e570c5fe835e1ead6f92ce48ce2abe118072f1d666406a1d50bba2b5ecc3b7d7"
  },
  showcase_rain_ssr: {
    name: "Jayce",
    category: "VIDEO GAMES",
    anime: "Arcane",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/c1edf93b6e8fa0e5b3912c53ba541a286d98c22f63a7d5fc50adc0f63fdcf787-650df176-93ff-424b-af68-a5b8e9df8ea6"
  },
  showcase_rain_lr: {
    name: "Batman",
    category: "COMICS",
    anime: "DC Comics",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/6fbb06831e22dac6a00f5fcd1ba7e7360c9b6b4e391d95721204b388d0c21573"
  },
  burned_card_ssr: {
    name: "Ace Portgas",
    category: "ANIME/MANGA",
    anime: "One Piece",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/b00314a71fc796bc930e55169261d8dd5f13276a89913cf8f66491f209e6170a-7b85adf2468d2b26"
  },
  burned_card_lr: {
    name: "Monkey D. Luffy",
    category: "ANIME/MANGA",
    anime: "One Piece",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/179acf9606ae902fe7d9779d2f004084d756516cf43e11deb881ad43145d4a89-1462c1e799f9fc87"
  },
  cracked_glass_ssr: {
    name: "Magneto",
    category: "COMICS",
    anime: "Marvel",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/af4520b58fd80edba71e1520f41d7ef5fefe14151a95cf6264159f89fe651106"
  },
  cracked_glass_lr: {
    name: "Omni-Man",
    category: "COMICS",
    anime: "Invincible",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/9d9e5a38f9abc7ef3df4d26f48fd7a328eea8f4a78b14bd087518700a029ef72"
  },
  infinity_reflection_ssr: {
    name: "Shinobu Kochou",
    category: "ANIME/MANGA",
    anime: "Demon Slayer: Kimetsu no Yaiba",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/21c55e15afc9bd1f6c99337b41e4baf29b3559c30e57ba8bc86b5f9d1cd767ac-842ae1f0ef4b3bc7"
  },
  infinity_reflection_lr: {
    name: "2B",
    category: "VIDEO GAMES",
    anime: "Nier Automata",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/1d5901b85ea0dd04b17526f95929e75cd274a836b82fb9548fd0984a66c8b972"
  },
  infinity_lightning_ssr: hawksPreview,
  infinity_lightning_lr: gogetaPreview,
  silver_screen_ssr: {
    name: "Kento Nanami",
    category: "ANIME/MANGA",
    anime: "Jujutsu Kaisen",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/187b65b47ba9f23140287357ecabb8310b2c324279138404862fea74b7544fb9-8fe54efc6733eb81"
  },
  violet_dusk_lr: {
    name: "Thomas Shelby",
    category: "SERIE",
    anime: "Peaky Blinders",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/9028177f6732f1f0dfa589d26feaceead37e29b9dc3518ad111cd2721f6f36dc"
  }
};

export function getCardCosmeticPreview(
  id: string,
  tier?: CardCosmeticTier | "backs"
) {
  const display = CARD_COSMETIC_DISPLAY[id];
  const previewTier = tier ?? display?.tier ?? "lr";
  const infinityRarity = display?.infinityRarity;
  const rarity = infinityRarity ?? (previewTier === "ssr" ? "SSR" : "LR");
  const previewKey = infinityRarity
    ? `infinity_${cardCosmeticFinish(id)?.family}_${rarity.toLowerCase()}`
    : `${cosmeticNameId(id)}_${previewTier}`;
  return {
    ...(COSMETIC_PREVIEW_CARDS[previewKey] ?? DEFAULT_PREVIEW_CARD),
    rarity,
    isEvolved: Boolean(infinityRarity),
    cosmetics: cardCosmeticPreviewLoadout(id)
  } satisfies YokaiCardProps;
}
