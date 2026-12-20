import { resolve } from "node:path";

import { realWorld } from "../../../packages/world/src/real";
import { packApp } from "./app";
import { hostTarget, MANIFEST, pack } from "./index";

const USAGE = "usage: bun run build [--dirty]";

const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && args[0] !== "--dirty")) {
  process.stderr.write(`${USAGE}\n`);
  process.exit(2);
}

const repo = resolve(import.meta.dir, "../../..");
const world = realWorld();
const packed = await pack(world, {
  repo,
  out: `${repo}/.cache/tend/build`,
  bun: process.execPath,
  dirty: args[0] === "--dirty",
});

if (packed.kind === "refused") {
  process.stderr.write(`${packed.why}\n`);
  process.exit(2);
}

for (const failed of packed.failed)
  process.stderr.write(`${failed.folder} was not built: ${failed.why}\n`);

const target = hostTarget(process.platform, process.arch);
if (target === null) {
  process.stderr.write(
    `bun run build supports macOS arm64, Linux x64 and Linux arm64, and this machine is ${process.platform} on ${process.arch}.\n`,
  );
  process.exit(2);
}

const app = await packApp(world, packed, {
  repo,
  target: target.folder,
  cargo: Bun.which("cargo"),
  codesign: "/usr/bin/codesign",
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
process.exit(packed.failed.length === 0 ? 0 : 1);
