"use client";
import {
  createContext,
  useCallback,
  useEffect,
  useState,
  type ReactNode
} from "react";
export const RevealContext = createContext<{
  revealed: ReadonlySet<string>;
  remember: (id: string) => void;
} | null>(null);

// Keep discoveries above the filtered/paginated grid, scoped to this visit.
export function CollectionVisit({ children }: { children: ReactNode }) {
  const [revealed, setRevealed] = useState(() => new Set<string>());
  const [visit, setVisit] = useState(0);
  const remember = useCallback((id: string) => {
    setRevealed(previous =>
      previous.has(id) ? previous : new Set(previous).add(id)
    );
  }, []);

  useEffect(() => {
    // The browser can restore an entire page without remounting React.
    const restore = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setRevealed(new Set());
      setVisit(value => value + 1);
    };
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);

  return (
    <RevealContext.Provider key={visit} value={{ revealed, remember }}>
      {children}
    </RevealContext.Provider>
  );
}
