"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/utils/supabase/client";

// undefined while Supabase restores the session, null for a confirmed guest.
// Only controls when to fetch. The server still verifies every request.
export function useSessionPlayerId() {
  const [playerId, setPlayerId] = useState<string | null | undefined>(
    undefined
  );
  useEffect(() => {
    const { data } = createClient().auth.onAuthStateChange((event, session) => {
      setPlayerId(event === "SIGNED_OUT" ? null : (session?.user.id ?? null));
    });
    return () => data.subscription.unsubscribe();
  }, []);
  return playerId;
}
