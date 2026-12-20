import { resolve } from "node:path";

import { realWorld } from "../../../packages/world/src/real";
import {
  ANDROID_DEVICES,
  androidDeviceOf,
  buildForAndroid,
  openAndroidOn,
  startAndroidOn,
} from "./android";
import { buildForSimulator } from "./build";
import { DEVICES, deviceOf, openOn, startOn } from "./simulator";

const KEYS = DEVICES.map((device) => device.key).join("|");
const ANDROID_KEYS = ANDROID_DEVICES.map((device) => device.key).join("|");

const USAGE = `usage: bun run build:phone-sim
       bun run start:phone-sim ${KEYS}
       bun run open:phone-sim ${KEYS} tend://…
       bun run build:phone-android
       bun run start:phone-android ${ANDROID_KEYS}
       bun run open:phone-android ${ANDROID_KEYS} tend://…`;

const XCRUN = "/usr/bin/xcrun";

const PLUTIL = "/usr/bin/plutil";

const CODESIGN = "/usr/bin/codesign";

const repo = resolve(import.meta.dir, "../../..");
const world = realWorld();
const [verb, key, link, ...rest] = process.argv.slice(2);
const device = deviceOf(key ?? "");
const androidDevice = androidDeviceOf(key ?? "");

const fail = (why: string, code: number): never => {
  process.stderr.write(`${why}\n`);
  process.exit(code);
};

if (verb === "build" && key === undefined) {
  const built = await buildForSimulator(world, {
    repo,
    node: Bun.which("node"),
    plutil: PLUTIL,
    codesign: CODESIGN,
  });
  if (built.kind === "refused") fail(built.why, 1);
  else process.stdout.write(`${built.app}\n`);
} else if (verb === "start" && device !== null && link === undefined) {
  const started = await startOn(world, { repo, xcrun: XCRUN, device });
  if (started.kind === "refused") fail(started.why, 1);
  else
    process.stdout.write(
      `${started.made ? "made, started" : "started"} ${started.name} (${started.udid})\n`,
    );
} else if (
  verb === "open" &&
  device !== null &&
  link !== undefined &&
  rest.length === 0
) {
  const opened = await openOn(world, { xcrun: XCRUN, device, link });
  if (opened.kind === "refused") fail(opened.why, 1);
  else
    process.stdout.write(
      `opened the link in ${opened.name} (${opened.udid})\n`,
    );
} else if (verb === "build-android" && key === undefined) {
  const built = await buildForAndroid(world, { repo, node: Bun.which("node") });
  if (built.kind === "refused") fail(built.why, 1);
  else process.stdout.write(`${built.apk}\n`);
} else if (
  verb === "start-android" &&
  androidDevice !== null &&
  link === undefined
) {
  const started = await startAndroidOn(world, {
    repo,
    adb: Bun.which("adb"),
    device: androidDevice,
  });
  if (started.kind === "refused") fail(started.why, 1);
  else process.stdout.write(`started ${started.name} (${started.serial})\n`);
} else if (
  verb === "open-android" &&
  androidDevice !== null &&
  link !== undefined &&
  rest.length === 0
) {
  const opened = await openAndroidOn(world, {
    adb: Bun.which("adb"),
    device: androidDevice,
    link,
  });
  if (opened.kind === "refused") fail(opened.why, 1);
  else
    process.stdout.write(
      `opened the link in ${opened.name} (${opened.serial})\n`,
    );
} else {
  fail(USAGE, 2);
}
