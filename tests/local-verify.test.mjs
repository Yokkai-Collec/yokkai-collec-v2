import assert from "node:assert/strict";
import test from "node:test";
import {
  readFileSync,
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  existsSync
} from "node:fs";
import { spawnSync, execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, delimiter, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { dockerWarning } from "../scripts/verify.mjs";

const read = file =>
  readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

test("verify is unique, preserves all gates and builds only with dummy public configuration", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.scripts.verify, "node scripts/verify.mjs");
  assert.equal(pkg.scripts["verify:quick"], "node scripts/ci.mjs --quick");
  const ci = read("scripts/ci.mjs");
  for (const gate of [
    "--audit-level=high",
    "--noEmit",
    "format:check",
    "design-system-production.mjs",
    "migration-security.test.mjs",
    "next/dist/bin/next"
  ])
    assert.ok(ci.includes(gate), gate);
  assert.ok(ci.includes('git", ["ls-files'));
  assert.ok(
    ci.includes(
      'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:"sb_publishable_ci_dummy"'
    ) ||
      /NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:\s*"sb_publishable_ci_dummy"/.test(
        ci
      )
  );
  assert.match(read("scripts/verify.mjs"), /merge-base[\s\S]*--is-ancestor/);
  assert.match(read("scripts/verify.mjs"), /VERIFY ECHEC/);
  assert.match(read("scripts/ci-db.mjs"), /Docker distant refusé/);
  const workflow = read(".github/workflows/ci.yml");
  assert.match(workflow, /on:\s*\n\s+push:/);
  assert.match(workflow, /pull_request:/);
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(
    read("AGENTS.md"),
    /Avant toute migration VPS liée à une PR et avant sa fusion, exiger une CI GitHub Actions verte sur la branche à jour avec `origin\/master`\./
  );
  assert.match(
    read("AGENTS.md"),
    /Si la facturation bloque le démarrage des jobs, la \[CI locale complète\].*doit réussir avant ces deux opérations\./
  );
  const localProcedure = read("docs/verification-locale.md");
  assert.match(
    localProcedure,
    /Si le filtre renvoie \x60sql=true\x60.*Docker indisponible bloque alors la validation\./
  );
  assert.match(
    localProcedure,
    /Tout échec ou contrôle omis bloque migration et fusion\./
  );
  assert.equal(read("CLAUDE.md").trim(), "@AGENTS.md");
});

test("Docker absent or unreachable is an explicit warning, never a silent SQL success", () => {
  assert.equal(dockerWarning({ status: 0 }), null);
  for (const result of [
    { status: 1 },
    { status: null, error: { code: "ENOENT" } },
    { status: null, error: { code: "ETIMEDOUT" } }
  ])
    assert.match(
      dockerWarning(result),
      /AVERTISSEMENT[\s\S]*PostgreSQL 17 et concurrence NON EXECUTES/
    );
});

test("real pre-push rejects master and allows branches without running checks", () => {
  const bash =
    process.platform === "win32"
      ? "C:\\Program Files\\Git\\bin\\bash.exe"
      : "/bin/sh";
  const dir = mkdtempSync(join(tmpdir(), "yokkai-prepush-"));
  assert.ok(
    resolve(dir).startsWith(join(resolve(tmpdir()), "yokkai-prepush-"))
  );
  try {
    execFileSync("git", ["init", "-q", dir]);
    const bin = join(dir, "bin"),
      log = join(dir, "ran");
    mkdirSync(bin);
    writeFileSync(
      join(bin, "npm"),
      '#!/bin/sh\nprintf "%s\\n" "$*" > ran\ntest -z "${GIT_DIR-}${GIT_WORK_TREE-}${GIT_INDEX_FILE-}" || exit 19\nexit 17\n',
      { mode: 0o755 }
    );
    const hook = fileURLToPath(
      new URL("../.githooks/pre-push", import.meta.url)
    );
    const env = {
      ...process.env,
      PATH: bin + delimiter + process.env.PATH,
      GIT_DIR: join(dir, ".git"),
      GIT_WORK_TREE: dir,
      GIT_INDEX_FILE: join(dir, ".git", "index")
    };
    const master = spawnSync(bash, [hook], {
      cwd: dir,
      env,
      input: "refs/heads/master a refs/heads/master b\n",
      encoding: "utf8"
    });
    assert.equal(master.status, 1, master.stderr);
    assert.equal(existsSync(log), false);
    const branch = spawnSync(bash, [hook], {
      cwd: dir,
      env,
      input: "refs/heads/wz/test a refs/heads/wz/test b\n",
      encoding: "utf8"
    });
    assert.equal(branch.status, 0, branch.stderr);
    assert.equal(existsSync(log), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
