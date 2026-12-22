const paths: Record<string, string> = {
  daily:
    "M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0Z",
  weekly:
    "M20.8 14.8A9.2 9.2 0 0 1 9.2 3.2a9.25 9.25 0 1 0 11.6 11.6ZM17 2v6m-3-3h6",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2",
  check: "m5 12 4 4 10-10",
  down: "m6 9 6 6 6-6",
  lock: "M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 5v1",
  collection: "M8 4h12v16H8zM5 6l-3 1 2 12m10-10 2.5 3-2.5 3-2.5-3z",
  packs: "M5 3h14v18H5zM5 6h14M5 18h14m-6-10-4 5h4l-2 3",
  market: "m4 10 8-8 5 5-8 8zM6 8l5 5m-1-9 5 5m-2 2 8 8-2 2-8-8M3 21h10m-9-3h8",
  economy: "M3 8c0-5 18-5 18 0S3 13 3 8v9c0 5 18 5 18 0V8m-18 4c0 5 18 5 18 0",
  social:
    "M13 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM2 21v-1a7 6 0 0 1 14 0v1m0-17a4 4 0 0 1 0 8m2 3q4 1 4 6",
  pro: "m2 6 6 5 4-8 4 8 6-5-3 12H5zM6 21h12",
  secret: "M8 9a4 4 0 1 1 6 3.5q-2 1-2 3m0 3.5v.1",
  gift: "M3 9h18v4H3zM5 13v8h14v-8M12 9v12M12 9C-2 8 9-5 12 9c14-1 3-14 0 0Z",
  trophy:
    "M7 3h10v6a5 5 0 0 1-10 0zM7 5H3q0 7 5 7m9-7h4q0 7-5 7m-4 2v4m-5 3 1-3h8l1 3z"
};
export function GoalIcon({ kind }: { kind: string }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[kind] ?? paths.trophy} />
    </svg>
  );
}
