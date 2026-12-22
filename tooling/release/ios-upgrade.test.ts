import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import {
  type App,
  bootedSimulator,
  bounded,
  cpuOf,
  hasSettled,
  pair,
  processesIn,
  readsPairing,
  refusedApps,
  settle,
  stopServices,
  type UiRun,
  uiRun,
  uiTestCommand,
  warmUp,
  warningOf,
} from "./ios-upgrade";
import type { Asked } from "./phone-upgrade";

const ASKED: Asked = {
  old: { version: "0.1.77", number: "1077" },
  next: { version: "0.1.78", number: "1078" },
};

const OLD: App = {
  CFBundleIdentifier: "dev.tend.window",
  CFBundleShortVersionString: "0.1.77",
  CFBundleVersion: "1077",
  CFBundleExecutable: "Tend",
  CFBundleSupportedPlatforms: ["iPhoneSimulator"],
  UIDeviceFamily: [1, 2],
};
const NEXT: App = {
  ...OLD,
  CFBundleShortVersionString: "0.1.78",
  CFBundleVersion: "1078",
};

/** What a rejected promise said, or that it was kept. */
const outcome = (work: Promise<unknown>) =>
  work.then(
    () => "passed",
    (error: Error) => error.message,
  );

test("only the exact two asked builds of Tend, for simulators of both kinds, are compared", () => {
  expect(refusedApps(OLD, NEXT, ASKED)).toBeNull();
  for (const [changed, why] of [
    [
      { CFBundleIdentifier: "dev.other.app" },
      "the new build is dev.other.app, not dev.tend.window",
    ],
    [
      { CFBundleShortVersionString: "0.1.79" },
      "the new build says it is 0.1.79, not 0.1.78",
    ],
    [
      { CFBundleVersion: "1079" },
      "new iOS build number 1079 differs from 1078",
    ],
    [
      { CFBundleSupportedPlatforms: ["iPhoneOS"] },
      "the new build is not made for the iOS simulator",
    ],
    [
      { UIDeviceFamily: [1] },
      "the new build does not run on both iPhone and iPad",
    ],
    [{ CFBundleExecutable: "" }, "the new build names no executable"],
  ] as const)
    expect(refusedApps(OLD, { ...NEXT, ...changed }, ASKED)).toBe(why);
  expect(refusedApps({ ...OLD, CFBundleVersion: "1076" }, NEXT, ASKED)).toBe(
    "old iOS build number 1076 differs from 1077",
  );
  expect(refusedApps({}, NEXT, ASKED)).toContain("the old build is undefined");
});

test("the old phone can start at discovery or at the original manual form", () => {
  expect(readsPairing("Scan the code\nType a code")).toBeTrue();
  expect(readsPairing("Pair this iPad with Tend")).toBeTrue();
  expect(readsPairing("Type a code")).toBeFalse();
  expect(readsPairing("Scanning\nType a code")).toBeFalse();
});

const STARTED = 1_766_000_000_000;
const stage = (name: string, after = 5) =>
  `TEND_PAIR_STAGE ${name} at ${STARTED / 1000 + after}`;
const ran = (lines: readonly string[], code = 0, expired = false) =>
  uiRun(lines.join("\n"), { code, expired }, STARTED);

describe("a UI test run", () => {
  test("reports each stage once, with when it came, and never anything else from its log", () => {
    const secret = "tend://pair?code=must-not-escape";
    const run = ran([
      stage("runner-started", 3),
      stage("runner-ready", 9),
      stage("runner-ready", 12),
      `TEND_PAIR_STAGE link-verified ${secret}`,
      `TEND_PAIR_STAGE ${secret}`,
      stage("case-passed", 20),
    ]);
    expect(run).toEqual({
      passed: true,
      stalled: false,
      stages: [
        "runner-started",
        "runner-ready",
        "link-verified",
        "case-passed",
      ],
      report: [
        "runner-started after 3s",
        "runner-ready after 9s",
        "link-verified",
        "case-passed after 20s",
        "ended with 0",
      ],
    });
  });

  test("a dialog disqualifies even a successful run without printing its contents", () => {
    for (const alert of ["system-alert", "app-alert"]) {
      const run = ran([
        stage("original-board"),
        `TEND_PAIR_STAGE ${alert} private-dialog-content`,
        stage("case-passed"),
      ]);
      expect(run.passed).toBeFalse();
      expect(run.report.join("\n")).toContain(alert);
      expect(run.report.join("\n")).not.toContain("private-dialog-content");
    }
  });

  test("one that reached its limit has not passed, and says whether its test was done", () => {
    const done = ran([stage("runner-ready"), stage("case-passed")], 0, true);
    expect([done.passed, done.stalled, done.report.at(-1)]).toEqual([
      false,
      false,
      "stopped at its 180-second limit, after the test completed",
    ]);
    const stuck = ran([stage("link-verified")], 143, true);
    expect([stuck.stalled, stuck.report.at(-1)]).toEqual([
      false,
      "stopped at its 180-second limit, before the test completed",
    ]);
  });

  test("only one that never entered any test, because the simulator was slow, counts as stalled", () => {
    const entered =
      "Test Case '-[PairingTests.EntryTests testSlowPairing]' started.";
    for (const [run, stalled] of [
      [ran([], 143, true), true],
      [ran([], 70), true],
      [ran([], 65), false],
      [ran([entered], 143, true), false],
      [ran([entered], 70), false],
      [ran([stage("runner-started")], 70), false],
    ] as const)
      expect([run.passed, run.stalled]).toEqual([false, stalled]);
    expect(ran([], 70).report).toEqual([
      "no test was entered",
      "ended with 70",
    ]);
    expect(ran([entered], 70).report[0]).toBe("a test case started");
  });
});

test("a dropped tap that was repeated is shown as a warning, though the run passed", () => {
  const passed = [stage("confirmed"), stage("case-passed")];
  expect(warningOf("iPhone", ran(passed))).toBeNull();
  expect(
    warningOf("iPhone", ran([stage("tap-repeated"), ...passed])),
  ).toStartWith("::warning title=iPhone dropped a tap on Pair::");
});

test("UI tests run one at a time, without coverage, performance traces or failure diagnostics", () => {
  const command = uiTestCommand(
    "UDID",
    "/plan.xctestrun",
    ["PairingTests/testRunnerReady", "EntryTests"],
    "/results",
  ).join(" ");
  for (const part of [
    "xcodebuild test-without-building -xctestrun /plan.xctestrun",
    "-destination platform=iOS Simulator,id=UDID",
    "-only-testing:PairingTests/PairingTests/testRunnerReady -only-testing:PairingTests/EntryTests",
    "-parallel-testing-enabled NO",
    "-enableCodeCoverage NO",
    "-enablePerformanceTestsDiagnostics NO",
    "-collect-test-diagnostics never",
  ])
    expect(command).toContain(part);
});

/** A UI runner that gives these runs in turn, and what was asked of it. */
const runnerOf = (...runs: readonly UiRun[]) => {
  const asked: string[] = [];
  const left = [...runs];
  return {
    asked,
    run: async () => {
      asked.push("run");
      return left.shift()!;
    },
    restart: async () => asked.push("restart"),
  };
};
const STALLED = ran([], 70);
const BROKEN = ran([stage("runner-started")], 65);
const READY = ran([stage("runner-ready"), stage("case-passed")]);

test("a runner that stalled is started once more, clean; one that failed otherwise, or twice, fails", async () => {
  const warmed = async (...runs: readonly UiRun[]) => {
    const { asked, run, restart } = runnerOf(...runs);
    return [await outcome(warmUp("iPhone", run, restart)), asked];
  };
  const failed = "the iPhone UI runner did not start, before pairing";
  expect(await warmed(READY)).toEqual(["passed", ["run"]]);
  expect(await warmed(STALLED, READY)).toEqual([
    "passed",
    ["run", "restart", "run"],
  ]);
  expect(await warmed(STALLED, STALLED, READY)).toEqual([
    failed,
    ["run", "restart", "run"],
  ]);
  expect(await warmed(BROKEN, READY)).toEqual([failed, ["run"]]);
  expect(await warmed(ran([]))).toEqual([
    "the iPhone UI runner never said it was ready",
    ["run"],
  ]);
});

describe("the one pairing", () => {
  const STEPS = [
    ...["link-verified", "relay-ready", "app-backgrounded", "link-returned"],
    ...["link-foreground", "offer-resumed", "offer-visible", "code-confirmed"],
    ...["confirmed", "offer-dismissed", "original-board"],
  ];
  const paired = async (
    runs: readonly UiRun[],
    ...reached: readonly string[]
  ) => {
    const { asked, run, restart } = runnerOf(...runs);
    return [
      await outcome(
        pair("iPad", run, restart, (step) => reached.includes(step)),
      ),
      asked.length,
    ];
  };
  const PAIRED = ran(STEPS.map((name) => stage(name)));

  test("counts only when the runner confirmed every step", async () => {
    expect(await paired([PAIRED], "health", "paired", "connected")).toEqual([
      "passed",
      1,
    ]);
    for (const missing of STEPS)
      expect(
        await paired(
          [
            ran(
              STEPS.filter((one) => one !== missing).map((one) => stage(one)),
            ),
          ],
          "connected",
        ),
      ).toEqual([`the iPad runner did not confirm ${missing}`, 1]);
  });

  test("is tried again only while the offer is surely unused", async () => {
    expect(await paired([STALLED, PAIRED])).toEqual(["passed", 3]);
    const refused =
      "the iPad UI test did not accept the pairing or open an authenticated board stream";
    expect(await paired([STALLED, STALLED, PAIRED])).toEqual([refused, 3]);
    expect(await paired([STALLED, PAIRED], "health")).toEqual([refused, 1]);
    expect(await paired([BROKEN, PAIRED])).toEqual([refused, 1]);
  });

  test("names where it stopped once the offer closed", async () => {
    const closed = [ran([stage("offer-dismissed"), stage("pair-refused")], 65)];
    expect(await paired(closed)).toEqual([
      "iPad pairing stopped before relay health after the offer closed",
      1,
    ]);
    expect(await paired(closed, "health")).toEqual([
      "iPad pairing stopped before registration after the offer closed",
      1,
    ]);
    expect(await paired(closed, "health", "paired")).toEqual([
      "iPad pairing stopped before the board stream after the offer closed",
      1,
    ]);
    expect(await paired(closed, "health", "paired", "connected")).toEqual([
      "the old iPad app authenticated but the UI test did not confirm Amber Grove",
      1,
    ]);
  });
});

test("a stuck screen reader cannot outlive its limit, even when it ignores being asked to stop", async () => {
  const start = performance.now();
  const { expired, code } = await bounded(
    ["bash", "-c", 'trap "" TERM; while :; do :; done'],
    200,
    { graceMs: 0 },
  );
  expect([expired, code]).toEqual([true, 137]);
  expect(performance.now() - start).toBeLessThan(1500);
});

test("a simulator that does not boot is replaced once by a fresh one", async () => {
  const booting = async (...boots: readonly boolean[]) => {
    const did: string[] = [];
    const left = [...boots];
    let made = 0;
    const got = await bootedSimulator("iPhone", {
      make: async () => {
        did.push(`make ${++made}`);
        return String(made);
      },
      boot: async () => left.shift()!,
      drop: async (udid) => void did.push(`drop ${udid}`),
    }).catch((error: Error) => error.message);
    return [got, did];
  };
  expect(await booting(true)).toEqual(["1", ["make 1"]]);
  expect(await booting(false, true)).toEqual([
    "2",
    ["make 1", "drop 1", "make 2"],
  ]);
  expect(await booting(false, false, true)).toEqual([
    "iPhone did not boot",
    ["make 1", "drop 1", "make 2"],
  ]);
});

test("only the simulators a check named are deleted, even one whose making was cut short", async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "tend-sims-")));
  try {
    const program = (name: string, body: string) =>
      writeFileSync(join(dir, name), `#!/bin/bash\n${body}\n`, {
        mode: 0o700,
      });
    program("helper", "echo runtime type");
    program(
      "xcrun",
      `case "$2 $3" in
"list runtimes") echo '{}' ;;
"create "*) echo "$3" >> "$DIR/made"; [[ $(wc -l < "$DIR/made") -gt 1 ]] || echo 11111111-2222-3333-4444-555555555555 ;;
"list devices") first=$(sed -n 1p "$DIR/made") second=$(sed -n 2p "$DIR/made")
  echo '{"devices":{"iOS":[{"name":"iPhone 16","udid":"THEIRS"},{"name":"tend-upgrade-iPhone-other","udid":"ANOTHER"},{"name":"'$first'","udid":"11111111-2222-3333-4444-555555555555"},{"name":"'$second'","udid":"CUTSHORT"}]}}' ;;
*) echo "$2 $3" >> "$DIR/did" ;;
esac`,
    );
    writeFileSync(
      join(dir, "check.ts"),
      `import { simulatorsFor } from ${JSON.stringify(join(import.meta.dir, "ios-upgrade.ts"))};
import { runCheck } from ${JSON.stringify(join(import.meta.dir, "gate.ts"))};
await runCheck("sims", async (closers) => {
  const { make } = await simulatorsFor("iPhone", "${dir}/helper", "${dir}", closers);
  await make();
  await make();
});`,
    );
    const done = Bun.spawnSync([process.execPath, join(dir, "check.ts")], {
      env: { PATH: `${dir}:/usr/bin:/bin`, DIR: dir },
      stdout: "ignore",
      stderr: "pipe",
    });
    expect([done.exitCode, done.stderr.toString()]).toEqual([
      1,
      "sims failed: the iPhone simulator has no identifier\n",
    ]);
    expect(readFileSync(join(dir, "did"), "utf8").trim().split("\n")).toEqual([
      "shutdown 11111111-2222-3333-4444-555555555555",
      "delete 11111111-2222-3333-4444-555555555555",
      "shutdown CUTSHORT",
      "delete CUTSHORT",
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("each unused service is stopped even if disabling it fails, and the count says what really stopped", async () => {
  const asked: string[] = [];
  const services = ["one", "two", "three", "four", "five", "six", "seven"];
  const said = await stopServices(services, async (verb, service) => {
    asked.push(`${verb} ${service}`);
    if (verb === "disable") return 1;
    return (
      { "system/com.apple.two": 3, "system/com.apple.six": 5 }[service] ?? 0
    );
  });
  expect(said).toBe(
    "5 of 7 unused services stopped, 1 not loaded, 1 failed: six (5)",
  );
  expect(asked).toHaveLength(14);
  for (const name of services)
    expect(asked.indexOf(`disable system/com.apple.${name}`)).toBeLessThan(
      asked.indexOf(`bootout system/com.apple.${name}`),
    );
});

const listing = (cpu: number) => `
    1     0   3.0 /sbin/launchd
  500     1   2.0 launchd_sim /Library/CoreSimulator/Devices/OTHER/data/bootstrap.plist
  501   500  90.0 /usr/libexec/healthd
  600     1   1.5 launchd_sim /Library/CoreSimulator/Devices/MINE/data/bootstrap.plist
  601   600 ${cpu.toFixed(1)} /usr/libexec/searchd --quick
  602   601   0.5 /usr/libexec/helperd`;

test("a simulator's load is its own processes and theirs, not another's", () => {
  expect(cpuOf(processesIn(listing(40)), "MINE")).toBe(42);
  expect(cpuOf(processesIn(listing(40)), "OTHER")).toBe(92);
  expect(cpuOf(processesIn(listing(40)), "GONE")).toBeNull();
});

test("a new simulator has settled once quiet, or steady well below its peak", () => {
  expect(hasSettled([10, 10])).toBeFalse();
  expect(hasSettled([414, 20, 520, 49, 10, 10])).toBeTrue();
  expect(hasSettled([414, 20, 520, 49, 10])).toBeFalse();
  expect(hasSettled([300, 290, 250, 110, 100, 95])).toBeTrue();
  expect(hasSettled([300, 40, 260, 90, 200, 80])).toBeFalse();
  expect(hasSettled([300, 300, 300, 300])).toBeFalse();
});

test("one that stays at its peak is tested anyway, saying what is busy, and one that is gone fails", async () => {
  let now = 0;
  const clock = {
    now: () => now,
    sleep: async (ms: number) => void (now += ms),
  };
  const settling = (cpu: number, udid: string) =>
    settle("iPhone", clock, async () => processesIn(listing(cpu)), udid);
  expect(await settling(300, "MINE")).toStartWith(
    "iPhone is still using 302% CPU after 120s; testing anyway. Busiest: searchd 300%, healthd 90%, launchd 3%",
  );
  now = 0;
  expect(await settling(10, "MINE")).toBe(
    "iPhone settled at 12% CPU in 6s, from a peak of 12%",
  );
  expect(await outcome(settling(10, "GONE"))).toBe(
    "the iPhone simulator's processes were not found",
  );
});

test("iOS waits for the original fixture garden, even if another text field remains", () => {
  const testCase = readFileSync(
    join(import.meta.dir, "pairing/Pairing.swift"),
    "utf8",
  );
  expect(testCase).toContain('"Amber Grove"');
  expect(testCase).toContain("originalGarden.waitForExistence(timeout: $0)");
  expect(testCase).toContain("waitForBoard(");
  expect(testCase).not.toContain("field.waitForNonExistence");
});

test("the initialized app must receive the system link and show its exact code before every tap", () => {
  const swift = readFileSync(
    join(import.meta.dir, "pairing/Pairing.swift"),
    "utf8",
  );
  const order = [
    "app.activate()",
    "XCUIDevice.shared.press(.home)",
    'stage("app-backgrounded")',
    "XCUIDevice.shared.system.open(offer.url)",
    'stage("link-foreground")',
    'stage("offer-resumed")',
    "pair.waitForExistence(timeout: remaining)",
    "offer.matches",
    'stage("code-confirmed")',
    "pair.tap()",
    'stage("confirmed")',
    "isTaken = pair.waitForNonExistence(timeout: 10)",
    "XCTAssertTrue(isTaken)",
    'stage("offer-dismissed")',
    'stage("original-board")',
  ].map((item) => swift.indexOf(item));
  expect(order.every((index) => index >= 0)).toBe(true);
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(swift.match(/system\.open\(offer.url\)/g)).toHaveLength(1);
  expect(swift.match(/XCUIDevice.shared.press\(\.home\)/g)).toHaveLength(2);
  expect(swift).toContain(
    "let deadline = ProcessInfo.processInfo.systemUptime + 15",
  );
  expect(swift.match(/\.tap\(\)/g)).toHaveLength(1);
  expect(swift).toContain("!system.alerts.firstMatch.exists");
  expect(swift).toContain("!app.alerts.firstMatch.exists");
  expect(swift).toContain("super.record(issue)");
  expect(swift).not.toMatch(
    /typeText|UIPasteboard|XCTAssertEqual|addUIInterruptionMonitor/,
  );
});

test("the runner stopped before a retry is the one the UI test project builds", () => {
  const project = readFileSync(
    join(import.meta.dir, "pairing/project.yml"),
    "utf8",
  );
  const prefix = project.match(/bundleIdPrefix: (\S+)/)![1];
  expect(project).toContain("  PairingTests:\n    type: bundle.ui-testing");
  expect(
    readFileSync(join(import.meta.dir, "ios-upgrade.ts"), "utf8"),
  ).toContain(`"${prefix}.PairingTests.xctrunner"`);
});

describe("the command", () => {
  let root = "";
  let checkout = "";
  let base = "";
  let temp = "";
  let cache = "";
  let log = "";
  const make = (file: string, body: string) => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `#!/bin/bash\nset -eu\n${body}\n`, { mode: 0o700 });
  };
  const run = async (
    words: readonly string[],
    env: Readonly<Record<string, string>> = {},
  ) => {
    writeFileSync(log, "");
    const child = Bun.spawn(
      [
        ...["bash", "-c", 'umask 022; exec "$@"', "ios-upgrade"],
        ...[
          process.execPath,
          join(import.meta.dir, "ios-upgrade.ts"),
          ...words,
        ],
      ],
      {
        cwd: checkout,
        env: {
          HOME: root,
          PATH: `${join(root, "bin")}:/usr/bin:/bin`,
          LOG: log,
          RUNNER_TEMP: temp,
          TEND_IOS_UI_CACHE: cache,
          BASE_DIR: base,
          CURRENT: "0.1.77",
          OLD_NUMBER: "1077",
          VERSION: "0.1.78",
          BUILD_NUMBER: "1078",
          ...env,
        },
        stdio: ["ignore", "ignore", "pipe"],
      },
    );
    const [said, code] = await Promise.all([
      new Response(child.stderr).text(),
      child.exited,
    ]);
    return {
      code,
      said,
      steps: readFileSync(log, "utf8").split("\n").filter(Boolean),
    };
  };
  const checks = (file: string) =>
    Bun.spawnSync(["shasum", "-a", "256", "-c", `${file}.sha256`], {
      cwd: temp,
    }).exitCode === 0;

  const CONFIG = "native/shell/tauri.ios.conf.json";
  const SAVED =
    '{ "version": "1.0.0", "bundle": { "iOS": { "team": "T" } } }\n';

  beforeAll(() => {
    root = mkdtempSync(join(realpathSync(tmpdir()), "tend-ios-test-"));
    checkout = join(root, "checkout");
    base = join(root, "current");
    temp = join(root, "temp");
    cache = join(root, "cache");
    log = join(root, "steps");
    mkdirSync(temp);
    make(join(base, "tooling/release/mobile-peer.ts"), "");
    for (const source of [checkout, base]) {
      mkdirSync(join(source, "native/shell"), { recursive: true });
      writeFileSync(join(source, CONFIG), SAVED);
    }
    make(
      join(root, "bin/bun"),
      `[[ "$*" == "run build:phone-sim" ]]
echo "umask $(umask)" >> "$LOG"
tr -d ' \n' < ${CONFIG} >> "$LOG"; echo >> "$LOG"
[[ -z "\${BROKEN:-}" ]] || exit 17
app=native/shell/gen/apple/build/arm64-sim/Tend.app
mkdir -p "$app" .cache/cargo; echo app > "$app/Tend"; echo lib > .cache/cargo/lib-"\${PWD##*/}"`,
    );
    make(
      join(root, "bin/xcrun"),
      `echo "xcrun $1" >> "$LOG"; [[ "$1" == swiftc ]] || exit 1
[[ -z "\${BROKEN:-}" ]] || { echo "no such module" >&2; exit 1; }
printf '#!/bin/bash\n' > "$4"; chmod +x "$4"`,
    );
    make(
      join(root, "bin/xcodegen"),
      "[[ -f project.yml && -f Pairing.swift ]]",
    );
    make(
      join(root, "bin/xcodebuild"),
      `echo "xcodebuild \${!#}" >> "$LOG"
while [[ "$1" != -derivedDataPath ]]; do shift; done
runner="$2/Build/Products/Debug-iphonesimulator/PairingTests-Runner.app"
mkdir -p "$runner/PlugIns/PairingTests.xctest"
echo built | tee "$runner/PairingTests-Runner" "$runner/PlugIns/PairingTests.xctest/PairingTests" "$2/Build/Products/PairingGate.xctestrun"`,
    );
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  test("builds each side as its own version with one Cargo cache, then puts the config back", async () => {
    for (const [side, version, number, source] of [
      ["old", "0.1.77", "1077", base],
      ["new", "0.1.78", "1078", checkout],
    ] as const) {
      const { code, steps } = await run(["build", side]);
      expect([code, steps]).toEqual([
        0,
        [
          "umask 0022",
          `{"version":"${version}","bundle":{"iOS":{"team":"T","bundleVersion":"${number}"}}}`,
        ],
      ]);
      expect(readFileSync(join(source, CONFIG), "utf8")).toBe(SAVED);
      expect(checks(`sim-${side}.tar.gz`)).toBeTrue();
    }
    expect(existsSync(join(checkout, ".cache/cargo/lib-current"))).toBeTrue();
    const broken = await run(["build", "new"], { BROKEN: "yes" });
    expect([broken.code, broken.said]).toEqual([
      1,
      "ios-upgrade failed: the new app did not build\n",
    ]);
    expect(readFileSync(join(checkout, CONFIG), "utf8")).toBe(SAVED);
  });

  test("builds the UI test runner once, packs it with a checksum, and rebuilds one that is incomplete", async () => {
    const built = ["xcrun swiftc", "xcodebuild build-for-testing"];
    const first = await run(["runner"]);
    expect([first.said, first.code]).toEqual(["", 0]);
    expect(first.steps.sort()).toEqual(built.sort());
    expect(checks("ios-ui-runner.tar.gz")).toBeTrue();
    expect(await run(["runner"])).toMatchObject({ code: 0, steps: [] });
    rmSync(join(cache, "Products/Debug-iphonesimulator"), { recursive: true });
    const again = await run(["runner"]);
    expect([again.code, again.steps.sort()]).toEqual([0, built.sort()]);
    const broken = await run(["runner"], {
      BROKEN: "yes",
      TEND_IOS_UI_CACHE: join(root, "empty"),
    });
    expect(broken.code).toBe(1);
    expect(broken.said).toContain("no such module");
    expect(
      readdirSync(temp).filter((name) => name.startsWith("tend-")),
    ).toEqual([]);
  });

  test("what cannot be an upgrade is refused before any simulator is made", async () => {
    const none = join(root, "none.app");
    for (const [words, env, why] of [
      [[], {}, "usage: bun tooling/release/ios-upgrade.ts"],
      [["build", "both"], {}, "usage: "],
      [["upgrade", "ipad", none, none], {}, "usage: "],
      [["upgrade", "iPad", none], {}, "usage: "],
      [
        ["upgrade", "iPad", none, none],
        { VERSION: "0.1.77" },
        "0.1.77 is not newer than 0.1.77",
      ],
      [
        ["upgrade", "iPad", none, none],
        { BASE_DIR: "current" },
        "BASE_DIR must name the absolute source folder of 0.1.77",
      ],
      [
        ["upgrade", "iPad", none, none],
        {},
        `${none} is not an app with an Info.plist`,
      ],
    ] as const) {
      const { code, said, steps } = await run(words, env);
      expect([code, steps]).toEqual([2, []]);
      expect(said).toContain(`ios-upgrade refused: ${why}`);
    }
  });
});
