import { resolve } from "node:path";

import { realWorld } from "../../../packages/world/src/real";
import { buildAndroidRelease } from "./android";

const USAGE =
  "usage: bun apps/phone/src/android-beta.ts <version code, a whole number higher than the last one shipped>";

const repo = resolve(import.meta.dir, "../../..");
const asked = process.argv.slice(2);

const fail = (why: string, code: number): never => {
  process.stderr.write(`${why}\n`);
  process.exit(code);
};

if (asked.length !== 1) fail(USAGE, 2);
const built = await buildAndroidRelease(realWorld(), {
  repo,
  node: Bun.which("node"),
  versionCode: asked[0]!,
});
if (built.kind === "refused") fail(built.why, 1);
else process.stdout.write(`${built.apk}\n`);
