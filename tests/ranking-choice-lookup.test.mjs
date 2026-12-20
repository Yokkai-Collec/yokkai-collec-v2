import { licenseName } from "./helpers/license-name.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function load(path, dependencies) {
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(readFileSync(path, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX
      }
    }).outputText,
    {
      exports,
      AbortSignal,
      AbortController,
      setTimeout: fn => {
        fn();
      },
      clearTimeout: () => {},
      require: name => {
        if (name === "@/lib/ui/license-name") return licenseName;
        assert(name in dependencies, name);
        return dependencies[name];
      }
    }
  );
  return exports;
}

test("License search keeps matching neighbors, cancels stale queries and selects the exact match with Enter", async () => {
  const rows = [
    { binderKey: "j2", license: "JUJUTSU KAISEN MODULO", total: 9 },
    { binderKey: "j1", license: "JUJUTSU KAISEN", total: 57 }
  ];
  const calls = [],
    slots = [];
  let index = 0,
    selected = null;
  const react = {
    useState(initial) {
      const n = index++;
      if (!(n in slots)) slots[n] = initial;
      return [
        slots[n],
        value => {
          slots[n] = typeof value === "function" ? value(slots[n]) : value;
        }
      ];
    },
    useRef(value) {
      return { current: value };
    },
    useEffect(fn, deps) {
      const n = index++,
        prev = slots[n];
      if (!prev || deps.some((v, i) => !Object.is(v, prev.deps[i]))) {
        prev?.cleanup?.();
        slots[n] = { deps, cleanup: fn() };
      }
    }
  };
  const jsx = (type, props) => ({ type, props });
  const { LicenseRankingChoice } = load(
    "components/license-ranking-choice.tsx",
    {
      react,
      "react/jsx-runtime": { jsx, jsxs: jsx },
      "next-intl": { useTranslations: () => key => key },
      "./community-ranking.module.css": { default: {} },
      "@/lib/ui/binder-identity": { binderIdentity: item => item.binderKey },
      "@/lib/ui/select-typeahead": {
        normalizeChoiceLabel: s => s.toLowerCase()
      },
      "@/lib/leaderboard/choices": {
        getRankingLicenseChoices: request =>
          new Promise(resolve => calls.push({ request, resolve }))
      }
    }
  );
  const walk = node =>
    Array.isArray(node)
      ? node.flatMap(walk)
      : node?.props
        ? [node, ...walk(node.props.children)]
        : [];
  const render = () => {
    index = 0;
    const nodes = walk(
      LicenseRankingChoice({
        category: "ANIME/MANGA",
        selected,
        revision: 0,
        onSelect: value => {
          selected = value;
        }
      })
    );
    const input = nodes.find(node => node.props.role === "combobox").props;
    return {
      input,
      options: nodes.filter(node => node.props.role === "option"),
      key: key =>
        input.onKeyDown({ key, nativeEvent: {}, preventDefault() {} }),
      clear: () => nodes.find(n => n.type === "button").props.onClick()
    };
  };
  const type = text => render().input.onChange({ target: { value: text } });
  assert.equal(render().input["aria-expanded"], false);
  assert.equal(calls.length, 0);
  type("j");
  type("jujutsu kaisen");
  render();
  assert.equal(calls[0].request.signal.aborted, true);
  assert.equal(calls.length, 2);
  const { request } = calls[1];
  assert.equal(request.query, "jujutsu kaisen");
  assert.equal(request.category, "ANIME/MANGA");
  assert.equal(request.pageSize, 72);
  calls[1].resolve({ items: rows, total: 2 });
  await Promise.resolve();
  calls[0].resolve({
    items: [{ binderKey: "stale", license: "JoJo" }],
    total: 1
  });
  await Promise.resolve();
  const results = render();
  assert.deepEqual(
    results.options.map(item => item.props.children[0].props.children),
    ["Jujutsu Kaisen", "Jujutsu Kaisen Modulo"]
  );
  assert.equal(rows[1].license, "JUJUTSU KAISEN");
  results.key("ArrowDown");
  assert.equal(
    render().input["aria-activedescendant"],
    render().options[1].props.id
  );
  render().key("ArrowUp");
  render().key("Enter");
  assert.equal(selected.binderKey, "j1");
  assert.equal(render().input.value, "Jujutsu Kaisen");
  assert.equal(render().input["aria-expanded"], false);
  render().clear();
  assert.equal(selected, null);
});

test("Superseded keyboard lookup aborts its HTTP read while retaining the timeout signal", async () => {
  let requestSignal, timeoutSignal, args;
  const timeout = new AbortController(),
    lookup = new AbortController();
  const { getRankingLicenseChoices } = load("lib/leaderboard/choices.ts", {
    "@/utils/supabase/client": {
      createClient: () => ({
        rpc: (name, parameters) => {
          assert.equal(name, "get_ranking_license_choices");
          args = parameters;
          return {
            abortSignal: signal => {
              requestSignal = signal;
              return Promise.resolve({
                data: { items: [], total: 0 },
                error: null
              });
            }
          };
        }
      })
    },
    "@/lib/data/read-request": {
      readRequest: fn => {
        timeoutSignal = timeout.signal;
        return fn(timeoutSignal);
      }
    },
    "@/lib/data/binders": { stableBindersEnabled: () => true }
  });
  await getRankingLicenseChoices({
    prefix: "ju",
    category: "ANIME/MANGA",
    signal: lookup.signal
  });
  assert.equal(args.p_limit, 72);
  assert.equal(args.p_prefix, "ju");
  assert.equal(args.p_category, "ANIME/MANGA");
  assert.equal(requestSignal.aborted, false);
  lookup.abort();
  assert.equal(requestSignal.aborted, true);
  await getRankingLicenseChoices({
    prefix: "n",
    signal: new AbortController().signal
  });
  assert.equal(requestSignal.aborted, false);
  timeout.abort();
  assert.equal(requestSignal.aborted, true);
});
