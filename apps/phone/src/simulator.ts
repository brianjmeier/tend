import { confOf } from "../../pack/src/app";
import {
  handedOn,
  outputWords,
  succeeded,
  type Command,
  type Output,
} from "../../../packages/world/src/index";
import { jsonOf, refused, type Found, type Refused } from "./answers";
import { appOf, HANDED_ON, SCHEME, type PhoneWorld } from "./build";

export type Device = {
  readonly key: "iphone" | "ipad";
  readonly name: string;
  readonly type: string;
};

export const DEVICES: readonly Device[] = [
  { key: "iphone", name: "Tend iPhone", type: "iPhone 17" },
  { key: "ipad", name: "Tend iPad", type: "iPad Air 11-inch (M3)" },
];

export const deviceOf = (key: string): Device | null =>
  DEVICES.find((device) => device.key === key) ?? null;

export type StartAsked = {
  readonly repo: string;
  readonly xcrun: string;
  readonly device: Device;
};

export type OpenAsked = {
  readonly xcrun: string;
  readonly device: Device;
  readonly link: string;
};

export type Started =
  | {
      readonly kind: "started";
      readonly name: string;
      readonly udid: string;
      readonly made: boolean;
    }
  | Refused;

export type Opened =
  | { readonly kind: "opened"; readonly name: string; readonly udid: string }
  | Refused;

type Listed = {
  readonly name: string;
  readonly udid: string;
  readonly state: string;
  readonly isAvailable: boolean;
};

type DeviceType = { readonly name: string; readonly identifier: string };

type Runtime = {
  readonly identifier: string;
  readonly version: string;
  readonly platform: string;
  readonly isAvailable: boolean;
  readonly supportedDeviceTypes: readonly DeviceType[];
};

type Simctl = (args: readonly string[]) => Promise<Output>;

const BOOTED = "Booted";

const simctlOf = (world: PhoneWorld, xcrun: string): Simctl => {
  const env = handedOn(world.env, HANDED_ON);
  return (args) =>
    world.processes.run(
      {
        program: xcrun,
        args: ["simctl", ...args],
        cwd: "/",
        env,
        stdin: new Uint8Array(),
      } satisfies Command,
      null,
    );
};

const listed = async (
  simctl: Simctl,
  device: Device,
): Promise<Found<Listed | null>> => {
  const output = await simctl(["list", "devices", "--json"]);
  if (!succeeded(output))
    return refused(
      `The simulator's devices could not be listed: ${outputWords(output)}`,
    );
  const devices = jsonOf<{
    readonly devices: Readonly<Record<string, readonly Listed[]>>;
  }>(output, "simctl's list of devices");
  if (devices.kind === "refused") return devices;
  const held = Object.values(devices.value.devices)
    .flat()
    .find((one) => one.name === device.name && one.isAvailable);
  return { kind: "found", value: held ?? null };
};

const newest = (one: Runtime, other: Runtime): number => {
  const parts = (version: string) => version.split(".").map(Number);
  const [mine, theirs] = [parts(one.version), parts(other.version)];
  const differs = mine
    .map((part, at) => (theirs[at] ?? 0) - part)
    .find((difference) => difference !== 0);
  return differs ?? theirs.length - mine.length;
};

const made = async (simctl: Simctl, device: Device): Promise<Found<string>> => {
  const output = await simctl(["list", "runtimes", "--json"]);
  if (!succeeded(output))
    return refused(
      `The simulator's runtimes could not be listed: ${outputWords(output)}`,
    );
  const runtimes = jsonOf<{ readonly runtimes: readonly Runtime[] }>(
    output,
    "simctl's list of runtimes",
  );
  if (runtimes.kind === "refused") return runtimes;
  const ios = runtimes.value.runtimes
    .filter((runtime) => runtime.platform === "iOS" && runtime.isAvailable)
    .sort(newest);
  const offer = ios.flatMap((runtime) =>
    runtime.supportedDeviceTypes
      .filter((type) => type.name === device.type)
      .map((type) => ({ runtime, type })),
  )[0];
  if (offer === undefined) {
    const offered = ios
      .map(
        (one) =>
          `iOS ${one.version} offers ${one.supportedDeviceTypes.map((type) => type.name).join(", ")}`,
      )
      .join("; ");
    return refused(
      `No iOS runtime on this Mac offers an ${device.type} to make ${device.name} from.${offered === "" ? "" : ` ${offered}.`}`,
    );
  }
  const created = await simctl([
    "create",
    device.name,
    offer.type.identifier,
    offer.runtime.identifier,
  ]);
  if (!succeeded(created))
    return refused(`${device.name} was not made: ${outputWords(created)}`);
  return {
    kind: "found",
    value: new TextDecoder().decode(created.stdout).trim(),
  };
};

export const startOn = async (
  world: PhoneWorld,
  asked: StartAsked,
): Promise<Started> => {
  const { device } = asked;
  const conf = await confOf(world.files, asked.repo);
  if (typeof conf === "string") return refused(conf);
  const app = appOf(asked.repo, conf);
  if ((await world.files.kind(`${app}/Info.plist`)).kind !== "file")
    return refused(`${app} is not built: run bun run build:phone-sim first.`);
  const simctl = simctlOf(world, asked.xcrun);
  const held = await listed(simctl, device);
  if (held.kind === "refused") return held;
  const udid =
    held.value === null
      ? await made(simctl, device)
      : ({ kind: "found", value: held.value.udid } as const);
  if (udid.kind === "refused") return udid;
  const steps: readonly (readonly [readonly string[], string])[] = [
    [["bootstatus", udid.value, "-b"], `${device.name} did not boot`],
    [
      ["install", udid.value, app],
      `${conf.name} was not installed in ${device.name}`,
    ],
    [
      ["launch", "--terminate-running-process", udid.value, conf.identifier],
      `${conf.name} did not start in ${device.name}`,
    ],
  ];
  for (const [args, failed] of steps) {
    const output = await simctl(args);
    if (!succeeded(output)) return refused(`${failed}: ${outputWords(output)}`);
  }
  return {
    kind: "started",
    name: device.name,
    udid: udid.value,
    made: held.value === null,
  };
};

const ofScheme = (link: string): boolean => {
  try {
    return new URL(link).protocol === `${SCHEME}:`;
  } catch {
    return false;
  }
};

export const openOn = async (
  world: PhoneWorld,
  asked: OpenAsked,
): Promise<Opened> => {
  const { device, link } = asked;
  if (!ofScheme(link))
    return refused(
      `${JSON.stringify(link)} is not a ${SCHEME}:// link, and the app opens only those.`,
    );
  const simctl = simctlOf(world, asked.xcrun);
  const held = await listed(simctl, device);
  if (held.kind === "refused") return held;
  if (held.value === null || held.value.state !== BOOTED)
    return refused(
      `${device.name} is not running: start it with bun run start:phone-sim ${device.key}.`,
    );
  const output = await simctl(["openurl", held.value.udid, link]);
  if (!succeeded(output))
    return refused(
      `The link was not opened in ${device.name}: ${outputWords(output)}`,
    );
  return { kind: "opened", name: device.name, udid: held.value.udid };
};
