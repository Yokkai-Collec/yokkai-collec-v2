import { useTranslations } from "next-intl";

export function CatalogueShinyToggle({
  active,
  onClick
}: {
  active: boolean;
  onClick: () => void;
}) {
  const tv = useTranslations("catalogueUi");
  return (
    <button
      type="button"
      role="switch"
      className="yk-shiny-toggle"
      aria-checked={active}
      aria-controls="catalog-cards-list"
      onClick={onClick}
    >
      <span>{tv("shinyCirculation")}</span>
      <i />
    </button>
  );
}
