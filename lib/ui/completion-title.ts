import type { useTranslations } from "next-intl";
import { formatLicenseName } from "@/lib/ui/license-name";

export function completionTitle(
  id: string,
  name: string,
  titles?: ReturnType<typeof useTranslations<"playerTitles.names">>
) {
  if (id.startsWith("full_category_")) {
    const key = "category_" + name.toLowerCase().replace(/[^a-z0-9]+/g, "_");
    if (titles?.has(key)) return titles(key);
  }
  return "100% " + formatLicenseName(name);
}
