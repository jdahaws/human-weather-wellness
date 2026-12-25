#!/usr/bin/env node
/**
 * Seeds local Wrangler R2 emulation (`--local`) with generated files from ../dist-data/v1/
 * (or synthetic ones from ../dist-data/mock/v1/ with `--mock`)
 * so `wrangler dev` immediately serves realistic ETL outputs.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const workerDir = path.resolve(__dirname, "..");
const distDataDir = path.resolve(
  workerDir,
  "..",
  "dist-data",
  process.argv.includes("--mock") ? "mock" : ""
);
const v1Dir = path.join(distDataDir, "v1");

if (!fs.existsSync(v1Dir)) {
  console.error(`Missing ${v1Dir}. Run \`uv run hww-etl run --mock\` in etl/ first and seed with \`-- --mock\`, or do a live run.`);
  process.exit(1);
}

function walk(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walk(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

const files = walk(v1Dir).sort();
for (const file of files) {
  const key = path.relative(distDataDir, file).split(path.sep).join("/");
  const contentType = key.endsWith(".csv")
    ? "text/csv; charset=utf-8"
    : "application/json; charset=utf-8";
  console.log(`Seeding local R2: hww-data/${key}`);
  execFileSync(
    "npx",
    [
      "wrangler",
      "r2",
      "object",
      "put",
      `hww-data/${key}`,
      "--file",
      file,
      "--content-type",
      contentType,
      "--local",
    ],
    { cwd: workerDir, stdio: "inherit" }
  );
}
const cacheDir = path.join(workerDir, ".wrangler", "state", "v3", "cache");
if (fs.existsSync(cacheDir)) {
  fs.rmSync(cacheDir, { recursive: true, force: true });
  console.log("Cleared local Wrangler edge cache.");
}
console.log(`Seeded ${files.length} objects into local R2.`);
