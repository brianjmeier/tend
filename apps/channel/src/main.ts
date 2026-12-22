import { resolve } from "node:path";

import { realWorld } from "../../../packages/world/src/real";
import { channelOf, type ChannelAsked } from "./run";
import {
  LOCAL_UPDATES_HOSTNAME,
  LOCAL_UPDATES_PORT,
  madeApp,
  publish,
  recordLanded,
  startInstall,
  testMode,
  uninstallServer,
  type Built,
} from "./index";
import { listenLoopback, updatesServed } from "./server";

const USAGE =
  "usage: bun run apps/channel/src/main.ts start [--full | --untested] | publish <version> [--full | --untested] | landed | serve --directory <folder> | serve --uninstall";

const world = realWorld();
const repo = resolve(import.meta.dir, "../../..");
const say = (line: string): void => {
  process.stdout.write(`${line}\n`);
};
const asked: ChannelAsked = {
  repo,
  platform: process.platform,
  arch: process.arch,
  uid: process.getuid?.() ?? -1,
  bun: process.execPath,
  bunVersion: Bun.version,
};
const channel = channelOf(world, asked);
if (typeof channel === "string") {
  process.stderr.write(`${channel}\n`);
  process.exit(2);
}

const [verb, ...args] = process.argv.slice(2);

const build = async (): Promise<Built> => {
  const made = await madeApp(
    world,
    {
      repo,
      bun: channel.bun,
      env: channel.env,
      cargo: Bun.which("cargo"),
      codesign: "/usr/bin/codesign",
    },
    { kind: "local" },
  );
  return made.kind === "refused"
    ? made
    : { kind: "built", build: made.build, app: made.app };
};

if (verb === "start") {
  const mode = testMode(args);
  if (mode !== "changed" && mode !== "full" && mode !== "untested") {
    process.stderr.write(`${mode}\n`);
    process.exit(2);
  }
  const started = await startInstall(world, channel, mode);
  if (started.kind === "refused") {
    process.stderr.write(`${started.why}\n`);
    process.exit(1);
  }
  say(`Publishing ${started.version} in the background; follow ${started.log}`);
} else if (verb === "publish" && args[0] !== undefined) {
  const mode = testMode(args.slice(1));
  if (mode !== "changed" && mode !== "full" && mode !== "untested") {
    process.stderr.write(`${mode}\n`);
    process.exit(2);
  }
  process.exit(
    (await publish(world, channel, args[0], mode, build, say)) ? 0 : 1,
  );
} else if (verb === "landed" && args.length === 0) {
  process.exit((await recordLanded(world, channel, say)) ? 0 : 1);
} else if (verb === "serve" && args.length === 1 && args[0] === "--uninstall") {
  say(
    await uninstallServer({
      world,
      launchctl: channel.tools.launchctl,
      uid: channel.machine.uid,
      home: channel.machine.home,
      env: channel.env,
    }),
  );
} else if (verb === "serve" && args.length === 2 && args[0] === "--directory") {
  const bound = listenLoopback(
    LOCAL_UPDATES_HOSTNAME,
    LOCAL_UPDATES_PORT,
    updatesServed(world.files, args[1]!),
  );
  if (bound.kind === "refused") {
    process.stderr.write(`${bound.why}\n`);
    process.exit(2);
  }
  say(`Serving ${args[1]} at http://${LOCAL_UPDATES_HOSTNAME}:${bound.port}`);
} else {
  process.stderr.write(`${USAGE}\n`);
  process.exit(2);
}
