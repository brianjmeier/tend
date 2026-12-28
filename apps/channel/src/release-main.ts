import { resolve } from "node:path";

import { realWorld } from "../../../packages/world/src/real";
import { madeApp } from "./made";
import {
  releaseAskedOf,
  releaseBuild,
  releaseSign,
  type Make,
} from "./release";
import { releaserOf } from "./run";

const world = realWorld();
const repo = resolve(import.meta.dir, "../../..");
const say = (line: string): void => {
  process.stdout.write(`${line}\n`);
};

const command = releaseAskedOf(process.argv.slice(2));
if (command.kind === "refused") {
  process.stderr.write(`${command.why}\n`);
  process.exit(2);
}

const releaser = releaserOf(world, {
  repo,
  machine: { platform: process.platform, arch: process.arch },
  bun: process.execPath,
});

const CODESIGN = "/usr/bin/codesign";

const make: Make = (feed, publicKey) =>
  madeApp(
    world,
    {
      repo,
      bun: releaser.bun,
      env: releaser.env,
      cargo: Bun.which("cargo"),
      codesign: CODESIGN,
    },
    feed,
    publicKey,
  );

const released =
  command.stage === "build"
    ? await releaseBuild(world, releaser, command.asked, make, say)
    : await releaseSign(
        world,
        releaser,
        command.asked,
        { codesign: CODESIGN, xcrun: "/usr/bin/xcrun" },
        command.stage,
        say,
      );

process.exit(released ? 0 : 1);
