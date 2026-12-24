import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const prefix = "10000000-0000-4000-8000-00000000000";
const player = prefix + "1",
  session = prefix + "2",
  challenge = prefix + "3";
const origin = "https://packs.example.test";
const fixture = {
  success: true,
  action: "pack_regular",
  hostname: "packs.example.test",
  cdata: challenge
};
const input = { kind: "regular", token: "example-response", challenge };
const compiled = ts.transpileModule(
  readFileSync(
    new URL("../app/api/security/pack-verification/route.ts", import.meta.url),
    "utf8"
  ),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    }
  }
).outputText;

function handler({
  claims = { sub: player, session_id: session },
  provider = fixture,
  configured = true,
  allow = true
} = {}) {
  const calls = [];
  const exports = {};
  vm.runInNewContext(compiled, {
    exports,
    URL,
    URLSearchParams,
    TextDecoder,
    Response,
    AbortSignal,
    process: {
      env: {
        NEXT_PUBLIC_SITE_URL: origin,
        PACK_TURNSTILE_SITE_KEY: "site",
        PACK_TURNSTILE_SECRET_KEY: configured ? "private" : undefined,
        SUPABASE_SECRET_KEY: "server"
      }
    },
    require(name) {
      if (name === "next/headers") return { cookies: async () => ({}) };
      if (name === "@/utils/supabase/server")
        return {
          createClient: () => ({
            auth: { getClaims: async () => ({ data: { claims } }) }
          })
        };
      if (name === "@/utils/supabase/config")
        return { getSupabaseConfig: () => ({ url: origin }) };
      if (name === "@supabase/supabase-js")
        return {
          createClient: () => ({
            rpc: async (fn, args) => {
              assert.equal(fn, "pack_verification_step");
              assert.equal(args.p_player, player);
              assert.equal(args.p_session, session);
              assert.equal(args.p_kind, "regular");
              calls.push(args.p_step);
              return { data: allow ? challenge : null };
            }
          })
        };
      throw Error(name);
    },
    fetch: async (url, options) => {
      calls.push("siteverify");
      assert.equal(
        url,
        "https://challenges.cloudflare.com/turnstile/v0/siteverify"
      );
      assert.equal(options.body.get("secret"), "private");
      assert.equal(options.body.get("response"), input.token);
      if (provider === null) throw Error("provider offline");
      return Response.json(provider);
    }
  });
  const send = (data = input, from = origin) =>
    exports.POST(
      new Request(origin + "/api/security/pack-verification", {
        method: "POST",
        headers: { origin: from, "content-type": "application/json" },
        body: JSON.stringify(data)
      })
    );
  return { calls, send };
}

test("pack verification uses trusted claims, server-only credentials and a matching Turnstile result", async () => {
  const { calls, send } = handler();
  const init = await send({
    kind: "regular",
    player: "forged",
    session: "forged"
  });
  assert.deepEqual(await init.json(), { challenge, siteKey: "site" });
  const reply = await send();
  assert.deepEqual(await reply.json(), { verified: true });
  assert.match(reply.headers.get("cache-control"), /no-store/);
  assert.deepEqual(calls, ["start", "submit", "siteverify", "approve"]);
});
test("wrong domain, action, nonce, provider rejection or outage cannot grant an opening", async () => {
  for (const patch of [
    { success: false },
    { hostname: "wrong.example.test" },
    { action: "pack_gold" },
    { cdata: prefix + "7" },
    null
  ]) {
    const { calls, send } = handler({
      provider: patch ? { ...fixture, ...patch } : null
    });
    const result = await send();
    assert.equal(result.status, patch ? 403 : 503);
    assert.deepEqual(calls, ["submit", "siteverify"]);
    assert.deepEqual(await result.json(), {});
  }
});
test("same-origin, authenticated, bounded, once-only verification", async () => {
  const { calls, send } = handler();
  assert.equal((await send(input, "https://other.example.test")).status, 403);
  assert.equal((await send({ ...input, token: "x".repeat(2049) })).status, 400);
  assert.equal((await send({ ...input, extra: "x".repeat(5000) })).status, 400);
  assert.equal((await send({ ...input, kind: "unknown" })).status, 400);
  assert.deepEqual(calls, []);
  assert.equal((await handler({ claims: {} }).send()).status, 401);
  assert.equal((await handler({ configured: false }).send()).status, 503);
  const denied = handler({ allow: false });
  assert.equal((await denied.send()).status, 409);
  assert.deepEqual(denied.calls, ["submit"]);
});
