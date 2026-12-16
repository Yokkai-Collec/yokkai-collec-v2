import { useEffect, useRef, useState } from "react";
import { CARD_PAGE_SIZES } from "@/lib/ui/pagination";

export function useCatalogueGrid() {
  const filtersRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLUListElement>(null);
  const [gridSize, setGridSize] = useState({ columns: 6, automatic: 24 });
  const [preferredSize, setPreferredSize] = useState(0);
  const pageSizes = CARD_PAGE_SIZES.map(
    size => Math.round(size / gridSize.columns) * gridSize.columns
  );
  const pageSize = preferredSize
    ? pageSizes[preferredSize - 1]
    : gridSize.automatic;
  useEffect(() => {
    const grid = gridRef.current;
    const filters = filtersRef.current;
    if (!grid || !filters) return;

    const desktop = window.matchMedia("(min-width: 761px)");
    const measure = () => {
      const style = getComputedStyle(grid);
      const tracks = style.gridTemplateColumns.split(" ");
      const cardWidth = Number.parseFloat(tracks[0]);
      if (!cardWidth) return;
      const columns = tracks.length;
      const gap = Number.parseFloat(style.rowGap) || 0;
      // CardShell keeps the card art at a 5:7 aspect ratio.
      const copies = grid.querySelector<HTMLElement>(".yk-shiny-copies");
      const caption = copies
        ? copies.offsetHeight +
          (parseFloat(getComputedStyle(copies).marginTop) || 0)
        : 0;
      const rowHeight = cardWidth * (7 / 5) + caption + gap;
      const rows = desktop.matches
        ? Math.round((filters.offsetHeight + 2 + gap) / rowHeight)
        : Math.ceil(CARD_PAGE_SIZES[0] / columns);
      const automatic =
        columns * Math.min(Math.floor(60 / columns), Math.max(2, rows));
      setGridSize(current =>
        current.columns === columns && current.automatic === automatic
          ? current
          : { columns, automatic }
      );
    };
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    observer.observe(filters);
    desktop.addEventListener("change", measure);
    measure();
    return () => {
      observer.disconnect();
      desktop.removeEventListener("change", measure);
    };
  }, []);
  return {
    filtersRef,
    gridRef,
    gridSize,
    pageSizes,
    pageSize,
    preferredSize,
    setPreferredSize
  };
}
