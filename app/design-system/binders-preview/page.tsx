import { readFile } from "node:fs/promises";
import { parse } from "csv-parse/sync";
import type { Rarity } from "@/lib/data/cards";
import { notFound } from "next/navigation";
import { BindersPreview } from "@/components/binders-preview";

async function onePieceCatalogue() {
  const csv = await readFile("data/characters_clean.csv", "utf8");
  const rows: {
    source_id: string;
    nom: string;
    franchise: string;
    image_url: string;
    rarete_base: Rarity;
  }[] = parse(csv, { columns: true, skip_empty_lines: true });
  return rows
    .filter(row => row.franchise === "ONE PIECE")
    .map(row => ({
      id: "one-piece-" + row.source_id,
      name: row.nom,
      image: row.image_url,
      rarity: row.rarete_base
    }));
}

export default async function Page({
  searchParams
}: {
  searchParams: Promise<{ mode?: string; stage?: string; first?: string }>;
}) {
  if (process.env.NODE_ENV === "production") notFound();
  const p = await searchParams;
  return (
    <BindersPreview
      mode={p.mode ?? "home"}
      initialFirst={p.first}
      onePieceStage={
        p.stage === "elite" ||
        p.stage === "lr-infinity" ||
        p.stage === "all-infinity" ||
        p.stage === "ssr-infinity" ||
        p.stage === "master"
          ? p.stage
          : undefined
      }
      initialMaster={p.mode !== "one-piece" && p.stage === "master"}
      onePiece={p.mode === "one-piece" ? await onePieceCatalogue() : undefined}
    />
  );
}
