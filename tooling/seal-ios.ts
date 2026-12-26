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
import { loadavg } from "node:os";
import { join, resolve } from "node:path";

import {
  judged,
  type Goes,
  type Hits,
  type Landed,
  type Row,
  type Verdict,
} from "../native/shell/tests/seal/phone/judge";
import { buildForAnyRuntime } from "./release/ios-upgrade";

const ROOT = resolve(import.meta.dir, "..");
const SEAL = join(ROOT, "native/shell/tests/seal");
const HERE = join(SEAL, "phone");
const PAGE = join(ROOT, ".cache/tend/page");
const APP = join(ROOT, "native/shell/gen/apple/build/arm64-sim/Tend.app");
const IOS_CONFIG = join(ROOT, "native/shell/tauri.ios.conf.json");
const PACKAGE = "dev.tend.window";
const SECRET = "seal-parent-secret";
const HOME = "tauri://localhost";
const MOST_LOAD = 30;
const LEAST_FREE_BYTES = 25 * 1024 ** 3;
const REPORT_WAIT_MS = 240_000;
const LATE_LANDINGS_MS = 3_000;
const SEALED_FRAMES = "frame-src 'none'";
const OPENED_FRAMES = "frame-src tauri: 'self'";
const SDK_MISSING = /Xcode Simulator SDK [0-9.]+ is not installed/;
const BED_RELEASE = { version: "0.0.1", number: "1" };

type Attack = {
  readonly name: string;
  readonly attack: string;
  readonly given: unknown;
  readonly filed: boolean;
};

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

class Refused extends Error {}

const say = (words: string): void => console.log(words);

const quietEnough = (): void => {
  const [load] = loadavg();
  const { bavail, bsize } = statfsSync(ROOT);
  const free = bavail * bsize;
  if (load === undefined || load >= MOST_LOAD)
    throw new Refused(
      `the iOS seal does not start: the Mac's load is ${load?.toFixed(1)}, and it starts only under ${MOST_LOAD}`,
    );
  if (free < LEAST_FREE_BYTES)
    throw new Refused(
      `the iOS seal does not start: ${(free / 1024 ** 3).toFixed(0)} GB is free, and its build needs ${LEAST_FREE_BYTES / 1024 ** 3}`,
    );
};

const planned = (net: number, udp: number): Plan =>
  JSON.parse(
    readFileSync(join(SEAL, "attacks.json"), "utf8")
      .replaceAll('"{udp}"', String(udp))
      .replaceAll("{net}", `http://127.0.0.1:${net}`)
      .replaceAll("{ws}", `ws://127.0.0.1:${net}`)
      .replaceAll("{secret}", SECRET)
      .replaceAll("{key}", "")
      .replaceAll("{home}", HOME),
  ) as Plan;

const framesOf = (plan: Plan): readonly Framed[] => {
  const frameScript = readFileSync(join(SEAL, "frame.js"), "utf8");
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

const bedWritten = async (plan: Plan, report: string): Promise<void> => {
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
    if (one.to.startsWith(`${HOME}/seal/`))
      writeFileSync(
        join(PAGE, `${one.to.slice(HOME.length + 1)}.html`),
        landed,
      );
};

const openedPolicy = (): string => {
  const { app } = JSON.parse(readFileSync(IOS_CONFIG, "utf8")) as {
    readonly app: { readonly security: { readonly csp: string } };
  };
  if (!app.security.csp.includes(SEALED_FRAMES))
    throw new Error(`the iOS window's policy holds no ${SEALED_FRAMES}`);
  return app.security.csp.replace(SEALED_FRAMES, OPENED_FRAMES);
};

const appBuilt = async (mode: Mode): Promise<void> => {
  const built = await $`bun apps/phone/src/main.ts build 2>&1`
    .cwd(ROOT)
    .nothrow();
  const missing = SDK_MISSING.test(built.text());
  if (built.exitCode !== 0 && !missing)
    throw new Error(`the bed's app did not build:\n${built.text()}`);
  if (mode === "sealed") {
    if (built.exitCode === 0) return;
    say("Tauri asks for a simulator SDK Xcode lacks; building for any runtime");
    return buildForAnyRuntime(ROOT, BED_RELEASE, {});
  }
  say("building for any runtime with the window's frames opened");
  return buildForAnyRuntime(ROOT, BED_RELEASE, {
    app: { security: { csp: openedPolicy() } },
  });
};

const runtimesTried = async (mode: Mode): Promise<readonly Runtime[]> => {
  const { runtimes } = JSON.parse(
    await $`xcrun simctl list runtimes available --json`.text(),
  ) as { runtimes: readonly Runtime[] };
  const ios = runtimes
    .filter((one) => one.platform === "iOS" && one.isAvailable)
    .sort((one, other) => Bun.semver.order(other.version, one.version));
  if (ios.length === 0) throw new Error("Xcode offers no iOS simulator");
  const newest = ios[0]!;
  const oldest = ios.at(-1)!;
  return mode === "control" || newest === oldest ? [newest] : [newest, oldest];
};

const simulators = new Set<string>();

const simulatorMade = async (runtime: Runtime): Promise<string> => {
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
  say(`made ${name} (${type.identifier} on ${runtime.identifier}) as ${udid}`);
  return udid;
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

type Listening = {
  readonly report: string;
  readonly messages: Message[];
  readonly connections: string[];
  readonly datagrams: () => number;
  readonly plan: Plan;
  readonly stop: () => void;
};

const listening = async (): Promise<Listening> => {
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
  let datagrams = 0;
  const udp = await Bun.udpSocket({
    hostname: "127.0.0.1",
    socket: {
      data: () => {
        datagrams += 1;
      },
    },
  });
  return {
    report: `ws://127.0.0.1:${reporter.port}/${token}`,
    messages,
    connections,
    datagrams: () => datagrams,
    plan: planned(net.port, udp.port),
    stop: () => {
      reporter.stop(true);
      net.stop(true);
      udp.close();
    },
  };
};

const verdictOf = (heard: Listening): Verdict => {
  const report = heard.messages.find(
    (one): one is Extract<Message, { kind: "report" }> => one.kind === "report",
  );
  const hits: Hits = {
    http: heard.connections,
    udp: heard.datagrams(),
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
        : report.rows,
    hits,
    going: heard.plan.going,
  });
};

const printed = (runtime: Runtime, verdict: Verdict): void => {
  say(`## ${runtime.identifier}`);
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
  say(`${runtime.identifier}: ${verdict.green ? "green" : "red"}`);
};

const ranOn = async (runtime: Runtime, heard: Listening): Promise<Verdict> => {
  heard.messages.length = 0;
  heard.connections.length = 0;
  const udid = await simulatorMade(runtime);
  try {
    await $`xcrun simctl boot ${udid}`;
    await $`xcrun simctl bootstatus ${udid} -b`.quiet();
    await $`xcrun simctl install ${udid} ${APP}`;
    await $`xcrun simctl launch ${udid} ${PACKAGE}`;
    await reportHeard(heard.messages);
    if (!heard.messages.some((one) => one.kind === "report")) {
      const kept = join(ROOT, ".cache/seal-ios");
      mkdirSync(kept, { recursive: true });
      await $`xcrun simctl io ${udid} screenshot ${join(kept, "screen.png")}`
        .nothrow()
        .quiet();
      const logged =
        await $`xcrun simctl spawn ${udid} log show --last 5m --style compact --predicate ${'process == "Tend" OR subsystem CONTAINS "WebKit"'}`
          .nothrow()
          .quiet();
      writeFileSync(join(kept, "log.txt"), logged.stdout);
      say(`no report: the screen and the simulator's log are kept in ${kept}`);
    }
  } finally {
    await $`xcrun simctl shutdown ${udid}`.nothrow().quiet();
    await $`xcrun simctl delete ${udid}`.nothrow().quiet();
    simulators.delete(udid);
  }
  return verdictOf(heard);
};

const interrupted = (putBack: () => void) => (): void => {
  for (const udid of simulators) {
    Bun.spawnSync(["xcrun", "simctl", "shutdown", udid]);
    Bun.spawnSync(["xcrun", "simctl", "delete", udid]);
  }
  putBack();
  say("the iOS seal was stopped; the app's page is back in place");
  process.exit(130);
};

const main = async (mode: Mode): Promise<number> => {
  quietEnough();
  const heard = await listening();
  const held = `${PAGE}.held-${crypto.randomUUID().slice(0, 8)}`;
  const holding = existsSync(PAGE);
  let back = false;
  const putBack = (): void => {
    if (back) return;
    back = true;
    heard.stop();
    rmSync(APP, { recursive: true, force: true });
    rmSync(PAGE, { recursive: true, force: true });
    if (holding) renameSync(held, PAGE);
  };
  const stopped = interrupted(putBack);
  process.once("SIGINT", stopped);
  process.once("SIGTERM", stopped);
  if (holding) renameSync(PAGE, held);
  try {
    await bedWritten(heard.plan, heard.report);
    say(`building the app with the bed's page (${mode})`);
    await appBuilt(mode);
    const verdicts: (readonly [Runtime, Verdict])[] = [];
    for (const runtime of await runtimesTried(mode))
      verdicts.push([runtime, await ranOn(runtime, heard)]);
    verdicts.forEach(([runtime, verdict]) => printed(runtime, verdict));
    const green = verdicts.every(([, verdict]) => verdict.green);
    if (mode === "sealed") {
      say(`iOS seal: ${green ? "green" : "red"}`);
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

const mode: Mode = process.argv.includes("--control") ? "control" : "sealed";

try {
  process.exit(await main(mode));
} catch (error) {
  if (!(error instanceof Refused)) throw error;
  say(error.message);
  process.exit(2);
}
