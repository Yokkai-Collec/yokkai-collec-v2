import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import { licenseName } from "./license-name.mjs";
import { intl } from "./i18n.mjs";

const require = createRequire(import.meta.url);
function load(name) {
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(
      readFileSync(
        new URL(
          name === "completion-title"
            ? "../../lib/ui/completion-title.ts"
            : `../../components/${name}.tsx`,
          import.meta.url
        ),
        "utf8"
      ),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          jsx: ts.JsxEmit.ReactJSX,
          target: ts.ScriptTarget.ES2022
        }
      }
    ).outputText,
    {
      exports,
      require: name => {
        if (name === "@/lib/ui/license-name") return licenseName;
        if (name === "@/components/login-title") return load("login-title");
        if (name === "@/components/completion-titles")
          return { useCompletionTitles: () => ({}) };
        if (name === "@/lib/ui/completion-title")
          return load("completion-title");
        return name === "next-intl"
          ? intl
          : name === "@/components/unread-badge"
            ? load("unread-badge")
            : name === "@/lib/data/profile"
              ? {
                  markPlayerTitlesSeen: async () => {
                    throw new Error(
                      "Use an explicit title acknowledgement adapter in isolated tests"
                    );
                  }
                }
              : require(name);
      }
    }
  );
  return exports;
}
export const playerTitles = load("player-title");
