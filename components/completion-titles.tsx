"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { createClient } from "@/utils/supabase/client";

export type CompletionTitles = Record<
  string,
  {
    name: string;
    categories: string[];
    active: boolean;
  }
>;
export const PreviewCompletionTitles = createContext<CompletionTitles | null>(
  null
);
const empty: CompletionTitles = {};
// The catalogue contains only public licence metadata. Share a request across
// all displayed players, without caching anyone's unlocks or equipped title.
let request: Promise<CompletionTitles> | undefined;
let expires = 0;
function loadTitles() {
  if (!request || expires < Date.now()) {
    expires = Date.now() + 60000;
    request = (async () => {
      const { data, error } = await createClient().rpc(
        "get_binder_completion_titles"
      );
      if (error) throw error;
      return data as CompletionTitles;
    })().catch(() => {
      expires = 0;
      return empty;
    });
  }
  return request;
}
export function useCompletionTitles(enabled = true) {
  const preview = useContext(PreviewCompletionTitles);
  const [titles, setTitles] = useState<CompletionTitles>(empty);
  useEffect(() => {
    if (!enabled || preview) return;
    let cancelled = false;
    void loadTitles().then(data => {
      if (!cancelled) setTitles(data);
    });
    return () => {
      cancelled = true;
    };
  }, [enabled, preview]);
  return preview ?? titles;
}
