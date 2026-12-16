import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { FrameGallery } from "./gallery";

export default async function PrestigeFrames() {
  if (process.env.NODE_ENV === "production") notFound();
  const t = await getTranslations("prestigeFrames");
  return (
    <FrameGallery
      labels={{
        title: t("title"),
        pro: t("pro"),
        palette: t("palette"),
        allPro: t("allPro"),
        tier: t("tier"),
        tierNames: {
          monarch: t("tierNames.monarch"),
          seraph: t("tierNames.seraph"),
          shinobi: t("tierNames.shinobi"),
          emerald: t("tierNames.emerald"),
          amethyst: t("tierNames.amethyst"),
          ruby: t("tierNames.ruby"),
          gold: t("tierNames.gold"),
          diamond: t("tierNames.diamond"),
          lotus: t("tierNames.lotus"),
          bronze: t("tierNames.bronze"),
          silver: t("tierNames.silver"),
          platinum: t("tierNames.platinum"),
          azure: t("tierNames.azure")
        },
        favorites: t("favorites"),
        hybrid: t("hybrid"),
        hybridHint: t("hybridHint"),
        all: t("all"),
        glints: t("glints"),
        frame: t("frame"),
        light: t("light"),
        classic: t("classic"),
        star: t("star"),
        starHint: t("starHint"),
        comet: t("comet"),
        cometHint: t("cometHint"),
        duet: t("duet"),
        duetHint: t("duetHint"),
        prism: t("prism"),
        prismHint: t("prismHint"),
        wave: t("wave"),
        waveHint: t("waveHint"),
        relay: t("relay"),
        relayHint: t("relayHint"),
        pause: t("pause"),
        resume: t("resume"),
        diamond: t("diamond"),
        gold: t("gold"),
        obsidian: t("obsidian"),
        aurora: t("aurora"),
        ruby: t("ruby"),
        jade: t("jade"),
        originals: t("originals"),
        both: t("both"),
        close: t("close"),
        zoom: t("zoom"),
        current: t("current")
      }}
    />
  );
}
