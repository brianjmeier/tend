import { resolve } from "node:path";

import { realWorld } from "../../../packages/world/src/real";
import { buildForTestFlight } from "./ios-beta-build";

const args = process.argv.slice(2);

if (args.length !== 1) {
  process.stderr.write(
    "usage: bun apps/phone/src/ios-beta.ts <build number>\n",
  );
  process.exit(2);
}

const built = await buildForTestFlight(realWorld(), {
  repo: resolve(import.meta.dir, "../../.."),
  build: args[0]!,
  node: Bun.which("node"),
  xcodegen: Bun.which("xcodegen"),
  xcodebuild: "/usr/bin/xcodebuild",
  plutil: "/usr/bin/plutil",
  codesign: "/usr/bin/codesign",
  unzip: "/usr/bin/unzip",
  security: "/usr/bin/security",
});

if (built.kind === "refused") {
  process.stderr.write(`${built.why}\n`);
  process.exit(1);
}
process.stdout.write(`${built.ipa}\n`);
