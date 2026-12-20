import { resolve } from "node:path";

import { handedOn } from "../../../packages/world/src/index";
import {
  exchangeDirectories,
  realWorld,
} from "../../../packages/world/src/real";
import { channelOf } from "../../channel/src/run";
import { rollback } from "./rollback";

const world = realWorld();
const channel = channelOf(world, {
  repo: resolve(import.meta.dir, "../../.."),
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

const env = handedOn(world.env, [
  "PATH",
  "HOME",
  "TMPDIR",
  "XDG_RUNTIME_DIR",
  "DBUS_SESSION_BUS_ADDRESS",
]);
const files = { ...world.files, exchange: exchangeDirectories };
const code = await rollback(
  { ...world, files },
  { ...channel, env, tools: { ...channel.tools, open: "/usr/bin/open" } },
  process.argv.slice(2),
  (to, line) => {
    const stream = to === "out" ? process.stdout : process.stderr;
    stream.write(`${line}\n`);
  },
);
process.exit(code);
