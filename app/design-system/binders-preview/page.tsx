import { readFile } from "node:fs/promises";
import { parse } from "csv-parse/sync";
import type { Rarity } from "@/lib/data/cards";
import { notFound } from "next/navigation";
import { BindersPreview } from "@/components/binders-preview";

async function previewCatalogue(mode: "one-piece" | "blackpink") {
  const blackpink = mode === "blackpink";
  const csv = await readFile(
    blackpink ? "data/kpop_v2_clean.csv" : "data/characters_clean.csv",
    "utf8"
  );
  const members = new Set(["BLACKPINK", "Jennie", "Jisoo", "Lisa", "Rosé"]);
  const rows: {
    source_id: string;
    nom: string;
    franchise: string;
    image_url: string;
    rarete_base: Rarity;
  }[] = parse(csv, { columns: true, skip_empty_lines: true });
  return rows
    .filter(row =>
      blackpink ? members.has(row.nom) : row.franchise === "ONE PIECE"
    )
    .map(row => ({
      id: mode + "-" + (blackpink ? row.nom : row.source_id),
      name: row.nom,
      image: row.image_url,
      // The local K-pop CSV predates the five LR slots in the BLACKPINK binder.
      rarity: blackpink ? ("LR" as const) : row.rarete_base,
      category: blackpink ? "ARTIST" : "ANIME/MANGA"
    }));
}

export default async function Page({
  searchParams
}: {
  searchParams: Promise<{
    mode?: string;
    stage?: string;
    first?: string;
    master?: string;
    missing?: string;
  }>;
}) {
  if (process.env.NODE_ENV === "production") notFound();
  const p = await searchParams;
  return (
    <BindersPreview
      mode={p.mode ?? "home"}
      initialFirst={p.first}
      initialMasterCard={p.master}
      missingCopy={
        p.mode === "prestige" && p.stage === "master" && p.missing === "1"
      }
      previewStage={
        p.stage === "elite" ||
        p.stage === "lr-infinity" ||
        p.stage === "all-infinity" ||
        p.stage === "ssr-infinity" ||
        p.stage === "master"
          ? p.stage
          : undefined
      }
      initialMaster={
        p.mode !== "one-piece" && p.mode !== "blackpink" && p.stage === "master"
      }
      previewCards={
        p.mode === "one-piece" || p.mode === "blackpink"
          ? await previewCatalogue(p.mode)
          : undefined
      }
    />
  );
}
