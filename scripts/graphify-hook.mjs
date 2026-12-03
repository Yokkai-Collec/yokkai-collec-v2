import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";

if (existsSync("graphify-out/graph.json")) {
  const result = spawnSync("graphify", process.argv.slice(2), {
    stdio: "inherit",
    windowsHide: true
  });
  if (result.error?.code !== "ENOENT") {
    if (result.error) console.error(`Graphify: ${result.error.message}`);
    process.exitCode = result.status ?? 1;
  }
}
