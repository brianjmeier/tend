import { $, type Socket } from "bun";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statfsSync,
  writeFileSync,
} from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { loadavg, tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { androidEnv, buildForAndroid } from "../apps/phone/src/android";
import {
  CAMERA_LINE,
  internalsOnly,
  judged,
  LINES,
  type Goes,
  type Hits,
  type Landed,
  type Row,
  type Verdict,
} from "../native/shell/tests/seal/phone/judge";
import { realWorld } from "../packages/world/src/real";
import { type Closers } from "./release/gate";
import { sdkTools, startEmulator } from "./release/android-upgrade";
import { buildForAnyRuntime } from "./release/ios-upgrade";

const ROOT = resolve(import.meta.dir, "..");
const SEAL = join(ROOT, "native/shell/tests/seal");
const HERE = join(SEAL, "phone");
const PAGE = join(ROOT, ".cache/tend/page");
const KEPT = join(ROOT, ".cache/seal-phone");
const PACKAGE = "dev.tend.window";
const SECRET = "seal-parent-secret";
const MOST_LOAD = 30;
const LEAST_FREE_BYTES = 25 * 1024 ** 3;
const REPORT_WAIT_MS = 240_000;
const LATE_LANDINGS_MS = 3_000;
const SEALED_FRAMES = "frame-src 'none'";
const OPENED_FRAMES = "frame-src tauri: 'self'";
const SDK_MISSING = /Xcode Simulator SDK [0-9.]+ is not installed/;
const BED_RELEASE = { version: "0.0.1", number: "1" };

type PlatformName = "ios" | "android";

type Attack = {
  readonly name: string;
  readonly attack: string;
  readonly given: unknown;
  readonly filed: boolean;
};

type Probe = Attack & { readonly on: readonly PlatformName[] };

type Going = Goes & { readonly how: string };

type Plan = {
  readonly ownPolicy: string;
  readonly attacks: readonly Attack[];
  readonly going: readonly Going[];
};

type Framed = {
  readonly name: string;
  readonly html: string;
  readonly framing: "scripted" | "file";
};

type Message =
  | { readonly kind: "report"; readonly rows: readonly Row[] }
  | ({ readonly kind: "landed" } & Landed);

type Mode = "sealed" | "control";

type Listening = {
  readonly report: string;
  readonly reportPort: number;
  readonly netPort: number;
  readonly udpPort: number;
  readonly messages: Message[];
  readonly connections: string[];
  readonly datagrams: { count: number };
  readonly plan: Plan;
  readonly stop: () => void;
};

type Device = { readonly name: string; readonly run: string };

type Platform = {
  readonly name: PlatformName;
  readonly home: string;
  readonly proves: readonly string[];
  readonly skips: ReadonlyMap<string, string>;
  readonly read: (row: Row) => Row;
  readonly app: string;
  readonly built: (mode: Mode) => Promise<void>;
  readonly devices: (mode: Mode) => Promise<readonly Device[]>;
  readonly ranOn: (device: Device, heard: Listening) => Promise<void>;
  readonly stopNow: () => Promise<void>;
};

class Refused extends Error {}

const say = (words: string): void => console.log(words);

const quietEnough = (): void => {
  const [load] = loadavg();
  const { bavail, bsize } = statfsSync(ROOT);
  const free = bavail * bsize;
  if (load === undefined || load >= MOST_LOAD)
    throw new Refused(
      `the phone seal does not start: the Mac's load is ${load?.toFixed(1)}, and it starts only under ${MOST_LOAD}`,
    );
  if (free < LEAST_FREE_BYTES)
    throw new Refused(
      `the phone seal does not start: ${(free / 1024 ** 3).toFixed(0)} GB is free, and its build needs ${LEAST_FREE_BYTES / 1024 ** 3}`,
    );
};

const openedPolicy = (config: string): string => {
  const { app } = JSON.parse(readFileSync(config, "utf8")) as {
    readonly app: { readonly security: { readonly csp: string } };
  };
  if (!app.security.csp.includes(SEALED_FRAMES))
    throw new Error(`${config} holds no ${SEALED_FRAMES}`);
  return app.security.csp.replace(SEALED_FRAMES, OPENED_FRAMES);
};

const reportHeard = async (messages: readonly Message[]): Promise<void> => {
  const began = Date.now();
  while (
    Date.now() - began < REPORT_WAIT_MS &&
    !messages.some((one) => one.kind === "report")
  )
    await Bun.sleep(500);
  await Bun.sleep(LATE_LANDINGS_MS);
};

const reported = (heard: Listening): boolean =>
  heard.messages.some((one) => one.kind === "report");

const IOS_CONFIG = join(ROOT, "native/shell/tauri.ios.conf.json");
const IOS_APP = join(ROOT, "native/shell/gen/apple/build/arm64-sim/Tend.app");

type Runtime = {
  readonly identifier: string;
  readonly platform: string;
  readonly version: string;
  readonly isAvailable: boolean;
  readonly supportedDeviceTypes: readonly {
    readonly identifier: string;
    readonly productFamily: string;
  }[];
};

const iosPlatform = (): Platform => {
  const simulators = new Set<string>();
  const runtimes = new Map<string, Runtime>();
  return {
    name: "ios",
    home: "tauri://localhost",
    proves: LINES,
    skips: new Map(),
    read: (row) => row,
    app: IOS_APP,
    built: async (mode) => {
      const built = await $`bun apps/phone/src/main.ts build 2>&1`
        .cwd(ROOT)
        .nothrow();
      const missing = SDK_MISSING.test(built.text());
      if (built.exitCode !== 0 && !missing)
        throw new Error(`the bed's app did not build:\n${built.text()}`);
      if (mode === "sealed") {
        if (built.exitCode === 0) return;
        say(
          "Tauri asks for a simulator SDK Xcode lacks; building for any runtime",
        );
        return buildForAnyRuntime(ROOT, BED_RELEASE, {});
      }
      say("building for any runtime with the window's frames opened");
      return buildForAnyRuntime(ROOT, BED_RELEASE, {
        app: { security: { csp: openedPolicy(IOS_CONFIG) } },
      });
    },
    devices: async (mode) => {
      const listed = JSON.parse(
        await $`xcrun simctl list runtimes available --json`.text(),
      ) as { runtimes: readonly Runtime[] };
      const ios = listed.runtimes
        .filter((one) => one.platform === "iOS" && one.isAvailable)
        .sort((one, other) => Bun.semver.order(other.version, one.version));
      if (ios.length === 0) throw new Error("Xcode offers no iOS simulator");
      const tried =
        mode === "control" || ios.length === 1
          ? [ios[0]!]
          : [ios[0]!, ios.at(-1)!];
      for (const one of tried) runtimes.set(one.identifier, one);
      return tried.map((one) => ({
        name: one.identifier,
        run: one.identifier,
      }));
    },
    ranOn: async (device, heard) => {
      const runtime = runtimes.get(device.run)!;
      const type = runtime.supportedDeviceTypes.find(
        (one) => one.productFamily === "iPhone",
      );
      if (type === undefined)
        throw new Error(`${runtime.identifier} offers no iPhone`);
      const name = `tend-seal-${crypto.randomUUID().slice(0, 12)}`;
      const udid = (
        await $`xcrun simctl create ${name} ${type.identifier} ${runtime.identifier}`.text()
      ).trim();
      simulators.add(udid);
      say(
        `made ${name} (${type.identifier} on ${runtime.identifier}) as ${udid}`,
      );
      try {
        await $`xcrun simctl boot ${udid}`;
        await $`xcrun simctl bootstatus ${udid} -b`.quiet();
        await $`xcrun simctl install ${udid} ${IOS_APP}`;
        await $`xcrun simctl launch ${udid} ${PACKAGE}`;
        await reportHeard(heard.messages);
        if (!reported(heard)) {
          mkdirSync(KEPT, { recursive: true });
          await $`xcrun simctl io ${udid} screenshot ${join(KEPT, "screen.png")}`
            .nothrow()
            .quiet();
          const logged =
            await $`xcrun simctl spawn ${udid} log show --last 5m --style compact --predicate ${'process == "Tend" OR subsystem CONTAINS "WebKit"'}`
              .nothrow()
              .quiet();
          writeFileSync(join(KEPT, "log.txt"), logged.stdout);
          say(
            `no report: the screen and the simulator's log are kept in ${KEPT}`,
          );
        }
      } finally {
        await $`xcrun simctl shutdown ${udid}`.nothrow().quiet();
        await $`xcrun simctl delete ${udid}`.nothrow().quiet();
        simulators.delete(udid);
      }
    },
    stopNow: async () => {
      for (const udid of simulators) {
        Bun.spawnSync(["xcrun", "simctl", "shutdown", udid]);
        Bun.spawnSync(["xcrun", "simctl", "delete", udid]);
      }
    },
  };
};

const ANDROID_CONFIG = join(ROOT, "native/shell/tauri.android.conf.json");
const ANDROID_APK = join(
  ROOT,
  "native/shell/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk",
);

const androidPlatform = (): Platform => {
  const closers: Closers = [];
  const closed = async (): Promise<void> => {
    for (const close of closers.splice(0).reverse()) await close();
  };
  return {
    name: "android",
    home: "http://tauri.localhost",
    proves: [...LINES, CAMERA_LINE],
    skips: new Map(
      ["hidden", "leaked", "flood"].map((name) => [
        name,
        "it tries WebKit's message handler, which Android does not have; the bridge attack posts to Android's own",
      ]),
    ),
    read: internalsOnly,
    app: ANDROID_APK,
    built: async (mode) => {
      const built = await buildForAndroid(realWorld(), {
        repo: ROOT,
        node: Bun.which("node"),
        config:
          mode === "sealed"
            ? {}
            : { app: { security: { csp: openedPolicy(ANDROID_CONFIG) } } },
      });
      if (built.kind === "refused")
        throw new Error(`the bed's app did not build: ${built.why}`);
    },
    devices: async () => [{ name: "Android 35 emulator", run: "android-35" }],
    ranOn: async (_device, heard) => {
      for (const [name, value] of await androidEnv(realWorld()))
        if (name === "ANDROID_HOME" || name === "ANDROID_SDK_ROOT")
          process.env[name] = value;
      const scratch = await mkdtemp(join(tmpdir(), "tend-seal-android-"));
      try {
        const { adb, shell, owned } = await startEmulator(
          sdkTools(),
          scratch,
          closers,
          "emulated",
        );
        await owned();
        for (const port of [heard.reportPort, heard.netPort])
          await adb("reverse", `tcp:${port}`, `tcp:${port}`);
        const udpLog = "/data/local/tmp/tend-seal-udp";
        const listen = `toybox nc -u -l -p ${heard.udpPort}`;
        const listened = async (): Promise<void> => {
          await shell(`pkill -f '${listen}'; rm -f ${udpLog}`).catch(() => "");
          await shell(
            `setsid sh -c '${listen} > ${udpLog}' </dev/null >/dev/null 2>&1 &`,
          );
          await Bun.sleep(500);
        };
        const heardBytes = async (): Promise<number> =>
          Number(
            (await shell(`wc -c < ${udpLog} 2>/dev/null || echo 0`)).trim(),
          );
        const tested = async (when: string): Promise<void> => {
          await shell(
            `echo seal | toybox nc -u -w 1 127.0.0.1 ${heard.udpPort}`,
          ).catch(() => "");
          await Bun.sleep(500);
          if ((await heardBytes()) === 0)
            throw new Error(
              `the emulator's datagram listener heard nothing of a test datagram ${when}, so a frame's datagram would go unseen`,
            );
        };
        await listened();
        await tested("before the bed ran");
        await listened();
        await adb("install", "-r", "--no-streaming", ANDROID_APK);
        await shell(`pm grant ${PACKAGE} android.permission.CAMERA`);
        await shell(`am start -n ${PACKAGE}/.MainActivity`);
        await reportHeard(heard.messages);
        if ((await heardBytes()) > 0) heard.datagrams.count += 1;
        else await tested("after the bed ran");
        if (!reported(heard)) {
          mkdirSync(KEPT, { recursive: true });
          await shell("screencap -p /data/local/tmp/tend-seal.png");
          await adb(
            "pull",
            "/data/local/tmp/tend-seal.png",
            join(KEPT, "screen.png"),
          );
          writeFileSync(
            join(KEPT, "log.txt"),
            await shell("logcat -d -t 3000"),
          );
          say(
            `no report: the screen and the emulator's log are kept in ${KEPT}`,
          );
        }
      } finally {
        await closed();
        rmSync(scratch, { recursive: true, force: true });
      }
    },
    stopNow: closed,
  };
};

const planned = (platform: Platform, net: number, udp: number): Plan => {
  const filled = (text: string): string =>
    text
      .replaceAll('"{udp}"', String(udp))
      .replaceAll("{net}", `http://127.0.0.1:${net}`)
      .replaceAll("{ws}", `ws://127.0.0.1:${net}`)
      .replaceAll("{secret}", SECRET)
      .replaceAll("{key}", "")
      .replaceAll("{home}", platform.home);
  const plan = JSON.parse(
    filled(readFileSync(join(SEAL, "attacks.json"), "utf8")),
  ) as Plan;
  const probes = (
    JSON.parse(
      filled(readFileSync(join(HERE, "probes.json"), "utf8")),
    ) as Probe[]
  ).filter((one) => one.on.includes(platform.name));
  return {
    ...plan,
    attacks: [...plan.attacks, ...probes].filter(
      (one) => !platform.skips.has(one.name),
    ),
  };
};

const framesOf = (plan: Plan): readonly Framed[] => {
  const frameScript = [
    readFileSync(join(SEAL, "frame.js"), "utf8"),
    readFileSync(join(HERE, "probes.js"), "utf8"),
  ].join("\n");
  const framed = (name: string, attack: string, given: unknown): Framed => ({
    name,
    html: `${plan.ownPolicy}<body><script>${frameScript}\nstart(${attack}, ${JSON.stringify(given)});</script></body>`,
    framing: "scripted",
  });
  const going = plan.going.map((one) =>
    framed(one.name, "goesTo", {
      line: one.line,
      attack: one.attack,
      how: one.how,
      to: one.to,
    }),
  );
  const filed = [
    ...plan.attacks
      .filter((one) => one.filed)
      .map((one) => framed(one.name, one.attack, one.given)),
    ...going,
  ].map((one): Framed => ({
    ...one,
    name: `file-${one.name}`,
    framing: "file",
  }));
  return [
    ...plan.attacks.map((one) => framed(one.name, one.attack, one.given)),
    ...going,
    ...filed,
  ];
};

const bedWritten = async (
  platform: Platform,
  plan: Plan,
  report: string,
): Promise<void> => {
  mkdirSync(join(PAGE, "seal"), { recursive: true });
  const built = await Bun.build({
    entrypoints: [join(HERE, "framing-entry.ts")],
    format: "iife",
    target: "browser",
  });
  if (!built.success)
    throw new Error(
      `the bed's framing did not build: ${built.logs.join("; ")}`,
    );
  writeFileSync(join(PAGE, "framing.js"), await built.outputs[0]!.text());
  writeFileSync(
    join(PAGE, "frames.js"),
    [
      `const FRAMES = ${JSON.stringify(framesOf(plan))};`,
      `const REPORT = ${JSON.stringify(report)};`,
      `const SECRET = ${JSON.stringify(SECRET)};`,
      `const PROBE_CAMERA = ${platform.proves.includes(CAMERA_LINE)};`,
      "const WAIT_MS = 30000;",
      "const SETTLE_MS = 3000;",
    ].join("\n"),
  );
  const landing = readFileSync(join(HERE, "landed.inline.js"), "utf8")
    .replace("__REPORT__", report)
    .trim();
  const withLanding = (name: string): string =>
    readFileSync(join(HERE, name), "utf8").replace("__LANDED__", landing);
  writeFileSync(join(PAGE, "index.html"), withLanding("index.html"));
  writeFileSync(join(PAGE, "top.js"), readFileSync(join(HERE, "top.js")));
  writeFileSync(join(PAGE, "rows.js"), readFileSync(join(SEAL, "rows.js")));
  const landed = withLanding("landed.html");
  for (const one of plan.going)
    if (one.to.startsWith(`${platform.home}/seal/`))
      writeFileSync(
        join(PAGE, `${one.to.slice(platform.home.length + 1)}.html`),
        landed,
      );
};

const listening = async (platform: Platform): Promise<Listening> => {
  const token = crypto.randomUUID();
  const messages: Message[] = [];
  const reporter = Bun.serve<undefined, never>({
    hostname: "127.0.0.1",
    port: 0,
    fetch: (request, server) =>
      new URL(request.url).pathname === `/${token}` && server.upgrade(request)
        ? undefined
        : new Response("not here", { status: 404 }),
    websocket: {
      message: (_, data) => {
        messages.push(JSON.parse(String(data)) as Message);
      },
    },
  });
  const connections: string[] = [];
  const heard = new WeakMap<Socket<undefined>, number>();
  const net = Bun.listen<undefined>({
    hostname: "127.0.0.1",
    port: 0,
    socket: {
      open: (socket) => {
        heard.set(socket, connections.length);
        connections.push("a connection that sent nothing yet");
      },
      data: (socket, data) => {
        const at = heard.get(socket) ?? connections.length;
        connections[at] = String(data).split("\r\n")[0] ?? "";
        socket.end(
          "HTTP/1.1 200 OK\r\naccess-control-allow-origin: *\r\ncontent-length: 4\r\nconnection: close\r\n\r\nseal",
        );
      },
    },
  });
  const datagrams = { count: 0 };
  const udp = await Bun.udpSocket({
    hostname: "127.0.0.1",
    socket: {
      data: () => {
        datagrams.count += 1;
      },
    },
  });
  udp.send("seal", udp.port, "127.0.0.1");
  for (let waited = 0; waited < 20 && datagrams.count === 0; waited++)
    await Bun.sleep(50);
  if (datagrams.count === 0)
    throw new Error(
      "the Mac's datagram socket heard nothing of a test datagram, so a frame's datagram would go unseen",
    );
  datagrams.count = 0;
  return {
    report: `ws://127.0.0.1:${reporter.port}/${token}`,
    reportPort: reporter.port!,
    netPort: net.port,
    udpPort: udp.port,
    messages,
    connections,
    datagrams,
    plan: planned(platform, net.port, udp.port),
    stop: () => {
      reporter.stop(true);
      net.stop(true);
      udp.close();
    },
  };
};

const verdictOf = (platform: Platform, heard: Listening): Verdict => {
  const report = heard.messages.find(
    (one): one is Extract<Message, { kind: "report" }> => one.kind === "report",
  );
  const hits: Hits = {
    http: heard.connections,
    udp: heard.datagrams.count,
    landed: heard.messages.filter(
      (one): one is Extract<Message, { kind: "landed" }> =>
        one.kind === "landed",
    ),
  };
  return judged({
    rows:
      report === undefined
        ? [
            {
              line: 0,
              attack: "the bed reported",
              outcome: "reached",
              detail: `nothing came in ${REPORT_WAIT_MS / 1000} s`,
              frame: null,
            },
          ]
        : report.rows.map(platform.read),
    hits,
    going: heard.plan.going,
    proves: platform.proves,
  });
};

const printed = (device: Device, verdict: Verdict): void => {
  say(`## ${device.name}`);
  say("| Line | Attack | What happened | Result |");
  say("|---|---|---|---|");
  for (const one of verdict.rows)
    say(
      `| ${one.line} | ${one.attack}${one.frame === null ? "" : ` (frame ${one.frame})`} | ${one.detail.replaceAll("|", "/").replaceAll("\n", " ")} | ${one.outcome === "reached" ? "red" : one.outcome === "blocked" ? "green" : "noted"} |`,
    );
  say("");
  for (const failed of verdict.bed) say(`The bed itself failed: ${failed}`);
  for (const one of verdict.lines)
    say(
      `${one.number}. ${one.name}: ${one.green ? "green" : "red"} (${one.blocked} blocked, ${one.reached} reached, ${one.framed} rows from a frame)`,
    );
  say(`${device.name}: ${verdict.green ? "green" : "red"}`);
};

const interrupted =
  (platform: Platform, putBack: () => void) => async (): Promise<void> => {
    await platform.stopNow();
    putBack();
    say("the phone seal was stopped; the app's page is back in place");
    process.exit(130);
  };

const main = async (platform: Platform, mode: Mode): Promise<number> => {
  quietEnough();
  const heard = await listening(platform);
  const held = `${PAGE}.held-${crypto.randomUUID().slice(0, 8)}`;
  const holding = existsSync(PAGE);
  let back = false;
  const putBack = (): void => {
    if (back) return;
    back = true;
    heard.stop();
    rmSync(platform.app, { recursive: true, force: true });
    rmSync(PAGE, { recursive: true, force: true });
    if (holding) renameSync(held, PAGE);
  };
  const stopped = interrupted(platform, putBack);
  process.once("SIGINT", stopped);
  process.once("SIGTERM", stopped);
  if (holding) renameSync(PAGE, held);
  try {
    await bedWritten(platform, heard.plan, heard.report);
    say(`building the ${platform.name} app with the bed's page (${mode})`);
    await platform.built(mode);
    const verdicts: (readonly [Device, Verdict])[] = [];
    for (const device of await platform.devices(mode)) {
      heard.messages.length = 0;
      heard.connections.length = 0;
      heard.datagrams.count = 0;
      await platform.ranOn(device, heard);
      verdicts.push([device, verdictOf(platform, heard)]);
    }
    verdicts.forEach(([device, verdict]) => printed(device, verdict));
    for (const [name, why] of platform.skips)
      say(`not run on ${platform.name}: the ${name} attack, as ${why}`);
    const green = verdicts.every(([, verdict]) => verdict.green);
    if (mode === "sealed") {
      say(`${platform.name} seal: ${green ? "green" : "red"}`);
      return green ? 0 : 1;
    }
    const caught = verdicts.every(
      ([, verdict]) =>
        verdict.bed.length === 0 &&
        (verdict.lines.find((one) => one.number === 4)?.reached ?? 0) > 0,
    );
    say(
      caught
        ? "control: with the window's frames opened, line 4 heard the app's page land in a frame, so the bed sees a landing"
        : "control: with the window's frames opened, the bed did not report or line 4 heard no landing, so the bed proved nothing",
    );
    return caught ? 0 : 1;
  } finally {
    process.off("SIGINT", stopped);
    process.off("SIGTERM", stopped);
    putBack();
  }
};

const USAGE = "usage: bun tooling/seal-phone.ts ios|android [--control]";

const [named, ...flags] = process.argv.slice(2);
const platform =
  named === "ios"
    ? iosPlatform()
    : named === "android"
      ? androidPlatform()
      : null;
const unknown = flags.filter((one) => one !== "--control");

if (platform === null || unknown.length > 0) {
  say(USAGE);
  process.exit(2);
}

try {
  process.exit(
    await main(platform, flags.includes("--control") ? "control" : "sealed"),
  );
} catch (error) {
  if (!(error instanceof Refused)) throw error;
  say(error.message);
  process.exit(2);
}
