import { cookies } from "next/headers";
import { createClient as adminClient } from "@supabase/supabase-js";
import { createClient } from "@/utils/supabase/server";
import { getSupabaseConfig } from "@/utils/supabase/config";

export const runtime = "nodejs";

const kinds = new Set([
  "regular",
  "decision",
  "gold",
  "tree-ssr",
  "blackout",
  "christmas",
  "sunset"
]);
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const reply = (status: number, body: object = {}) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" }
  });

// Count streamed bytes as well as Content-Length, which may be absent.
async function readInput(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > 4096) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
  return JSON.parse(text + decoder.decode());
}

export async function POST(request: Request) {
  try {
    const site = new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "");
    const origin = request.headers.get("origin");
    if (
      origin !== site.origin ||
      (request.headers.get("sec-fetch-site") ?? "same-origin") !== "same-origin"
    )
      return reply(403);
    if (
      request.headers.get("content-type")?.split(";")[0].trim() !==
      "application/json"
    )
      return reply(415);
    if (Number(request.headers.get("content-length")) > 4096) return reply(413);
    const input = await readInput(request).catch(() => null);
    if (!input || typeof input.kind !== "string" || !kinds.has(input.kind))
      return reply(400);
    const { kind, token, challenge } = input;
    const start = token === undefined && challenge === undefined;
    if (
      !start &&
      (typeof token !== "string" ||
        !token ||
        token.length > 2048 ||
        token.trim() !== token ||
        typeof challenge !== "string" ||
        !uuid.test(challenge))
    )
      return reply(400);

    const siteKey = process.env.PACK_TURNSTILE_SITE_KEY;
    const secret = process.env.PACK_TURNSTILE_SECRET_KEY;
    const key =
      process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!siteKey || !secret || !key) return reply(503);
    const client = createClient(await cookies());
    const { data, error } = await client.auth.getClaims();
    const player = data?.claims.sub;
    const session = data?.claims.session_id;
    if (
      error ||
      typeof player !== "string" ||
      !uuid.test(player) ||
      typeof session !== "string" ||
      !uuid.test(session)
    )
      return reply(401);
    const admin = adminClient(getSupabaseConfig().url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false
      }
    });
    const step = async (name: "start" | "submit" | "approve") => {
      const result = await admin.rpc("pack_verification_step", {
        p_player: player,
        p_session: session,
        p_kind: kind,
        p_step: name,
        p_challenge: challenge ?? null
      });
      if (result.error) throw new Error("PACK_VERIFICATION_UNAVAILABLE");
      return result.data;
    };
    if (start) {
      const nonce = await step("start");
      return typeof nonce === "string" && uuid.test(nonce)
        ? reply(200, { challenge: nonce, siteKey })
        : reply(429);
    }
    if ((await step("submit")) !== challenge) return reply(409);
    const response = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        body: new URLSearchParams({ secret, response: token }),
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(8000)
      }
    );
    if (!response.ok) return reply(503);
    const result = await response.json();
    if (
      result?.success !== true ||
      result.hostname !== site.hostname ||
      result.action !== "pack_" + kind ||
      result.cdata !== challenge
    )
      return reply(403);
    return (await step("approve")) === challenge
      ? reply(200, { verified: true })
      : reply(409);
  } catch {
    // Keep provider errors, cookies and tokens out of the client and logs.
    return reply(503);
  }
}
