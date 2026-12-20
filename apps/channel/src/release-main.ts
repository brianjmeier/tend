import { resolve } from "node:path";

import { realWorld } from "../../../packages/world/src/real";
import { madeApp } from "./index";
import {
  releaseAskedOf,
  releaseBuild,
  releaseSign,
  type Make,
} from "./release";
import { channelOf } from "./run";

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

const channel = channelOf(world, {
  repo,
  platform: process.platform,
  arch: process.arch,
  uid: process.getuid?.() ?? -1,
  bun: process.execPath,
  bunVersion: Bun.version,
});
if (typeof channel === "string") {
  process.stderr.write(`${channel}\n`);
  process.exit(2);
}

const CODESIGN = "/usr/bin/codesign";

const make: Make = (feed, publicKey) =>
  madeApp(
    world,
    {
      repo,
      bun: channel.bun,
      env: channel.env,
      cargo: Bun.which("cargo"),
      codesign: CODESIGN,
    },
    { kind: "release", feed, publicKey },
  );

const released =
  command.stage === "build"
    ? await releaseBuild(world, channel, command.asked, make, say)
    : await releaseSign(
        world,
        channel,
        command.asked,
        { codesign: CODESIGN, xcrun: "/usr/bin/xcrun" },
        command.stage,
        say,
      );

process.exit(released ? 0 : 1);
