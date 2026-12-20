import { describe, expect, test } from "bun:test";

import { FAKE_START, fakeWorld } from "../../../packages/world/src/fake";
import type {
  Command,
  Output,
  Processes,
} from "../../../packages/world/src/index";
import type { PhoneWorld } from "./build";
import { DEVICES, deviceOf, openOn, startOn, type Device } from "./simulator";

const REPO = "/checkout";
const XCRUN = "/usr/bin/xcrun";
const APP = `${REPO}/native/shell/gen/apple/build/arm64-sim/Tend.app`;
const LINK =
  "tend://pair?relay=ws%3A%2F%2F127.0.0.1%3A8787&route=made-up&code=ABCDEFGH&seal=made-up";
const IPHONE = deviceOf("iphone")!;
const IPAD = deviceOf("ipad")!;
const NEW_UDID = "11111111-2222-3333-4444-555555555555";
const HELD_UDID = "AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE";

type Listed = {
  readonly name: string;
  readonly udid: string;
  readonly state: string;
  readonly isAvailable: boolean;
};

const runtime = (
  version: string,
  types: readonly string[],
  isAvailable: boolean,
) => ({
  identifier: `com.apple.CoreSimulator.SimRuntime.iOS-${version.replace(".", "-")}`,
  version,
  platform: "iOS",
  isAvailable,
  supportedDeviceTypes: types.map((name) => ({
    name,
    identifier: `com.apple.CoreSimulator.SimDeviceType.${name.replaceAll(/[^A-Za-z0-9]+/g, "-")}`,
  })),
});

const RUNTIMES = {
  runtimes: [
    runtime("18.4", ["iPhone 16", "iPad Air 11-inch (M2)"], true),
    runtime(
      "26.5",
      [
        "iPhone 17 Pro",
        "iPhone 17",
        "iPad Pro 13-inch (M5)",
        "iPad Air 11-inch (M3)",
      ],
      true,
    ),
    runtime("27.0", ["iPhone 17", "iPad Air 11-inch (M3)"], false),
    {
      ...runtime("26.0", ["Apple Watch Series 11 (46mm)"], true),
      platform: "watchOS",
    },
  ],
};

const encoded = (text: string): Uint8Array => new TextEncoder().encode(text);

const said = (stdout: string, code: number, stderr: string): Output => ({
  exit: { kind: "code", code },
  stdout: encoded(stdout),
  stderr: encoded(stderr),
});

type Setup = {
  readonly listed: readonly Listed[];
  readonly built: boolean;
  readonly failing: string | null;
};

const SETUP: Setup = { listed: [], built: true, failing: null };

type Simulators = {
  readonly devices: Listed[];
  readonly made: {
    readonly name: string;
    readonly type: string;
    readonly runtime: string;
  }[];
  readonly installed: (readonly [string, string])[];
  readonly launched: (readonly [string, string])[];
  readonly opened: (readonly [string, string])[];
};

const benched = async (setup: Setup) => {
  const bench = fakeWorld(FAKE_START);
  bench.env.set("PATH", "/usr/bin:/bin");
  bench.env.set("HOME", "/Users/someone");
  bench.env.set("SIMCTL_CHILD_SECRET", "not handed on");
  await bench.files.writeAtomic(
    `${REPO}/native/shell/tauri.conf.json`,
    encoded(
      JSON.stringify({ productName: "Tend", identifier: "dev.tend.window" }),
    ),
  );
  if (setup.built)
    await bench.files.writeAtomic(`${APP}/Info.plist`, encoded("built"));
  const ran: Command[] = [];
  const simulators: Simulators = {
    devices: setup.listed.map((one) => ({ ...one })),
    made: [],
    installed: [],
    launched: [],
    opened: [],
  };
  const processes: Processes = {
    ...bench.processes,
    run: async (cmd) => {
      ran.push(cmd);
      const verb = cmd.args[1] ?? "";
      if (setup.failing === verb)
        return said(
          "",
          1,
          `simctl ${verb} failed: Unable to boot device in current state`,
        );
      if (verb === "list" && cmd.args[2] === "devices")
        return said(
          JSON.stringify({
            devices: {
              "com.apple.CoreSimulator.SimRuntime.iOS-26-5": simulators.devices,
              "com.apple.CoreSimulator.SimRuntime.iOS-17-0": [],
            },
          }),
          0,
          "",
        );
      if (verb === "list") return said(JSON.stringify(RUNTIMES), 0, "");
      if (verb === "create") {
        const [name, type, runtime] = cmd.args.slice(2) as [
          string,
          string,
          string,
        ];
        simulators.made.push({ name, type, runtime });
        simulators.devices.push({
          name,
          udid: NEW_UDID,
          state: "Shutdown",
          isAvailable: true,
        });
        return said(`${NEW_UDID}\n`, 0, "");
      }
      if (verb === "bootstatus") {
        const at = simulators.devices.findIndex(
          (one) => one.udid === cmd.args[2],
        );
        if (at >= 0)
          simulators.devices[at] = {
            ...simulators.devices[at]!,
            state: "Booted",
          };
      }
      if (verb === "install")
        simulators.installed.push([cmd.args[2]!, cmd.args[3]!]);
      if (verb === "launch")
        simulators.launched.push([cmd.args.at(-2)!, cmd.args.at(-1)!]);
      if (verb === "openurl")
        simulators.opened.push([cmd.args[2]!, cmd.args[3]!]);
      return said("", 0, "");
    },
  };
  const world: PhoneWorld = { files: bench.files, processes, env: bench.env };
  return { world, ran, simulators };
};

const stateOf = (simulators: Simulators, udid: string): string | null =>
  simulators.devices.find((one) => one.udid === udid)?.state ?? null;

const why = (answer: {
  readonly kind: string;
  readonly why?: string;
}): string => {
  if (answer.kind !== "refused" || answer.why === undefined)
    throw new Error(`expected a refusal, and it was ${answer.kind}`);
  return answer.why;
};

describe("Tend's own simulator devices", () => {
  test("are an iPhone and an iPad, named as Tend's own", () => {
    expect(
      DEVICES.map((device: Device) => [device.key, device.name, device.type]),
    ).toEqual([
      ["iphone", "Tend iPhone", "iPhone 17"],
      ["ipad", "Tend iPad", "iPad Air 11-inch (M3)"],
    ]);
    expect(deviceOf("android")).toBeNull();
  });
});

describe("starting the app in a simulator", () => {
  test("a device that is not there is made on the newest iOS runtime that has its kind, then booted, given the app, and the app started", async () => {
    const { ran, simulators, world } = await benched(SETUP);
    const answer = await startOn(world, {
      repo: REPO,
      xcrun: XCRUN,
      device: IPAD,
    });
    expect(answer).toEqual({
      kind: "started",
      name: "Tend iPad",
      udid: NEW_UDID,
      made: true,
    });
    expect(simulators.made).toEqual([
      {
        name: "Tend iPad",
        type: "com.apple.CoreSimulator.SimDeviceType.iPad-Air-11-inch-M3-",
        runtime: "com.apple.CoreSimulator.SimRuntime.iOS-26-5",
      },
    ]);
    expect([
      stateOf(simulators, NEW_UDID),
      simulators.installed,
      simulators.launched,
    ]).toEqual(["Booted", [[NEW_UDID, APP]], [[NEW_UDID, "dev.tend.window"]]]);
    for (const cmd of ran)
      expect(cmd.env).toEqual([
        ["PATH", "/usr/bin:/bin"],
        ["HOME", "/Users/someone"],
      ]);
  });

  test("a device that is there is used as it is, and only a device of that exact name", async () => {
    const listed = [
      {
        name: "iPhone 17",
        udid: "99999999-0000-0000-0000-000000000000",
        state: "Booted",
        isAvailable: true,
      },
      {
        name: "Tend iPhone",
        udid: "77777777-0000-0000-0000-000000000000",
        state: "Shutdown",
        isAvailable: false,
      },
      {
        name: "Tend iPhone",
        udid: HELD_UDID,
        state: "Shutdown",
        isAvailable: true,
      },
    ];
    const { simulators, world } = await benched({ ...SETUP, listed });
    expect(
      await startOn(world, { repo: REPO, xcrun: XCRUN, device: IPHONE }),
    ).toEqual({
      kind: "started",
      name: "Tend iPhone",
      udid: HELD_UDID,
      made: false,
    });
    expect(simulators.made).toEqual([]);
    expect(simulators.devices.map((one) => one.state)).toEqual([
      "Booted",
      "Shutdown",
      "Booted",
    ]);
    expect([simulators.installed, simulators.launched]).toEqual([
      [[HELD_UDID, APP]],
      [[HELD_UDID, "dev.tend.window"]],
    ]);
  });

  test("refuses an app that is not built, before touching a simulator", async () => {
    const { simulators, world } = await benched({ ...SETUP, built: false });
    expect(
      why(await startOn(world, { repo: REPO, xcrun: XCRUN, device: IPHONE })),
    ).toBe(`${APP} is not built: run bun run build:phone-sim first.`);
    expect([
      simulators.made,
      simulators.installed,
      simulators.launched,
    ]).toEqual([[], [], []]);
  });

  test("refuses, naming what there is, when no iOS runtime offers the device's kind", async () => {
    const { world } = await benched(SETUP);
    const odd: Device = {
      key: "iphone",
      name: "Tend iPhone",
      type: "iPhone 3G",
    };
    expect(
      why(await startOn(world, { repo: REPO, xcrun: XCRUN, device: odd })),
    ).toBe(
      "No iOS runtime on this Mac offers an iPhone 3G to make Tend iPhone from. iOS 26.5 offers iPhone 17 Pro, iPhone 17, iPad Pro 13-inch (M5), iPad Air 11-inch (M3); iOS 18.4 offers iPhone 16, iPad Air 11-inch (M2).",
    );
  });

  test("says which step failed and what simctl said", async () => {
    const { world } = await benched({ ...SETUP, failing: "bootstatus" });
    expect(
      why(await startOn(world, { repo: REPO, xcrun: XCRUN, device: IPHONE })),
    ).toBe(
      "Tend iPhone did not boot: simctl bootstatus failed: Unable to boot device in current state",
    );
  });
});

describe("opening a link in the app in a simulator", () => {
  const booted = [
    {
      name: "Tend iPhone",
      udid: HELD_UDID,
      state: "Booted",
      isAvailable: true,
    },
  ];

  test("hands a tend link to the booted device, which opens it in the app", async () => {
    const { simulators, world } = await benched({ ...SETUP, listed: booted });
    expect(
      await openOn(world, { xcrun: XCRUN, device: IPHONE, link: LINK }),
    ).toEqual({ kind: "opened", name: "Tend iPhone", udid: HELD_UDID });
    expect(simulators.opened).toEqual([[HELD_UDID, LINK]]);
  });

  test("refuses a link of another scheme, before touching a simulator", async () => {
    const { simulators, world } = await benched({ ...SETUP, listed: booted });
    for (const link of [
      "https://example.com/pair",
      "tendy://pair?code=ABCDEFGH",
      "not a link",
    ]) {
      expect(
        why(await openOn(world, { xcrun: XCRUN, device: IPHONE, link })),
      ).toBe(
        `${JSON.stringify(link)} is not a tend:// link, and the app opens only those.`,
      );
    }
    expect(simulators.opened).toEqual([]);
  });

  test("refuses a device that is not there or not booted, and says how to start it", async () => {
    const missing = await benched(SETUP);
    expect(
      why(
        await openOn(missing.world, {
          xcrun: XCRUN,
          device: IPHONE,
          link: LINK,
        }),
      ),
    ).toBe(
      "Tend iPhone is not running: start it with bun run start:phone-sim iphone.",
    );
    const shut = await benched({
      ...SETUP,
      listed: [{ ...booted[0]!, state: "Shutdown" }],
    });
    expect(
      why(
        await openOn(shut.world, { xcrun: XCRUN, device: IPHONE, link: LINK }),
      ),
    ).toBe(
      "Tend iPhone is not running: start it with bun run start:phone-sim iphone.",
    );
    expect([
      shut.simulators.opened,
      stateOf(shut.simulators, HELD_UDID),
    ]).toEqual([[], "Shutdown"]);
  });
});
