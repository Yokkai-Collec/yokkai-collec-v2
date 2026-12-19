import { readFileSync } from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
import ts from "typescript";
import { readRpcPages } from "../../lib/data/rpc-pages.mjs";

export function setupFriends(
  handler,
  { nodeEnv = "development", paged = false } = {}
) {
  const logs = [];
  const calls = [];
  const client = {
    auth: {
      async getSession() {
        return { data: { session: { user: { id: "viewer" } } } };
      }
    },
    async rpc(name, args) {
      calls.push({ name, args });
      if (name === "get_friendships_page" && !paged)
        return { data: null, error: { code: "PGRST202", message: "missing" } };
      return handler(name, args);
    }
  };
  const context = {
    exports: {},
    process: { env: { NODE_ENV: nodeEnv } },
    console: { error: (...args) => logs.push(args) },
    require: name => {
      if (name === "@/lib/data/rpc-pages.mjs") return { readRpcPages };
      assert.equal(name, "@/utils/supabase/client");
      return { createClient: () => client };
    }
  };
  const source = ts.transpileModule(
    readFileSync(new URL("../../lib/data/friends.ts", import.meta.url), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020
      }
    }
  ).outputText;
  vm.runInNewContext(source, context);
  return { api: context.exports, logs, calls };
}
