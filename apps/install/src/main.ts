import { resolve } from "node:path";

import { realWorld } from "../../../packages/world/src/real";
import { installerFor, runInstallCli } from "./host";

const installer = installerFor({
  world: realWorld(),
  repo: resolve(import.meta.dir, "../../.."),
  platform: process.platform,
  arch: process.arch,
  uid: process.getuid?.() ?? -1,
  bun: process.execPath,
  bunVersion: Bun.version,
  which: (name) => Bun.which(name),
  out: (line) => {
    process.stdout.write(`${line}\n`);
  },
  err: (line) => {
    process.stderr.write(`${line}\n`);
  },
});

if (typeof installer === "string") {
  process.stderr.write(`${installer}\n`);
  process.exit(2);
}

process.exit(await runInstallCli(installer, process.argv.slice(2)));
