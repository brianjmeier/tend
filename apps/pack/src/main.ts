import { resolve } from "node:path";

import { realWorld } from "../../../packages/world/src/real";
import { packApp, startWindowBuild } from "./app";
import { built, hostTarget, MANIFEST, planOf } from "./index";

const USAGE = "usage: bun run build [--dirty | --candidate]";

const args = process.argv.slice(2);
if (
  args.length > 1 ||
  (args.length === 1 && args[0] !== "--dirty" && args[0] !== "--candidate")
) {
  process.stderr.write(`${USAGE}\n`);
  process.exit(2);
}

const repo = resolve(import.meta.dir, "../../..");
const world = realWorld();
const target = hostTarget(process.platform, process.arch);
if (target === null) {
  process.stderr.write(
    `bun run build supports macOS arm64, Linux x64 and Linux arm64, and this machine is ${process.platform} on ${process.arch}.\n`,
  );
  process.exit(2);
}

const planned = await planOf(world, {
  repo,
  out: `${repo}/.cache/tend/build`,
  bun: process.execPath,
  dirty: args[0] === "--dirty",
  named: args[0] === "--candidate" ? "by-cut" : "by-source",
});
if (planned.kind === "refused") {
  process.stderr.write(`${planned.why}\n`);
  process.exit(2);
}

const cargo = Bun.which("cargo");
const [packed, windowBuilt] = await Promise.all([
  built(world, planned.plan),
  startWindowBuild(world, repo, cargo, { kind: "local" }),
]);

if (packed.kind === "refused") {
  process.stderr.write(`${packed.why}\n`);
  process.exit(2);
}

for (const failed of packed.failed)
  process.stderr.write(`${failed.folder} was not built: ${failed.why}\n`);

const app = await packApp(world, packed, {
  repo,
  target: target.folder,
  cargo,
  codesign: "/usr/bin/codesign",
  windowBuilt,
});
if (app.kind === "refused") {
  process.stderr.write(`${app.why}\n`);
  process.exit(packed.failed.length === 0 ? 2 : 1);
}

for (const file of [...app.manifest.files, ...app.manifest.archives])
  process.stdout.write(`${String(file.bytes).padStart(10)}  ${file.path}\n`);
process.stdout.write(
  `built ${app.manifest.build} in ${packed.at}, listed in ${MANIFEST}, with ${app.app}\n`,
);
process.exitCode = packed.failed.length === 0 ? 0 : 1;
