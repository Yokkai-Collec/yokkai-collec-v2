import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
  rmdirSync
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("the CI shard command executes every fixture once and propagates a failing shard", () => {
  const { scripts } = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8")
  );
  assert.equal(scripts["test:shard"], "node --test --test-concurrency=2");
  const directory = mkdtempSync(join(tmpdir(), "yokkai-test-shards-"));
  const files = Array.from({ length: 8 }, (_, index) =>
    join(directory, `${index + 1}.test.mjs`)
  );
  try {
    files.forEach((file, index) =>
      writeFileSync(
        file,
        `
      import test from 'node:test';
      import assert from 'node:assert/strict';
      console.log('SHARD_FIXTURE_${index + 1}');
      test('fixture', () => assert.ok(!(process.env.YOKKAI_SHARD_FAIL === 'yes' && ${index + 1} === 1)));
    `
      )
    );
    const seen = [];
    let failingShard;
    const childEnv = { ...process.env };
    // The fixture starts a new top-level runner, not a child of this test file.
    delete childEnv.NODE_TEST_CONTEXT;
    const run = (shard, fail = false) =>
      spawnSync(
        process.execPath,
        ["--test", "--test-concurrency=2", `--test-shard=${shard}/4`, ...files],
        {
          encoding: "utf8",
          timeout: 30000,
          env: { ...childEnv, YOKKAI_SHARD_FAIL: fail ? "yes" : "no" }
        }
      );
    for (let shard = 1; shard <= 4; shard++) {
      const result = run(shard);
      assert.equal(result.status, 0, result.stderr || result.stdout);
      const ids = [...result.stdout.matchAll(/SHARD_FIXTURE_(\d+)/g)].map(
        match => Number(match[1])
      );
      assert.ok(ids.length > 0);
      if (ids.includes(1)) failingShard = shard;
      seen.push(...ids);
    }
    assert.deepEqual(
      seen.sort((a, b) => a - b),
      [1, 2, 3, 4, 5, 6, 7, 8]
    );
    assert.equal(run(failingShard, true).status, 1);
  } finally {
    for (const file of files) unlinkSync(file);
    rmdirSync(directory);
  }
});
