import { execFileSync, spawn } from "node:child_process";
import { closeSync, mkdirSync, openSync } from "node:fs";

function refreshGraph() {
  if (process.env.CI === "true" || process.env.GRAPHIFY_SKIP_HOOK === "1") {
    return;
  }

  const changedPaths = execFileSync(
    "git",
    [
      "diff-tree",
      "--root",
      "-m",
      "--no-commit-id",
      "--name-only",
      "--no-renames",
      "-r",
      "-z",
      "HEAD"
    ],
    { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }
  ).split("\0");
  const sourceExtension = /\.(?:[cm]?[jt]sx?|css|sql|py|sh|json|ya?ml)$/i;
  if (
    !changedPaths.some(
      path => !path.startsWith("graphify-out/") && sourceExtension.test(path)
    )
  ) {
    return;
  }

  mkdirSync("graphify-out", { recursive: true });
  const log = openSync("graphify-out/refresh.log", "a");
  try {
    const child = spawn("graphify", ["update", "."], {
      detached: true,
      windowsHide: true,
      stdio: ["ignore", log, log],
      env: { ...process.env, GRAPHIFY_OUT: "graphify-out" }
    });
    child.once("error", error => {
      if (error.code !== "ENOENT") console.error(`Graphify: ${error.message}`);
    });
    child.unref();
  } finally {
    closeSync(log);
  }
}

try {
  refreshGraph();
} catch (error) {
  console.error(`Graphify: ${error.message}`);
}
