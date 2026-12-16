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
      className="yk-shiny-circulation"
      aria-pressed={active}
      aria-controls="catalog-cards-list"
      onClick={onClick}
    >
      <svg
        aria-hidden="true"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="currentColor"
      >
        <path d="M10 2 12.6 9.4 20 12l-7.4 2.6L10 22l-2.6-7.4L0 12l7.4-2.6zM20 0l1 3 3 1-3 1-1 3-1-3-3-1 3-1z" />
      </svg>
      {tv("shinyCirculation")}
      {active && <span aria-hidden="true">✓</span>}
    </button>
  );
}
