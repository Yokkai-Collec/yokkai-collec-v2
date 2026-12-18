import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { FrameGallery } from "./gallery";

export default async function PrestigeFrames({
  searchParams
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  if (process.env.NODE_ENV === "production") notFound();
  const badge = await getTranslations("loyalty.names");
  const t = await getTranslations("prestigeFrames");
  return (
    <FrameGallery
      initialView={
        (await searchParams).view === "prestige" ? "prestige" : "cuts"
      }
      labels={{
        prestige: t("prestige"),
        previous: t("previous"),
        thread: t("thread"),
        spark: t("spark"),
        ribbon: t("ribbon"),
        title: t("title"),
        cuts: t("cuts"),
        artwork: t("artwork"),
        original: t("original"),
        crystal: t("crystal"),
        dust: t("dust"),
        spectrum: t("spectrum"),
        pave: t("pave"),
        cascade: t("cascade"),
        nocturne: t("nocturne"),
        radiance: t("radiance"),
        fusion: t("fusion"),
        iridescent: t("iridescent"),
        comparePair: t("comparePair"),
        pro: t("pro"),
        mixed: t("mixed"),
        palette: t("palette"),
        allPro: t("allPro"),
        tierNames: {
          monarch: badge("tier12"),
          seraph: badge("tier11"),
          shinobi: badge("tier9"),
          emerald: badge("tier6"),
          amethyst: badge("tier5"),
          ruby: badge("tier8"),
          gold: badge("tier3"),
          diamond: badge("tier7"),
          lotus: badge("tier10"),
          bronze: badge("tier1"),
          silver: badge("tier2"),
          platinum: badge("tier4"),
          azure: badge("tier0")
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
