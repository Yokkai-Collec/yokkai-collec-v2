import { createClient } from "@/utils/supabase/client";
import { cardSearchTerms } from "@/lib/ui/card-search";
import {
  cardFilterParam,
  type Card,
  type getCataloguePage
} from "@/lib/data/cards";

export type CatalogueResultCard = Card & {
  shinyCopies?: number;
  isEvolved?: boolean;
};

export const getShinyCataloguePage: typeof getCataloguePage = async ({
  query = "",
  category = "",
  rarity = "",
  page = 1,
  pageSize = 24
} = {}) => {
  const size = Math.min(60, Math.max(1, Math.trunc(pageSize)));
  const { data, error } = await createClient().rpc("get_shiny_catalogue_page", {
    p_query: cardSearchTerms(query).join(" "),
    p_category: cardFilterParam(category),
    p_rarity: cardFilterParam(rarity),
    p_offset: (Math.max(1, Math.trunc(page)) - 1) * size,
    p_limit: size
  });
  if (error) throw error;
  const { items, total } = data as {
    items: CatalogueResultCard[];
    total: number;
  };
  if (process.env.NEXT_PUBLIC_STABLE_BINDERS_ENABLED !== "true")
    return { cards: items, total };
  const { withBinderMetadata } = await import("@/lib/data/binders");
  return { cards: await withBinderMetadata(items), total };
};
