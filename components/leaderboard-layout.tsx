import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui";
import css from "./collection-score.module.css";

export function RankingHeader({
  embedded,
  id,
  title,
  refreshLabel,
  onRefresh,
  loading,
  children
}: {
  embedded: boolean;
  id: string;
  title: string;
  refreshLabel: string;
  onRefresh: () => void;
  loading: boolean;
  children?: ReactNode;
}) {
  const Heading = embedded ? "h2" : "h1";
  return (
    <>
      <header className="yk-leaderboard-heading">
        <Heading className="yk-title" id={id}>
          {title}
        </Heading>
        <Button
          variant="secondary"
          className={css.refresh}
          aria-label={refreshLabel}
          title={refreshLabel}
          onClick={onRefresh}
          disabled={loading}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M21 4v6h-6M3 20v-6h6M4 9a8.5 8.5 0 0 1 15-3l2 4M20 15a8.5 8.5 0 0 1-15 3l-2-4" />
          </svg>
          <span>{refreshLabel}</span>
        </Button>
      </header>
      {children}
    </>
  );
}

export function RankingRules({
  embedded,
  id,
  title,
  label = title,
  children
}: {
  embedded: boolean;
  id: string;
  title: string;
  label?: string;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const Heading = embedded ? "h3" : "h2";
  return (
    <aside className={css.rules} aria-label={label}>
      <Heading>{title}</Heading>
      <button
        type="button"
        className={css.rulesToggle}
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setExpanded(open => !open)}
      >
        {title}
      </button>
      <div id={id} className={css.ruleBody}>
        {children}
      </div>
    </aside>
  );
}
