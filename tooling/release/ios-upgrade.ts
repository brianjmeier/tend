import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";

import {
  $,
  type Clock,
  type Closers,
  CommandFailed,
  Failed,
  isFull,
  logged,
  needed,
  realClock,
  Refused,
  runCheck,
  untilOn,
  writeChecksum,
  shareCargo,
  start,
} from "./gate";
import {
  type Asked,
  askedFor,
  boardStays,
  homes,
  type Homes,
  NEW_BOARD,
  OLD_BOARD,
  oldSourceFor,
  PACKAGE,
  pairingStays,
  type Release,
  safeLines,
} from "./phone-upgrade";

/**
 * Build the old and new simulator apps and the UI tests that pair them, and
 * install the new app over the paired old one on a simulator made for this check.
 */

const APP = "native/shell/gen/apple/build/arm64-sim";
const RUNNER = "dev.tend.gate.PairingTests.xctrunner";
const UI_LIMIT_MS = 180_000;

const say = (words: string) => console.log(`ios-upgrade: ${words}`);
const until = untilOn(realClock);
const secondsSince = (start: number) =>
  `${Math.round((realClock.now() - start) / 1000)}s`;

type Ran = {
  readonly code: number;
  readonly said: string;
  /** It was still running at its limit, and was stopped. */
  readonly expired: boolean;
};

export const bounded = async (
  command: readonly string[],
  limitMs: number,
  {
    log = null,
    graceMs = 10_000,
  }: { readonly log?: string | null; readonly graceMs?: number } = {},
): Promise<Ran> => {
  const child =
    log === null
      ? start(() =>
          Bun.spawn([...command], {
            env: process.env,
            stdio: ["ignore", "pipe", "ignore"],
          }),
        )
      : logged(command, log);
  let expired = false;
  const late = setTimeout(() => {
    expired = true;
    child.kill();
  }, limitMs);
  const stuck = setTimeout(() => child.kill("SIGKILL"), limitMs + graceMs);
  try {
    const [said, code] = await Promise.all([
      child.stdout instanceof ReadableStream
        ? new Response(child.stdout).text()
        : "",
      child.exited,
    ]);
    return { code, said: said.trim(), expired };
  } finally {
    clearTimeout(late);
    clearTimeout(stuck);
  }
};

const trySim = (...words: readonly string[]) =>
  bounded(["xcrun", "simctl", ...words], 300_000);
const sim = async (...words: readonly string[]): Promise<string> => {
  const { code, said } = await trySim(...words);
  if (code !== 0) throw new CommandFailed(`simctl ${words[0]} failed`);
  return said;
};

export type App = {
  readonly CFBundleIdentifier?: string;
  readonly CFBundleShortVersionString?: string;
  readonly CFBundleVersion?: string;
  readonly CFBundleExecutable?: string;
  readonly CFBundleSupportedPlatforms?: readonly string[];
  readonly UIDeviceFamily?: readonly number[];
};

const appAt = async (path: string): Promise<App> => {
  const info = join(path, "Info.plist");
  if (!existsSync(info))
    throw new Refused(`${path} is not an app with an Info.plist`);
  return (await $`plutil -convert json -o - ${info}`.quiet().json()) as App;
};

const refusedApp = (side: string, app: App, release: Release) => {
  if (app.CFBundleIdentifier !== PACKAGE)
    return `the ${side} build is ${app.CFBundleIdentifier}, not ${PACKAGE}`;
  if (app.CFBundleShortVersionString !== release.version)
    return `the ${side} build says it is ${app.CFBundleShortVersionString}, not ${release.version}`;
  if (app.CFBundleVersion !== release.number)
    return `${side} iOS build number ${app.CFBundleVersion} differs from ${release.number}`;
  return null;
};

/** Why these apps are not the asked upgrade of one app on both kinds of device, or null. */
export const refusedApps = (old: App, next: App, asked: Asked) => {
  for (const [side, app, release] of [
    ["old", old, asked.old],
    ["new", next, asked.next],
  ] as const) {
    const why = refusedApp(side, app, release);
    if (why !== null) return why;
    if (!app.CFBundleSupportedPlatforms?.includes("iPhoneSimulator"))
      return `the ${side} build is not made for the iOS simulator`;
    if (![1, 2].every((family) => app.UIDeviceFamily?.includes(family)))
      return `the ${side} build does not run on both iPhone and iPad`;
    if (!app.CFBundleExecutable) return `the ${side} build names no executable`;
  }
  return null;
};

/** The old app's first page, as read off a picture of the screen. */
export const readsPairing = (words: string): boolean =>
  /Pair this [a-z]+ with Tend/i.test(words) ||
  (/\bScan\b/i.test(words) && /Type a code/i.test(words));

type Process = {
  readonly pid: number;
  readonly parent: number;
  readonly cpu: number;
  readonly name: string;
};

export const processesIn = (listing: string): readonly Process[] =>
  listing.split("\n").flatMap((line) => {
    const [, pid, parent, cpu, path] =
      /^\s*(\d+)\s+(\d+)\s+([\d.]+)\s+(.+)$/.exec(line) ?? [];
    return path === undefined
      ? []
      : [
          {
            pid: Number(pid),
            parent: Number(parent),
            cpu: Number(cpu),
            name: path,
          },
        ];
  });

/** What one simulator is using, in percent of a core, or null if it is not running. */
export const cpuOf = (
  processes: readonly Process[],
  udid: string,
): number | null => {
  const root = processes.find(
    ({ name }) => name.includes("launchd_sim") && name.includes(udid),
  );
  if (!root) return null;
  const parents = new Map(processes.map(({ pid, parent }) => [pid, parent]));
  const isUnder = (pid: number): boolean => {
    for (let at: number | undefined = pid; at && at > 1; at = parents.get(at))
      if (at === root.pid) return true;
    return false;
  };
  return Math.floor(
    processes
      .filter(({ pid }) => isUnder(pid))
      .reduce((sum, { cpu }) => sum + cpu, 0),
  );
};

const busiest = (processes: readonly Process[]): string =>
  [...processes]
    .sort((one, other) => other.cpu - one.cpu)
    .slice(0, 8)
    .map(
      ({ name, cpu }) =>
        `${name.split(" ")[0]!.split("/").at(-1)} ${Math.floor(cpu)}%`,
    )
    .join(", ");

/**
 * A new simulator reports that it booted, then keeps several cores busy with its
 * first-boot work. UI tests started in the middle of that time out. A hosted Mac
 * never goes idle, so a steady level well below the peak counts as settled too.
 */
export const hasSettled = (readings: readonly number[]): boolean => {
  const last = readings.slice(-3);
  if (last.length < 3) return false;
  const mean = last.reduce((sum, one) => sum + one, 0) / 3;
  return (
    last.every((one) => one < 50) ||
    (mean < Math.max(...readings) / 2 &&
      last.every((one) => one >= mean * 0.75 && one <= mean * 1.25))
  );
};

export const settle = async (
  family: Family,
  clock: Clock,
  processes: () => Promise<readonly Process[]>,
  udid: string,
): Promise<string> => {
  const start = clock.now();
  const took = () => `${Math.round((clock.now() - start) / 1000)}s`;
  const readings: number[] = [];
  for (;;) {
    const running = await processes();
    const cpu = cpuOf(running, udid);
    if (cpu === null)
      throw new Failed(`the ${family} simulator's processes were not found`);
    readings.push(cpu);
    if (hasSettled(readings))
      return `${family} settled at ${cpu}% CPU in ${took()}, from a peak of ${Math.max(...readings)}%`;
    if (clock.now() - start >= 120_000)
      return `${family} is still using ${cpu}% CPU after ${took()}; testing anyway. Busiest: ${busiest(running)}`;
    await clock.sleep(3000);
  }
};

/** Services a new simulator starts that pairing and upgrading Tend never use. */
const UNUSED_SERVICES = `
  ModelCatalogAgent ScreenTimeAgent amsengagementd appstored assetsd assistantd
  biomed callintelligenced chronod finhealthd fitnesscoachingd fitnessintelligenced
  gamed generativeexperiencesd healthappd healthcontentd healthd healthrecordsd homed
  intelligencecontextd intelligenceflowd intelligenceplatformd intelligencetasksd
  itunescloudd itunesstored knowledgeconstructiond linkd mediaanalysisd mobileassetd
  modelcatalogd modelmanagerd newsd parsecd passd photoanalysisd remindd siriactionsd
  siriinferenced siriknowledged sirittsd spotlightknowledged suggestd tipsd translationd
  triald weatherd`
  .trim()
  .split(/\s+/);

/** launchctl answers 0 once a service stopped and 3 when none by that name is loaded. */
export const stopServices = async (
  services: readonly string[],
  launchctl: (verb: "disable" | "bootout", service: string) => Promise<number>,
): Promise<string> => {
  const codes: (readonly [string, number])[] = [];
  const left = [...services];
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let name = left.shift(); name; name = left.shift()) {
        await launchctl("disable", `system/com.apple.${name}`);
        codes.push([
          name,
          await launchctl("bootout", `system/com.apple.${name}`),
        ]);
      }
    }),
  );
  const failed = codes.filter(([, code]) => code !== 0 && code !== 3);
  const count = (wanted: number) =>
    codes.filter(([, code]) => code === wanted).length;
  return `${count(0)} of ${services.length} unused services stopped, ${count(3)} not loaded, ${failed.length} failed${failed.map(([name, code], at) => `${at === 0 ? ": " : ", "}${name} (${code})`).join("")}`;
};

/** What a UI test run got to. Its log also holds the pairing link, so only stage names leave it. */
export type UiRun = {
  readonly passed: boolean;
  /** The runner never got as far as a test, because the simulator was too slow. */
  readonly stalled: boolean;
  readonly stages: readonly string[];
  readonly report: readonly string[];
};

export const uiRun = (
  log: string,
  { code, expired }: Pick<Ran, "code" | "expired">,
  startedAt: number,
): UiRun => {
  const seen = new Map<string, string>();
  for (const [, stage, at] of log.matchAll(
    /TEND_PAIR_STAGE ([a-z-]+)(?: at (\d+))?(?=\s|$)/g,
  ))
    if (!seen.has(stage!))
      seen.set(
        stage!,
        at
          ? `${stage} after ${Number(at) - Math.floor(startedAt / 1000)}s`
          : stage!,
      );
  const stages = [...seen.keys()];
  const entered = stages.length > 0 || /^Test Case '.+' started/m.test(log);
  const alerted = stages.some((stage) => /^(system|app)-alert$/.test(stage));
  return {
    passed: code === 0 && !expired && !alerted,
    stalled: !entered && (expired || code === 70),
    stages,
    report: [
      ...seen.values(),
      ...(stages.length > 0
        ? []
        : [entered ? "a test case started" : "no test was entered"]),
      expired
        ? `stopped at its ${UI_LIMIT_MS / 1000}-second limit, ${stages.includes("case-passed") ? "after the test completed" : "before the test completed"}`
        : `ended with ${code}`,
    ],
  };
};

/** What a run that passed should still show on its GitHub page, or null. */
export const warningOf = (
  family: Family,
  { stages }: Pick<UiRun, "stages">,
): string | null =>
  stages.includes("tap-repeated")
    ? `::warning title=${family} dropped a tap on Pair::The test tapped again. The simulator does this while the offer slides in; if it happens often, see whether the app ignores the tap.`
    : null;

export type RunUi = () => Promise<UiRun>;

/** Prove the runner starts before anything depends on it. */
export const warmUp = async (
  family: Family,
  run: RunUi,
  restart: () => Promise<unknown>,
): Promise<void> => {
  let ran = await run();
  if (ran.stalled) {
    say(`${family}: starting the UI runner once more, clean`);
    await restart();
    ran = await run();
  }
  if (!ran.passed)
    throw new Failed(`the ${family} UI runner did not start, before pairing`);
  if (!ran.stages.includes("runner-ready"))
    throw new Failed(`the ${family} UI runner never said it was ready`);
};

/** Every step of the one pairing, in the order the UI test takes them. */
const PAIRED = [
  "link-verified",
  "relay-ready",
  "app-backgrounded",
  "link-returned",
  "link-foreground",
  "offer-resumed",
  "offer-visible",
  "code-confirmed",
  "confirmed",
  "offer-dismissed",
  "original-board",
];

/** Accept the one pairing offer. A run that may have used it is never repeated. */
export const pair = async (
  family: Family,
  run: RunUi,
  restart: () => Promise<unknown>,
  reached: (step: "health" | "paired" | "connected") => boolean,
): Promise<void> => {
  let ran = await run();
  if (ran.stalled && !reached("health")) {
    say(
      `${family}: the UI runner never reached its test, so the offer is unused; starting it once more`,
    );
    await restart();
    ran = await run();
  }
  if (!ran.passed) {
    if (reached("connected"))
      throw new Failed(
        `the old ${family} app authenticated but the UI test did not confirm ${OLD_BOARD}`,
      );
    if (ran.stages.includes("offer-dismissed"))
      throw new Failed(
        `${family} pairing stopped ${reached("paired") ? "before the board stream" : reached("health") ? "before registration" : "before relay health"} after the offer closed`,
      );
    throw new Failed(
      `the ${family} UI test did not accept the pairing or open an authenticated board stream`,
    );
  }
  const missing = PAIRED.find((stage) => !ran.stages.includes(stage));
  if (missing)
    throw new Failed(`the ${family} runner did not confirm ${missing}`);
};

export type Family = "iPhone" | "iPad";

export type Simulators = {
  readonly make: () => Promise<string>;
  readonly boot: (udid: string) => Promise<boolean>;
  readonly drop: (udid: string) => Promise<void>;
};

/** A simulator that will not boot is replaced once. */
export const bootedSimulator = async (
  family: Family,
  { make, boot, drop }: Simulators,
): Promise<string> => {
  const first = await make();
  if (await boot(first)) return first;
  say(`${family} did not boot; trying a fresh simulator once`);
  await drop(first);
  const second = await make();
  if (await boot(second)) return second;
  throw new Failed(`${family} did not boot`);
};

export const simulatorsFor = async (
  family: Family,
  helper: string,
  scratch: string,
  closers: Closers,
): Promise<Simulators> => {
  const runtimes = join(scratch, "runtimes.json");
  writeFileSync(runtimes, await sim("list", "runtimes", "--json"));
  const picked = await bounded([helper, "pick", runtimes, family], 60_000);
  const [runtime, type] = picked.said.split(" ");
  if (picked.code !== 0 || !runtime || !type)
    throw new Failed(`no simulator offers an ${family}`);
  const made = new Set<string>();
  const drop = async (udid: string) => {
    if (!made.has(udid)) return;
    await trySim("shutdown", udid);
    if ((await trySim("delete", udid)).code !== 0)
      throw new Failed(`the ${family} simulator ${udid} was not deleted`);
    made.delete(udid);
  };
  // Named before it is made, so one whose making was cut short is found too.
  const names = new Set<string>();
  closers.push(async () => {
    if (names.size === 0) return;
    const { devices } = JSON.parse(await sim("list", "devices", "--json")) as {
      devices: Record<string, { name: string; udid: string }[]>;
    };
    for (const { name, udid } of Object.values(devices).flat())
      if (names.has(name)) {
        made.add(udid);
        await drop(udid);
      }
  });
  return {
    make: async () => {
      const name = `tend-upgrade-${family}-${crypto.randomUUID().slice(0, 12)}`;
      names.add(name);
      const udid = await sim("create", name, type, runtime);
      if (!/^[A-F0-9-]{36}$/i.test(udid))
        throw new Failed(`the ${family} simulator has no identifier`);
      made.add(udid);
      say(`booting ${family} (${type} on ${runtime}) as ${udid}`);
      return udid;
    },
    boot: async (udid) => {
      const start = realClock.now();
      const { code } = await trySim("bootstatus", udid, "-b");
      say(
        `${family} ${code === 0 ? "booted" : "failed to boot"} in ${secondsSince(start)}`,
      );
      return code === 0;
    },
    drop,
  };
};

const appsMatch = (one: string, other: string): boolean => {
  if (!existsSync(one) && !existsSync(other)) return true;
  return (
    existsSync(one) &&
    existsSync(other) &&
    readFileSync(one).equals(readFileSync(other))
  );
};

/** One test at a time, and none of the traces and diagnostics that outlast a slow simulator. */
export const uiTestCommand = (
  udid: string,
  config: string,
  tests: readonly string[],
  results: string,
): readonly string[] => [
  ...["xcodebuild", "test-without-building", "-xctestrun", config],
  ...["-destination", `platform=iOS Simulator,id=${udid}`],
  ...tests.map((test) => `-only-testing:PairingTests/${test}`),
  ...["-parallel-testing-enabled", "NO"],
  ...["-enableCodeCoverage", "NO"],
  ...["-enablePerformanceTestsDiagnostics", "NO"],
  ...["-collect-test-diagnostics", "never"],
  ...["-resultBundlePath", results],
];

const upgrade = async (
  family: Family,
  apps: { readonly old: string; readonly next: string },
  asked: Asked,
  runner: string,
  closers: Closers,
): Promise<void> => {
  const oldSource = oldSourceFor(asked);
  const next = await appAt(apps.next);
  const why = refusedApps(await appAt(apps.old), next, asked);
  if (why !== null) throw new Refused(why);
  if (!isRunner(runner))
    throw new Refused(`${runner} holds no built UI test runner`);
  const executable = next.CFBundleExecutable!;

  const scratch = await mkdtemp(
    join(needed("RUNNER_TEMP"), "tend-ios-upgrade-"),
  );
  closers.push(() => rm(scratch, { recursive: true, force: true }));
  const helper = join(runner, "mobile-ios");
  const products = join(scratch, "Products");
  await $`/bin/cp -a ${join(runner, "Products")} ${products}`.quiet();
  const spec = specIn(products)!;

  const simulators = await simulatorsFor(family, helper, scratch, closers);
  const udid = await bootedSimulator(family, simulators);
  const began = realClock.now();
  const stopped = await stopServices(
    UNUSED_SERVICES,
    async (verb, service) =>
      (await trySim("spawn", udid, "launchctl", verb, service)).code,
  );
  say(`${family}: ${stopped}, in ${secondsSince(began)}`);
  say(
    await settle(
      family,
      realClock,
      async () =>
        processesIn(await $`ps -axo pid=,ppid=,pcpu=,command=`.quiet().text()),
      udid,
    ),
  );

  const uiLog = join(scratch, "ui-test.log");
  const uiTest = (phase: string, config: string, tests: readonly string[]) => {
    const results = join(scratch, `${phase}.xcresult`);
    return async (): Promise<UiRun> => {
      rmSync(results, { recursive: true, force: true });
      const start = realClock.now();
      say(`${family} ${phase}: starting the UI runner`);
      const ended = await bounded(
        uiTestCommand(udid, config, tests, results),
        UI_LIMIT_MS,
        { log: uiLog },
      );
      const ran = uiRun(readFileSync(uiLog, "utf8"), ended, start);
      for (const line of ran.report) say(`${family} ${phase}: ${line}`);
      const warning = warningOf(family, ran);
      if (warning !== null) console.log(warning);
      return ran;
    };
  };
  const restartRunner = () => trySim("terminate", udid, RUNNER);

  const home: Homes = homes(
    {
      sources: { old: oldSource, new: join(import.meta.dir, "../..") },
      folder: join(scratch, "peer"),
      tls: null,
    },
    until,
    say,
    closers,
  );
  const install = async (side: "old" | "new", from: string) => {
    await sim("install", udid, from).catch(() => {
      throw new Failed(`the ${side} app did not install on ${family}`);
    });
    const at = await sim("get_app_container", udid, PACKAGE, "app");
    const wrong = refusedApp(
      `installed ${side}`,
      await appAt(at),
      side === "old" ? asked.old : asked.next,
    );
    if (wrong !== null) throw new Failed(wrong);
    for (const file of [executable, `${executable}.debug.dylib`])
      if (!appsMatch(join(from, file), join(at, file)))
        throw new Failed(`${family} installed bytes differ for ${file}`);
  };
  const isRunning = async (pid: string) =>
    (await $`ps -o comm= -p ${pid}`.nothrow().quiet().text())
      .trim()
      .endsWith(`/${executable}`);
  const launch = async (side: "old" | "new") => {
    const launched = await sim("launch", udid, PACKAGE);
    const pid = /^dev\.tend\.window: (\d+)$/.exec(launched)?.[1];
    if (!pid)
      throw new Failed(
        `the ${side} app did not launch on ${family}: ${launched}`,
      );
    return pid;
  };
  const screen = async (): Promise<string> => {
    const picture = join(scratch, "screen.png");
    await sim("io", udid, "screenshot", "--type=png", picture);
    const read = await bounded([helper, "read", picture], 10_000, {
      graceMs: 0,
    });
    if (read.code !== 0) throw new CommandFailed("the screen was not read");
    return read.said;
  };

  try {
    await warmUp(
      family,
      uiTest("preflight", spec, ["PairingTests/testRunnerReady", "EntryTests"]),
      restartRunner,
    );
    await install("old", apps.old);
    const oldPid = await launch("old");
    await pairingStays(realClock, 180_000, async () =>
      readsPairing(await screen()),
    );
    const oldHome = await home.start("old");
    const offer = join(products, "pair.xctestrun");
    copyFileSync(spec, offer);
    const written = await bounded(
      [helper, "prepare", offer, join(home.folder, "link")],
      60_000,
    );
    if (written.code !== 0)
      throw new Failed("the pairing test environment was not written");
    await pair(
      family,
      uiTest("pairing", offer, ["PairingTests/testAcceptOnePairing"]),
      restartRunner,
      (step) => home.wrote(`old.${step}`),
    );
    rmSync(offer);
    if (!(await isRunning(oldPid)))
      throw new Failed(
        `the old app restarted while accepting the pairing on ${family}`,
      );
    await oldHome.connected();
    say(`the old ${family} app displayed ${OLD_BOARD}`);

    await trySim("terminate", udid, PACKAGE);
    await until(
      30_000,
      `the old app did not stop on ${family}`,
      async () => !(await isRunning(oldPid)),
    );
    await oldHome.stop();
    await install("new", apps.next);
    const newHome = await home.start("new");
    const newPid = await launch("new");
    await newHome.connected();
    await boardStays(
      realClock,
      async () =>
        (await isRunning(newPid)) &&
        (await screen()).toLowerCase().includes(NEW_BOARD.toLowerCase()),
    );
    if (!(await isRunning(newPid)))
      throw new Failed(`the new app stopped on ${family}`);
  } catch (error) {
    const actions = existsSync(uiLog)
      ? safeLines(
          readFileSync(uiLog, "utf8"),
          /^ +t = +[0-9.]+s |TEND_PAIR_REASON /,
          60,
        )
      : [];
    for (const line of [...actions, ...home.reports()])
      console.error(`ios-upgrade evidence: ${line}`);
    throw error;
  }
  await simulators.drop(udid);
  say(
    `passed on ${family}: ${asked.old.version} (${asked.old.number}) updated in place to ${asked.next.version} (${asked.next.number}) with its pairing kept`,
  );
};

const specIn = (products: string): string | null => {
  const found = existsSync(products)
    ? [...new Bun.Glob("*.xctestrun").scanSync(products)]
    : [];
  return found.length === 1 ? join(products, found[0]!) : null;
};

/** Whether a folder holds everything `buildRunner` leaves there. */
const isRunner = (folder: string): boolean => {
  const tests = join(
    folder,
    "Products/Debug-iphonesimulator/PairingTests-Runner.app",
  );
  return (
    specIn(join(folder, "Products")) !== null &&
    [
      join(folder, "mobile-ios"),
      join(tests, "PairingTests-Runner"),
      join(tests, "PlugIns/PairingTests.xctest/PairingTests"),
    ].every(isFull)
  );
};

/** The UI tests and the helper beside them, built into `folder` unless a cache already left them there. */
const buildRunner = async (folder: string, closers: Closers) => {
  if (isRunner(folder)) say("reused the built UI test runner");
  else {
    mkdirSync(folder, { recursive: true });
    const scratch = await mkdtemp(
      join(needed("RUNNER_TEMP"), "tend-ios-runner-"),
    );
    closers.push(() => rm(scratch, { recursive: true, force: true }));
    const made = join(scratch, "mobile-ios");
    const project = join(scratch, "ui");
    await $`/bin/cp -R ${join(import.meta.dir, "pairing")} ${project}`.quiet();
    const builds = await Promise.allSettled([
      $`xcrun swiftc -O -o ${made} ${join(import.meta.dir, "mobile-ios.swift")}`.quiet(),
      $`xcodegen generate && xcodebuild -quiet -project PairingGate.xcodeproj -scheme PairingGate -derivedDataPath ${join(scratch, "tests")} -destination ${"generic/platform=iOS Simulator"} ${`ARCHS=${process.arch === "x64" ? "x86_64" : "arm64"}`} build-for-testing`
        .cwd(project)
        .quiet(),
    ]);
    for (const build of builds)
      if (build.status === "rejected") throw build.reason;
    const products = join(scratch, "tests/Build/Products");
    const spec = specIn(products);
    if (spec === null) throw new Failed("the UI tests left no one test plan");
    await $`${made} preflight ${spec}`.quiet();
    rmSync(join(folder, "Products"), { recursive: true, force: true });
    await $`/bin/cp -a ${products} ${join(folder, "Products.new")}`.quiet();
    renameSync(join(folder, "Products.new"), join(folder, "Products"));
    copyFileSync(made, join(folder, "mobile-ios"));
    if (!isRunner(folder)) throw new Failed("the UI test runner is incomplete");
  }
  await packed("ios-ui-runner", folder, ["mobile-ios", "Products"]);
};

const packed = async (
  name: string,
  folder: string,
  files: readonly string[],
) => {
  const temp = needed("RUNNER_TEMP");
  await $`tar -czf ${join(temp, `${name}.tar.gz`)} -C ${folder} ${files}`.env({
    ...process.env,
    COPYFILE_DISABLE: "1",
  });
  await writeChecksum(temp, `${name}.tar.gz`);
};

/**
 * Tauri can insist on an exact matching runtime even when Xcode supports a
 * generic simulator build for an installed earlier one, so this builds without it.
 */
export const buildForAnyRuntime = async (
  source: string,
  { version, number }: Release,
  patch: Readonly<Record<string, unknown>>,
): Promise<void> => {
  const project = join(source, "native/shell/gen/apple");
  const env = {
    ...process.env,
    IPHONEOS_DEPLOYMENT_TARGET: "16.0",
    TAURI_IOS_PROJECT_PATH: project,
    TAURI_IOS_APP_NAME: "tend-window_iOS",
    TAURI_CONFIG: JSON.stringify({
      ...patch,
      version,
      bundle: { iOS: { bundleVersion: number } },
    }),
  };
  await $`cargo build --locked --manifest-path native/shell/Cargo.toml --lib --target aarch64-apple-ios-sim`
    .cwd(source)
    .env(env);
  mkdirSync(join(project, "Externals/arm64/debug"), { recursive: true });
  copyFileSync(
    join(source, ".cache/cargo/aarch64-apple-ios-sim/debug/libtend_window.a"),
    join(project, "Externals/arm64/debug/libapp.a"),
  );
  const read = (name: string) => readFileSync(join(project, name), "utf8");
  const spec = Bun.YAML.parse(read("project.yml")) as {
    include?: string[];
    targets: Record<
      string,
      {
        preBuildScripts?: { name: string }[];
        info: { properties: Record<string, unknown> };
      }
    >;
  };
  const app = spec.targets["tend-window_iOS"]!;
  if (
    app.preBuildScripts?.length !== 1 ||
    app.preBuildScripts[0]!.name !== "Build Rust Code"
  )
    throw new Failed("Tauri's project has other build phases than expected");
  delete app.preBuildScripts;
  const versions = {
    CFBundleShortVersionString: version,
    CFBundleVersion: number,
  };
  Object.assign(app.info.properties, versions);
  if (spec.include?.includes("surfaces.yml")) {
    const surfaces = JSON.parse(read("surfaces.yml"));
    for (const target of ["TendWidget", "TendShare"])
      Object.assign(surfaces.targets[target].info.properties, versions);
    writeFileSync(
      join(project, "proof-surfaces.yml"),
      JSON.stringify(surfaces),
    );
    spec.include = spec.include.map((path) =>
      path === "surfaces.yml" ? "proof-surfaces.yml" : path,
    );
  }
  writeFileSync(join(project, "proof.yml"), JSON.stringify(spec));
  await $`xcodegen generate --spec proof.yml`.cwd(project).env(env);
  await $`/usr/libexec/PlistBuddy -c ${"Merge ../../Info.ios.plist"} tend-window_iOS/Info.plist`.cwd(
    project,
  );
  await $`xcodebuild -quiet -project tend-window.xcodeproj -scheme tend-window_iOS -configuration debug -sdk iphonesimulator -destination ${"generic/platform=iOS Simulator"} -derivedDataPath ${join(project, ".proof")} ${"ARCHS=arm64"} ${"IPHONEOS_DEPLOYMENT_TARGET=16.0"} ${`CONFIGURATION_BUILD_DIR=${join(project, "build/arm64-sim")}`} build`
    .cwd(project)
    .env(env);
};

/**
 * One side's simulator app. The simulator CLI otherwise calls both apps 1.0.0,
 * so the version goes into the config before Xcode generates the project.
 */
const buildApp = async (
  side: "old" | "new",
  asked: Asked,
  closers: Closers,
): Promise<void> => {
  needed("RUNNER_TEMP");
  const from = side === "old" ? needed("BASE_DIR") : process.cwd();
  const { version, number } = side === "old" ? asked.old : asked.next;
  if (side === "old") shareCargo(from);
  const config = join(from, "native/shell/tauri.ios.conf.json");
  const saved = readFileSync(config, "utf8");
  const settings = JSON.parse(saved);
  closers.push(() => writeFileSync(config, saved));
  writeFileSync(
    config,
    JSON.stringify({
      ...settings,
      version,
      bundle: {
        ...settings.bundle,
        iOS: { ...settings.bundle?.iOS, bundleVersion: number },
      },
    }),
  );
  const built = await $`bun run build:phone-sim 2>&1`.cwd(from).nothrow();
  if (built.exitCode !== 0) {
    if (
      !/Xcode Simulator SDK [0-9.]+ is not installed/.test(
        built.stdout.toString(),
      )
    )
      throw new Failed(`the ${side} app did not build`);
    await buildForAnyRuntime(from, { version, number }, {});
  }
  await packed(`sim-${side}`, join(from, APP), ["Tend.app"]);
};

const USAGE =
  "usage: bun tooling/release/ios-upgrade.ts runner, build old|new, or upgrade iPhone|iPad <old Tend.app> <new Tend.app>";

const main = async (words: readonly string[], closers: Closers) => {
  const [verb, first, ...apps] = words;
  if (verb === "runner" && words.length === 1) {
    process.umask(0o077);
    return buildRunner(needed("TEND_IOS_UI_CACHE"), closers);
  }
  if (verb === "build" && words.length === 2)
    if (first === "old" || first === "new")
      return buildApp(first, askedFor(), closers);
  if (verb === "upgrade" && apps.length === 2)
    if (first === "iPhone" || first === "iPad") {
      process.umask(0o077);
      return upgrade(
        first,
        { old: apps[0]!, next: apps[1]! },
        askedFor(),
        needed("TEND_IOS_UI_CACHE"),
        closers,
      );
    }
  throw new Refused(USAGE);
};

if (import.meta.main)
  await runCheck("ios-upgrade", (closers) =>
    main(process.argv.slice(2), closers),
  );
