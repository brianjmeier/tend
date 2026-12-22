import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import {
  accessSync,
  chmodSync,
  constants,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const script = resolve(import.meta.dir, "mobile-upgrade.sh");
let shared = "";
let oldSource = "";
let root = "";
let calls = "";

const writeStub = (path: string, body: string) => {
  mkdirSync(resolve(path, ".."), { recursive: true });
  writeFileSync(path, `#!/bin/bash\n${body}\n`);
  chmodSync(path, 0o755);
};

const loggedStub = (path: string, name: string, body: string) =>
  writeStub(path, `printf '%s %s\\n' '${name}' "$*" >> "$STUB_CALLS"\n${body}`);

const run = (args: readonly string[], env: Record<string, string> = {}) => {
  const done = Bun.spawnSync(["bash", script, ...args], {
    env: {
      PATH: `${shared}/bin:/usr/bin:/bin:/usr/sbin:/sbin`,
      HOME: root,
      BASE_DIR: oldSource,
      OLD_NUMBER: "2",
      BUILD_NUMBER: "3",
      TMPDIR: `${root}/tmp`,
      STUB_CALLS: calls,
      ...env,
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    code: done.exitCode,
    said: `${done.stdout.toString()}${done.stderr.toString()}`,
    ran: readFileSync(calls, "utf8"),
  };
};

beforeAll(() => {
  shared = mkdtempSync(join(tmpdir(), "mobile-upgrade-stubs-"));
  oldSource = join(shared, "old-source");
  writeStub(join(oldSource, "tooling/release/mobile-peer.ts"), "");
  loggedStub(join(shared, "bin/xcrun"), "xcrun", "exit 1");
  loggedStub(join(shared, "sdk-tools/emulator/emulator"), "emulator", "exit 1");
  loggedStub(join(shared, "sdk-tools/platform-tools/adb"), "adb", "exit 0");
  loggedStub(
    join(shared, "sdk-tools/build-tools/35.0.0/aapt2"),
    "aapt2",
    'cat "$3"',
  );
  loggedStub(
    join(shared, "sdk-tools/build-tools/35.0.0/apksigner"),
    "apksigner",
    'printf "Signer #1 certificate SHA-256 digest: %s\\n" "$(cat "$3.cert")"',
  );
  writeStub(join(shared, "mobile-ios-ok"), "exit 0");
  writeStub(join(shared, "mobile-ios-device"), "echo runtime device");
});

afterAll(() => rmSync(shared, { recursive: true, force: true }));

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "mobile-upgrade-test-"));
  calls = join(root, "calls.log");
  writeFileSync(calls, "");
  mkdirSync(join(root, "tmp"));
  mkdirSync(join(root, "bin"));
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("the request names a platform, two absolute builds and two increasing versions", () => {
  test("anything but five arguments for android or ios is refused with the usage", () => {
    for (const args of [
      [],
      ["android", "/a.apk", "/b.apk", "0.1.77"],
      ["web", "/a", "/b", "0.1.77", "0.1.78"],
    ]) {
      const { code, said } = run(args);
      expect([
        code,
        said.includes(
          "usage: bash tooling/release/mobile-upgrade.sh android|ios",
        ),
      ]).toEqual([2, true]);
    }
  });

  test("a relative build path is refused", () => {
    const { code, said } = run([
      "android",
      "old.apk",
      "/new.apk",
      "0.1.77",
      "0.1.78",
    ]);
    expect([code, said]).toEqual([
      2,
      "mobile-upgrade refused: old.apk is not an absolute path\n",
    ]);
  });

  test("without the absolute source folder of the old release, whose peer the old app pairs with, it is refused", () => {
    for (const BASE_DIR of ["", "old-source", join(shared, "sdk-tools")]) {
      const { code, said } = run(
        ["android", "/a.apk", "/b.apk", "0.1.77", "0.1.78"],
        { BASE_DIR },
      );
      expect([code, said]).toEqual([
        2,
        "mobile-upgrade refused: BASE_DIR must name the absolute source folder of 0.1.77, whose Home the old app pairs with\n",
      ]);
    }
  });

  test("the same build twice is refused", () => {
    const { code, said } = run([
      "android",
      "/same.apk",
      "/same.apk",
      "0.1.77",
      "0.1.78",
    ]);
    expect([code, said]).toEqual([
      2,
      "mobile-upgrade refused: the old and new builds are the same file\n",
    ]);
  });

  test("a version that is not three numbers, or that does not increase, is refused", () => {
    expect(run(["android", "/a.apk", "/b.apk", "v0.1.77", "0.1.78"]).said).toBe(
      "mobile-upgrade refused: v0.1.77 is not a version like 0.1.77\n",
    );
    expect(run(["android", "/a.apk", "/b.apk", "0.1.77", "0.1.077"]).said).toBe(
      "mobile-upgrade refused: 0.1.077 is not a version like 0.1.77\n",
    );
    for (const [old, next] of [
      ["0.1.77", "0.1.77"],
      ["0.1.78", "0.1.77"],
      ["0.2.0", "0.1.99"],
      ["1.0.0", "0.9.9"],
    ]) {
      const { code, said } = run(["android", "/a.apk", "/b.apk", old!, next!]);
      expect([code, said]).toEqual([
        2,
        `mobile-upgrade refused: ${next} is not newer than ${old}\n`,
      ]);
    }
  });
});

describe("android checks both builds and the machine before its own emulator starts", () => {
  type Apk = {
    readonly name: string;
    readonly code: string;
    readonly version: string;
    readonly abis: string;
    readonly cert: string;
  };
  const good: Apk = {
    name: "dev.tend.window",
    code: "2",
    version: "0.1.77",
    abis: "'arm64-v8a' 'x86_64'",
    cert: "a".repeat(64),
  };
  const next: Apk = { ...good, code: "3", version: "0.1.78" };
  const apk = (file: string, made: Apk) => {
    const path = join(root, file);
    writeFileSync(
      path,
      [
        `package: name='${made.name}' versionCode='${made.code}' versionName='${made.version}' platformBuildVersionName='15'`,
        `launchable-activity: name='${made.name}.MainActivity'  label='Tend' icon=''`,
        `native-code: ${made.abis}`,
      ].join("\n"),
    );
    writeFileSync(`${path}.cert`, made.cert);
    return path;
  };
  const sdkWith = (images: readonly string[], includeBuildTools = true) => {
    const dir = join(
      shared,
      `sdk-${images.join("-") || "none"}-${includeBuildTools ? "bt" : "nobt"}`,
    );
    if (!readdirSync(shared).includes(dir.slice(shared.length + 1))) {
      mkdirSync(dir, { recursive: true });
      symlinkSync(join(shared, "sdk-tools/emulator"), join(dir, "emulator"));
      symlinkSync(
        join(shared, "sdk-tools/platform-tools"),
        join(dir, "platform-tools"),
      );
      if (includeBuildTools)
        symlinkSync(
          join(shared, "sdk-tools/build-tools"),
          join(dir, "build-tools"),
        );
      for (const abi of images) {
        mkdirSync(join(dir, "system-images/android-35/google_apis", abi), {
          recursive: true,
        });
        writeFileSync(
          join(dir, "system-images/android-35/google_apis", abi, "system.img"),
          "",
        );
      }
    }
    return { ANDROID_HOME: dir };
  };
  const upgrade = (old: Apk, made: Apk, env: Record<string, string>) =>
    run(
      [
        "android",
        apk("old.apk", old),
        apk("new.apk", made),
        "0.1.77",
        "0.1.78",
      ],
      env,
    );
  const refusedWith = (old: Apk, made: Apk, words: string) => {
    const { code, said, ran } = upgrade(
      old,
      made,
      sdkWith(["arm64-v8a", "x86_64"]),
    );
    expect([code, said, ran.includes("emulator ")]).toEqual([
      2,
      `mobile-upgrade refused: ${words}\n`,
      false,
    ]);
  };

  test("without ANDROID_HOME", () => {
    const { code, said } = upgrade(good, next, {});
    expect([code, said]).toEqual([
      2,
      "mobile-upgrade refused: ANDROID_HOME must name the Android SDK\n",
    ]);
  });

  test("without build-tools 35.0.0", () => {
    const env = sdkWith(["x86_64"], false);
    const { code, said } = upgrade(good, next, env);
    expect([code, said]).toEqual([
      2,
      `mobile-upgrade refused: ${env.ANDROID_HOME}/build-tools/35.0.0/aapt2 is missing: install build-tools;35.0.0\n`,
    ]);
  });

  test("when the two builds are different apps", () =>
    refusedWith(
      good,
      { ...next, name: "dev.other.app" },
      "the new build is dev.other.app, not dev.tend.window",
    ));

  test("when a build's own version is not the one asked for", () =>
    refusedWith(
      good,
      { ...next, version: "0.1.79" },
      "the new build says it is 0.1.79, not 0.1.78",
    ));

  test("when the version code does not increase", () =>
    refusedWith(
      good,
      { ...next, code: "2" },
      "the new version code 2 is not above the old 2",
    ));

  test("a monotonic Android upgrade still has to use the exact old and new codes", () => {
    refusedWith(
      { ...good, code: "1" },
      next,
      "old Android build number 1 differs from 2",
    );
    refusedWith(
      good,
      { ...next, code: "4" },
      "new Android build number 4 differs from 3",
    );
  });

  test("when the builds are signed by different certificates", () =>
    refusedWith(
      good,
      { ...next, cert: "b".repeat(64) },
      "the two builds are not signed by the same certificate",
    ));

  test("when a build is not universal", () =>
    refusedWith(
      good,
      { ...next, abis: "'arm64-v8a'" },
      "the new build is not universal: it carries 'arm64-v8a', and needs both arm64-v8a and x86_64",
    ));

  test("without the Android 35 Google APIs image for this machine", () => {
    const abi = ["arm64", "aarch64"].includes(
      Bun.spawnSync(["uname", "-m"]).stdout.toString().trim(),
    )
      ? "arm64-v8a"
      : "x86_64";
    const { code, said, ran } = upgrade(
      good,
      next,
      sdkWith([abi === "x86_64" ? "arm64-v8a" : "x86_64"]),
    );
    expect([code, said, ran.includes("emulator ")]).toEqual([
      2,
      `mobile-upgrade refused: install system-images;android-35;google_apis;${abi}\n`,
      false,
    ]);
  });

  const kvm = (() => {
    try {
      accessSync("/dev/kvm", constants.R_OK | constants.W_OK);
      return true;
    } catch {
      return false;
    }
  })();
  test.skipIf(process.platform === "linux" && !kvm)(
    "an emulator that exits before booting fails the run and leaves nothing behind",
    () => {
      const { code, said, ran } = upgrade(
        good,
        next,
        sdkWith(["arm64-v8a", "x86_64"]),
      );
      expect([
        code,
        said.includes(
          "mobile-upgrade failed: the emulator exited before it booted",
        ),
        ran.includes("emulator -avd tend-upgrade-"),
      ]).toEqual([1, true, true]);
      expect(ran).toContain("adb kill-server");
      expect(readdirSync(join(root, "tmp"))).toEqual([]);
    },
  );
});

describe.if(process.platform !== "darwin")("ios off a Mac", () => {
  test("is refused", () => {
    const { code, said } = run([
      "ios",
      "/old/Tend.app",
      "/new/Tend.app",
      "0.1.77",
      "0.1.78",
    ]);
    expect([code, said]).toEqual([
      2,
      "mobile-upgrade refused: the iOS simulator needs macOS\n",
    ]);
  });
});

describe.if(process.platform === "darwin")(
  "ios is refused before any simulator is made",
  () => {
    type App = {
      readonly number: string;
      readonly id: string;
      readonly version: string;
      readonly platform: string;
      readonly families: readonly number[];
    };
    const good: App = {
      number: "2",
      id: "dev.tend.window",
      version: "0.1.77",
      platform: "iPhoneSimulator",
      families: [1, 2],
    };
    const next: App = { ...good, number: "3", version: "0.1.78" };
    const app = (folder: string, made: App) => {
      const path = join(root, folder, "Tend.app");
      mkdirSync(path, { recursive: true });
      writeFileSync(join(path, "Tend"), "");
      writeFileSync(
        join(path, "Info.plist"),
        `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>${made.id}</string>
<key>CFBundleVersion</key><string>${made.number}</string>
<key>CFBundleShortVersionString</key><string>${made.version}</string>
<key>CFBundleExecutable</key><string>Tend</string>
<key>CFBundleSupportedPlatforms</key><array><string>${made.platform}</string></array>
<key>UIDeviceFamily</key><array>${made.families.map((one) => `<integer>${one}</integer>`).join("")}</array>
</dict></plist>`,
      );
      return path;
    };
    const upgrade = (old: App, made: App) =>
      run(["ios", app("old", old), app("new", made), "0.1.77", "0.1.78"]);
    const refusedWith = (old: App, made: App, words: string) => {
      const { code, said, ran } = upgrade(old, made);
      expect([code, said, ran]).toEqual([
        2,
        `mobile-upgrade refused: ${words}\n`,
        "",
      ]);
    };

    test("when a build is not an app", () => {
      const { code, said, ran } = run([
        "ios",
        join(root, "missing.app"),
        app("new", next),
        "0.1.77",
        "0.1.78",
      ]);
      expect([code, said, ran]).toEqual([
        2,
        `mobile-upgrade refused: ${join(root, "missing.app")} is not an app with an Info.plist\n`,
        "",
      ]);
    });

    test("when the two builds are different apps", () =>
      refusedWith(
        good,
        { ...next, id: "dev.other.app" },
        "the new build is dev.other.app, not dev.tend.window",
      ));

    test("when a build's own version is not the one asked for", () =>
      refusedWith(
        { ...good, version: "0.1.76" },
        next,
        "the old build says it is 0.1.76, not 0.1.77",
      ));

    test("both iOS bundle versions must match the requested build numbers", () => {
      refusedWith(
        { ...good, number: "1" },
        next,
        "old iOS build number 1 differs from 2",
      );
      refusedWith(
        good,
        { ...next, number: "4" },
        "new iOS build number 4 differs from 3",
      );
    });

    test("when a build is not made for the simulator", () =>
      refusedWith(
        good,
        { ...next, platform: "iPhoneOS" },
        "the new build is not made for the iOS simulator",
      ));

    test("when a build does not run on both iPhone and iPad", () =>
      refusedWith(
        good,
        { ...next, families: [1] },
        "the new build does not run on both iPhone and iPad",
      ));

    test("a helper that does not build fails the run and leaves nothing behind", () => {
      const done = run([
        "ios",
        app("old", good),
        app("new", next),
        "0.1.77",
        "0.1.78",
      ]);
      expect([
        done.code,
        done.said.includes(
          "mobile-upgrade failed: the simulator helper did not build",
        ),
        done.ran.startsWith("xcrun swiftc "),
      ]).toEqual([1, true, true]);
      expect(done.ran).not.toContain("simctl");
      expect(readdirSync(join(root, "tmp"))).toEqual([]);
    });
  },
);

test("both platforms require a stable post-upgrade board and never print the peer, device or UI test transcript on failure", () => {
  const source = readFileSync(script, "utf8");
  expect(source).toContain('board_label="Blue Orchard"');
  expect(source).toContain("connected new\n    visible_board android_board");
  expect(source).toContain("connected new\n    visible_board ios_board");
  expect(source).not.toMatch(
    /fail .*\$\(.*(?:peer\.log|ui-test\.log|screen\.txt|ui_texts)/,
  );
  expect(source).not.toContain('$(cat "$peer/link")');
});

const probe = (body: string, dir = root) => {
  const check = Bun.spawnSync(
    [
      "bash",
      "-x",
      "-c",
      'source "$1" ios /old /new 0.1.77 0.1.78\n' + body,
      "fixture",
      script,
    ],
    {
      env: {
        PATH: "/usr/bin:/bin",
        HOME: dir,
        TMPDIR: dir,
        BASE_DIR: oldSource,
      },
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  return {
    code: check.exitCode,
    log: check.stdout.toString() + check.stderr.toString(),
  };
};

test("the old phone can start at discovery or at the original manual form", () => {
  const check = probe(`
    scratch=$TMPDIR
    package=dev.tend.window
    on_device() { if [[ "$1" == exec-out ]]; then echo "$xml"; fi; }
    read_screen() { printf '%s\n' "$words" > "$scratch/screen.txt"; }
    xml='<node package="dev.tend.window" text="Scan"/><node package="dev.tend.window" content-desc="Type a code"/>'
    words='Scan the code
Type a code'
    ui_says_ready
    page_reads
    xml='<node package="elsewhere" text="Scan"/><node package="dev.tend.window" text="Type a code"/>'
    words='Type a code'
    if ui_says_ready || page_reads; then exit 1; fi
    xml='<node package="dev.tend.window" text="Pair this phone with Tend"/><node package="dev.tend.window" class="android.widget.EditText"/>'
    words='Pair this iPad with Tend'
    ui_says_ready
    page_reads
  `);
  expect(check.code).toBe(0);
});

const probeAsync = async (body: string, dir: string) => {
  const child = Bun.spawn(
    [
      "bash",
      "-x",
      "-c",
      'source "$1" ios /old /new 0.1.77 0.1.78\n' + body,
      "fixture",
      script,
    ],
    {
      env: {
        PATH: "/usr/bin:/bin",
        HOME: dir,
        TMPDIR: dir,
        BASE_DIR: oldSource,
      },
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { code, log: out + err };
};

test("the old app pairs with the old release's peer and the upgraded app reconnects to the current one", () => {
  const result = probe(`
    scratch="$TMPDIR"
    peer="$TMPDIR/peer"
    mkdir "$peer"
    bun() { echo "$1" >>"$TMPDIR/peers"; printf ready >"$2/$3.ready"; exec sleep 5; }
    start_peer old
    stop_peer
    start_peer new
    stop_peer
  `);
  expect(result.code).toBe(0);
  expect(readFileSync(join(root, "peers"), "utf8")).toBe(
    `${oldSource}/tooling/release/mobile-peer.ts\n${import.meta.dir}/mobile-peer.ts\n`,
  );
});

test("a stuck screen reader cannot outlive the deadline even when it ignores termination", () => {
  const result = probe(`
    bounded --kill 0.2 bash -c 'trap "" TERM; exec sleep 3'
  `);
  expect(result.code).toBe(137);
});

test("one frame, a missing frame and a stable board give different results", () => {
  const observe = (times: number) =>
    probe(`
    sleep() { :; }
    poll() { "$2"; }
    calls=0
    frame() { calls=$((calls + 1)); (( calls <= ${times} )); }
    visible_board frame
  `);
  expect(observe(0).log).toContain("never displayed");
  expect(observe(1).log).toContain("disappeared");
  expect(observe(2).code).toBe(0);
});

test("a UI test failure cannot echo the captured one-time pairing URL into CI", () => {
  const privateLink = "tend://pair?code=must-not-escape";
  const result = probe(`
    scratch="$TMPDIR"
    family=iPhone
    udid=fixture
    mkdir -p "$scratch/tests/Build/Products"
    touch "$scratch/tests/Build/Products/fixture.xctestrun"
    ln -s "${shared}/mobile-ios-ok" "$scratch/mobile-ios"
    start_peer() { :; }
    bounded() { echo "${privateLink}" >&2; return 1; }
    pair_ios
  `);
  expect(result.code).toBe(1);
  expect(result.log).toContain("UI test did not accept the pairing");
  expect(result.log).not.toContain(privateLink);
  expect(readFileSync(join(root, "ui-test.log"), "utf8")).toContain(
    privateLink,
  );
});

test("iOS waits for the original fixture garden, even if another text field remains", () => {
  const testCase = readFileSync(
    resolve(import.meta.dir, "pairing/Pairing.swift"),
    "utf8",
  );
  expect(testCase).toContain('"Amber Grove"');
  expect(testCase).toContain("originalGarden.waitForExistence(timeout: $0)");
  expect(testCase).toContain("waitForBoard(");
  expect(testCase).not.toContain("field.waitForNonExistence");
});

test("after tapping the verified code a failed pairing identifies where it stopped without disclosing the link", async () => {
  const cases = [
    ["pair-refused", "refused"],
    ["board-timeout", "before relay health"],
    ["health", "before registration"],
    ["paired", "before the board stream"],
  ] as const;
  const results = await Promise.all(
    cases.map(([signal, expected], index) => {
      const dir = join(root, `case-${index}`);
      mkdirSync(dir, { recursive: true });
      return probeAsync(
        `
      make_scratch
      family=iPhone
      udid=fixture
      mkdir -p "$scratch/tests/Build/Products" "$scratch/iPhone"
      touch "$scratch/tests/Build/Products/fixture.xctestrun"
      ln -s "${shared}/mobile-ios-ok" "$scratch/mobile-ios"
      start_peer() { printf ready >"$peer/old.${signal}"; }
      bounded() {
        echo "TEND_PAIR_STAGE offer-dismissed"
        echo "TEND_PAIR_STAGE ${signal} tend://pair?code=private"
        return 65
      }
      pair_ios
    `,
        dir,
      ).then((result) => ({ expected, result }));
    }),
  );
  for (const { expected, result } of results) {
    expect(result.code).toBe(1);
    expect(result.log).toContain(expected);
    expect(result.log).not.toContain("code=private");
  }
});

test("a failed original board check distinguishes a connected peer without exposing the UI transcript", () => {
  const secret = "tend://pair?code=isolated-test";
  const result = probe(`
    scratch="$TMPDIR"
    family=iPad
    udid=fixture
    mkdir -p "$scratch/tests/Build/Products" "$scratch/iPad"
    touch "$scratch/tests/Build/Products/fixture.xctestrun"
    printf paired >"$scratch/iPad/old.connected"
    ln -s "${shared}/mobile-ios-ok" "$scratch/mobile-ios"
    start_peer() { :; }
    bounded() { echo "${secret}" >&2; return 1; }
    pair_ios
  `);
  expect(result.code).toBe(1);
  expect(result.log).toContain("authenticated");
  expect(result.log).toContain("Amber Grove");
  expect(result.log).not.toContain(secret);
});

test("the UI runner warms up without a pairing offer and cannot silently run zero tests", () => {
  const result = probe(`
    scratch="$TMPDIR"
    family=iPhone
    udid=fixture
    mkdir -p "$scratch/tests/Build/Products"
    touch "$scratch/tests/Build/Products/fixture.xctestrun"
    start_peer() { echo peer-started; }
    bounded() { return 0; }
    warm_ios
  `);
  expect(result.code).toBe(1);
  expect(result.log).toContain("runner readiness was not confirmed");
  expect(result.log).not.toContain("peer-started");
});

test("a stalled XCTest process reports the watchdog and last known milestone, never its transcript", () => {
  const privateLink = "tend://pair?code=must-stay-private";
  const result = probe(`
    scratch="$TMPDIR"
    family=iPhone
    udid=fixture
    mkdir -p "$scratch/tests/Build/Products"
    touch "$scratch/tests/Build/Products/fixture.xctestrun"
    ln -s "${shared}/mobile-ios-ok" "$scratch/mobile-ios"
    start_peer() { mkdir "$peer"; printf ready >"$peer/old.health"; }
    bounded() {
      echo "TEND_PAIR_STAGE link-verified ${privateLink}" >&2
      echo "TEND_PAIR_STAGE ${privateLink}" >&2
      touch "$UI_WATCHDOG"
      return 143
    }
    pair_ios
  `);
  expect(result.code).toBe(1);
  expect(result.log).toContain("180-second watchdog");
  expect(result.log).toContain("link-verified");
  expect(result.log).toContain("relay-health");
  expect(result.log).not.toContain(privateLink);
});

test("a startup timeout is distinguishable from any attempt to deliver a link", () => {
  const result = probe(`
    scratch="$TMPDIR"
    family=iPad
    udid=fixture
    mkdir -p "$scratch/tests/Build/Products"
    touch "$scratch/tests/Build/Products/fixture.xctestrun"
    bounded() { touch "$UI_WATCHDOG"; return 143; }
    warm_ios
  `);
  expect(result.code).toBe(1);
  expect(result.log).toContain("180-second watchdog");
  expect(result.log).toContain("before-test-entry");
  expect(result.log).not.toContain("link-verified");
});

const runners = (attempts: readonly string[], call: string) => {
  const dir = mkdtempSync(join(root, "runner-"));
  const result = probe(
    `
  scratch="$TMPDIR"
  family=iPhone
  udid=fixture
  peer="$scratch/iPhone"
  mkdir -p "$scratch/tests/Build/Products" "$peer"
  touch "$scratch/tests/Build/Products/fixture.xctestrun"
  ln -s "${shared}/mobile-ios-ok" "$scratch/mobile-ios"
  start_peer() { :; }
  attempts=(${attempts.map((one) => `"${one}"`).join(" ")})
  bounded() {
    if [[ "$4" == terminate ]]; then echo "terminate $5 $6" >>"$scratch/events"; return 1; fi
    [[ "$2" == xcodebuild ]] || return 0
    local bundle=\${!#} at
    at=$(grep -c '^run$' "$scratch/events" 2>/dev/null)
    echo run >>"$scratch/events"
    [[ ! -e "$bundle" && ! -e "$UI_WATCHDOG" ]] || echo stale >>"$scratch/events"
    mkdir -p "$bundle"
    case "\${attempts[at]}" in
      watchdog) touch "$UI_WATCHDOG"; return 143 ;;
      exit70) return 70 ;;
      exit65) return 65 ;;
      entered70) echo "TEND_PAIR_STAGE runner-started"; return 70 ;;
      entrystall) echo "Test Case '-[PairingTests.EntryTests testSlowPairingAndTerminalOutcomes]' started."; touch "$UI_WATCHDOG"; return 143 ;;
      entry70) echo "Test Case '-[PairingTests.EntryTests testOnlyTheExactDisplayedCodeMatches]' started."; return 70 ;;
      ready) echo "TEND_PAIR_STAGE runner-started"; echo "TEND_PAIR_STAGE runner-ready"; echo "TEND_PAIR_STAGE case-passed" ;;
    esac
  }
  ${call}
`,
    dir,
  );
  const events = readFileSync(join(dir, "events"), "utf8")
    .split("\n")
    .filter(Boolean);
  return {
    ...result,
    events,
    runs: events.filter((one) => one === "run").length,
  };
};

test("a UI runner that never entered its test because the simulator was slow starts once more clean and passes", () => {
  for (const startup of ["watchdog", "exit70"]) {
    const result = runners([startup, "ready"], "warm_ios");
    expect([result.code, result.events]).toEqual([
      0,
      ["run", "terminate fixture dev.tend.gate.PairingTests.xctrunner", "run"],
    ]);
    expect(result.log).toContain(
      "iPhone preflight: retrying once with a clean UI runner",
    );
  }
});

test("a UI runner that fails to start twice fails the gate in words", () => {
  const result = runners(["watchdog", "exit70", "ready"], "warm_ios");
  expect(result.code).toBe(1);
  expect(result.log).toContain(
    "iPhone UI runner startup failed before pairing",
  );
  expect(result.runs).toBe(2);
});

test("a runner that entered its test, or failed in another way, is never started again", () => {
  for (const failure of ["entered70", "entrystall", "entry70", "exit65"]) {
    const result = runners([failure, "ready"], "warm_ios");
    expect([result.code, result.log.includes("retrying"), result.runs]).toEqual(
      [1, false, 1],
    );
  }
});

test("a pairing run starts once more only if its runner never reached the test, so the offer is unused", () => {
  for (const [failure, runs] of [
    ["watchdog", 2],
    ["exit70", 2],
    ["entered70", 1],
    ["entrystall", 1],
    ["exit65", 1],
  ] as const) {
    const result = runners([failure, failure, "ready"], "pair_ios");
    expect([failure, result.code, result.runs]).toEqual([failure, 1, runs]);
  }
  const used = runners(
    ["watchdog", "ready"],
    'echo seen >"$peer/old.health"; pair_ios',
  );
  expect([used.code, used.runs]).toEqual([1, 1]);
});

const boots = (outcomes: readonly number[]) =>
  probe(`
  TEND_IOS_FAMILY=iPhone
  prepare_ios() {
    make_scratch
    trap ios_cleanup EXIT
    ln -s "${shared}/mobile-ios-device" "$scratch/mobile-ios"
  }
  outcomes=(${outcomes.join(" ")})
  bounded() {
    case "$4" in
      create) echo "create" >>"$TMPDIR/made"; printf '%08d-2222-3333-4444-555555555555\\n' "$(wc -l <"$TMPDIR/made")" ;;
      bootstatus) echo "boot" >>"$TMPDIR/booted"; return "\${outcomes[$(( $(wc -l <"$TMPDIR/booted") - 1 ))]}" ;;
      shutdown|delete) echo "$4 \${5%%-*}" >>"$TMPDIR/cleanup" ;;
    esac
  }
  build_ui_runner() { :; }
  build_apps() { :; }
  ios_preflight() { :; }
  run_ios_device() { echo "test $1 on \${udid%%-*}"; }
  run_ios build_apps
`);

test("a simulator that does not boot is replaced once by a fresh one, and both are deleted", () => {
  const result = boots([1, 0]);
  expect([result.code, result.log.includes("test iPhone on 00000002")]).toEqual(
    [0, true],
  );
  expect(result.log).toMatch(/iPhone boot failed after \d+s/);
  expect(result.log).toContain(
    "iPhone did not boot; retrying once on a fresh simulator",
  );
  expect(
    readFileSync(join(root, "cleanup"), "utf8").trim().split("\n"),
  ).toEqual([
    "shutdown 00000001",
    "delete 00000001",
    "shutdown 00000002",
    "delete 00000002",
  ]);
});

test("a second simulator that does not boot fails the gate and leaves neither behind", () => {
  const result = boots([1, 1, 0]);
  expect(result.code).toBe(1);
  expect(result.log).toContain("mobile-upgrade failed: iPhone did not boot");
  expect(result.log).not.toContain("test iPhone");
  expect(readFileSync(join(root, "booted"), "utf8")).toBe("boot\nboot\n");
  expect(
    readFileSync(join(root, "cleanup"), "utf8").trim().split("\n"),
  ).toEqual([
    "shutdown 00000001",
    "delete 00000001",
    "shutdown 00000002",
    "delete 00000002",
  ]);
});

test("each unused service is stopped even if disabling it fails, and the log counts what really stopped", () => {
  const result = probe(`
    family=iPhone
    udid=fixture
    unused_services=(one two three four five six seven eight)
    sim() {
      echo "$4 $5" >>"$TMPDIR/asked"
      [[ "$4" == bootout ]] || return 1
      case "$5" in
        */com.apple.two) return 3 ;;
        */com.apple.seven) return 5 ;;
      esac
    }
    /bin/sleep 5 &
    beside=$!
    stop_unused_services
    kill -0 "$beside" && echo "did not wait for the other job"
    kill "$beside"
  `);
  expect(result.code).toBe(0);
  expect(result.log).toMatch(
    /iPhone unused services: 6 of 8 stopped, 1 not loaded, 1 failed in \ds: seven \(5\)/,
  );
  expect(result.log).toContain("did not wait for the other job");
  const asked = readFileSync(join(root, "asked"), "utf8").trim().split("\n");
  expect(asked).toHaveLength(16);
  expect(asked).toContain("bootout system/com.apple.eight");
});

const settled = (cpu: readonly (number | "gone")[]) =>
  probe(`
  family=iPhone
  udid=fixture
  rm -f "$TMPDIR/reads"
  readings=(${cpu.join(" ")})
  simulator_cpu() {
    echo read >>"$TMPDIR/reads"
    local at=$(( $(wc -l <"$TMPDIR/reads") - 1 ))
    if (( at >= \${#readings[@]} )); then at=$(( \${#readings[@]} - 1 )); fi
    [[ "\${readings[at]}" != gone ]] || return 1
    echo "\${readings[at]}"
  }
  stop_unused_services() { :; }
  busiest() { echo "healthd 90%"; }
  sleep() { SECONDS=$((SECONDS + $1)); }
  warm_ios() { echo "tests start"; exit 0; }
  run_ios_device iPhone
`);

test("UI tests start once a new simulator is quiet or holds a steady level well below its peak", () => {
  for (const [cpu, seconds] of [
    [[414, 20, 520, 49, 10, 10], 15],
    [[300, 290, 250, 110, 100, 95], 15],
    [[300, 40, 260, 90, 200, 80, 85, 90], 21],
  ] as const) {
    const result = settled(cpu);
    expect(result.code).toBe(0);
    const [, took] = /iPhone settled at \d+% CPU in (\d+)s/.exec(result.log)!;
    expect(Number(took)).toBeWithin(seconds, seconds + 3);
    expect(result.log).toContain("tests start");
  }
});

test("a simulator that stays at its peak is tested anyway, and the log names what is busy", () => {
  const result = settled([300]);
  expect(result.code).toBe(0);
  expect(result.log).toMatch(
    /iPhone is still using 300% CPU after 12\ds; testing anyway\. Busiest: healthd 90%[\s\S]*tests start/,
  );
});

test("a simulator whose processes are gone fails before any UI test", () => {
  const result = settled(["gone"]);
  expect(result.code).toBe(1);
  expect(result.log).toContain(
    "the iPhone simulator's processes were not found",
  );
  expect(result.log).not.toContain("tests start");
});

test("the runner stopped before a retry is the one the UI test project builds", () => {
  const project = readFileSync(
    resolve(import.meta.dir, "pairing/project.yml"),
    "utf8",
  );
  const prefix = project.match(/bundleIdPrefix: (\S+)/)![1];
  expect(project).toContain("  PairingTests:\n    type: bundle.ui-testing");
  expect(readFileSync(script, "utf8")).toContain(
    `runner_bundle=${prefix}.PairingTests.xctrunner`,
  );
});

test("the initialized app must receive the system link and show its exact code before the only tap", () => {
  const swift = readFileSync(
    resolve(import.meta.dir, "pairing/Pairing.swift"),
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
    "XCTAssertTrue(pair.waitForNonExistence(timeout: 30))",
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

test("a dialog disqualifies even a successful UI runner without printing its contents", () => {
  for (const alert of ["system-alert", "app-alert"]) {
    const result = probe(`
      scratch="$TMPDIR"
      family=iPhone
      udid=fixture
      peer="$scratch"
      bounded() {
        echo "TEND_PAIR_STAGE code-confirmed"
        echo "TEND_PAIR_STAGE ${alert} private-dialog-content"
        echo "TEND_PAIR_STAGE original-board"
        echo "TEND_PAIR_STAGE case-passed"
      }
      ui_test pairing fixture testAcceptOnePairing "$scratch/runner.log"
    `);
    expect(result.code).toBe(1);
    expect(result.log).toContain(alert);
    expect(result.log).not.toContain("private-dialog-content");
  }
});

test("both UI checks run serially without coverage, performance traces or failure diagnostics", () => {
  const result = probe(`
    scratch="$TMPDIR"
    family=iPhone
    udid=fixture
    bounded() {
      [[ "$1" == 180 ]] || return 2
      [[ "$*" == *"-parallel-testing-enabled NO"* ]] || return 3
      [[ "$*" == *"-enableCodeCoverage NO"* ]] || return 4
      [[ "$*" == *"-enablePerformanceTestsDiagnostics NO"* ]] || return 5
      [[ "$*" == *"-collect-test-diagnostics never"* ]] || return 6
      echo "TEND_PAIR_STAGE runner-ready"
    }
    ui_test preflight fixture testRunnerReady "$scratch/runner.log"
  `);
  expect(result.code).toBe(0);
  expect(result.log).toContain("runner-ready");
});

test("the completion event distinguishes a stalled teardown but cannot turn an expired run into a pass", () => {
  const result = probe(`
    scratch="$TMPDIR"
    family=iPad
    udid=fixture
    bounded() {
      echo "TEND_PAIR_STAGE runner-ready"
      echo "TEND_PAIR_STAGE case-passed"
      touch "$UI_WATCHDOG"
      return 0
    }
    ui_test preflight fixture testRunnerReady "$scratch/runner.log"
  `);
  expect(result.code).toBe(1);
  expect(result.log).toContain("after test completion");
  expect(result.log).toContain("watchdog");
});

test("an iOS family can be run on its own and an unset family runs both in order", () => {
  const selection = (input: string) =>
    probe(`
    ${input}
    ios_preflight() { :; }
    prepare_ios() { :; }
    begin_ios_boot() { :; }
    build_ui_runner() { :; }
    await_ios_boot() { :; }
    run_ios_device() { echo "selected $1"; }
    run_ios prebuilt
  `);
  const local = selection("unset TEND_IOS_FAMILY");
  expect(local.code).toBe(0);
  expect(local.log.match(/selected \w+/g)).toEqual([
    "selected iPhone",
    "selected iPad",
  ]);
  for (const family of ["iPhone", "iPad"]) {
    const result = selection("TEND_IOS_FAMILY=" + family);
    expect(result.code).toBe(0);
    expect(result.log.match(/selected \w+/g)).toEqual(["selected " + family]);
  }
});

test("invalid or empty iOS selectors stop before checking builds or starting a simulator", () => {
  for (const name of [
    "",
    "ipad",
    "both",
    "iPhone iPad",
    "iPhone\niPad",
    "Mac",
  ]) {
    const result = run(["ios", "/old", "/new", "0.1.77", "0.1.78"], {
      TEND_IOS_FAMILY: name,
    });
    expect([result.code, result.ran]).toEqual([2, ""]);
    expect(result.said).toContain("TEND_IOS_FAMILY");
  }
});

test("the owned simulator starts before app compilation, and only a completed boot may enter preflight", () => {
  const result = probe(`
    TEND_IOS_FAMILY=iPad
    prepare_ios() { echo prepare; }
    begin_ios_boot() { echo "boot $1"; }
    build_ui_runner() { echo runner; }
    build_apps() { echo builds; }
    ios_preflight() { echo verified; }
    await_ios_boot() { echo booted; }
    run_ios_device() { echo "test $1"; }
    run_ios build_apps
  `);
  expect(result.code).toBe(0);
  expect(
    result.log
      .trim()
      .split("\n")
      .filter((line) => !line.startsWith("+")),
  ).toEqual([
    "prepare",
    "boot iPad",
    "runner",
    "builds",
    "verified",
    "booted",
    "test iPad",
  ]);
});

test("a build failure reaps boot and deletes only the simulator made for that run", () => {
  const result = probe(`
    TEND_IOS_FAMILY=iPhone
    prepare_ios() {
      make_scratch
      trap ios_cleanup EXIT
      ln -s "${shared}/mobile-ios-device" "$scratch/mobile-ios"
    }
    bounded() {
      case "$4" in
        create) echo 11111111-2222-3333-4444-555555555555 ;;
        bootstatus) exit 0 ;;
        shutdown|delete) echo "$4 $5" >>"$TMPDIR/cleanup" ;;
      esac
    }
    build_ui_runner() { :; }
    build_apps() { exit 9; }
    run_ios_device() { echo unexpected-install; }
    run_ios build_apps
  `);
  expect(result.code).toBe(9);
  expect(result.log).not.toContain("unexpected-install");
  expect(
    readFileSync(join(root, "cleanup"), "utf8").trim().split("\n"),
  ).toEqual([
    "shutdown 11111111-2222-3333-4444-555555555555",
    "delete 11111111-2222-3333-4444-555555555555",
  ]);
});

test("the simulator must reach its relay before the authenticated stream and board can count", async () => {
  const cases = [
    "relay-ready",
    "link-foreground",
    "offer-resumed",
    "code-confirmed",
    "pid",
  ] as const;
  const results = await Promise.all(
    cases.map((missing, index) => {
      const dir = join(root, `missing-${index}`);
      mkdirSync(dir, { recursive: true });
      return probeAsync(
        `
      scratch="$TMPDIR"
      family=iPad
      udid=fixture
      pid=123
      mkdir -p "$scratch/tests/Build/Products" "$scratch/iPad"
      touch "$scratch/tests/Build/Products/fixture.xctestrun"
      printf paired >"$scratch/iPad/old.connected"
      ln -s "${shared}/mobile-ios-ok" "$scratch/mobile-ios"
      start_peer() { :; }
      is_running() { [[ "${missing}" != pid ]]; }
      bounded() {
        for milestone in link-verified relay-ready app-backgrounded link-returned link-foreground offer-resumed offer-visible code-confirmed confirmed offer-dismissed original-board; do
          if [[ "$milestone" != "${missing}" ]]; then echo "TEND_PAIR_STAGE $milestone"; fi
        done
      }
      pair_ios
    `,
        dir,
      ).then((result) => ({ missing, result }));
    }),
  );
  for (const { missing, result } of results) {
    expect(result.code).toBe(1);
    expect(result.log).toContain(
      missing === "pid" ? "old app restarted" : "did not confirm " + missing,
    );
  }
});

test("a failed pairing prints the runner's actions, the app's refusal and the fixture's reports, never the pairing link", () => {
  const scratch = mkdtempSync(join(tmpdir(), "mobile-upgrade-explain-"));
  writeFileSync(
    join(scratch, "ui-test.log"),
    [
      '    t =    12.40s Tap "Pair with the computer" Button',
      "    t =     3.10s Open tend://pair?relay=https://127.0.0.1:4433&secret=abc",
      "TEND_PAIR_STAGE confirmed at 1766000000",
      "TEND_PAIR_REASON Tend did not seal the line in time",
      "PairingTests environment TEND_TEST_LINK=tend://pair?secret=abc",
    ].join("\n"),
  );
  writeFileSync(
    join(scratch, "peer.log"),
    "2026-12-18T12:00:00.000Z phone: sealing a frame for the phone: closed\nlistening on https://127.0.0.1:4433\n",
  );
  const fn = readFileSync(script, "utf8").match(
    /^explain_failure\(\) \{[\s\S]*?^\}$/m,
  )![0];
  const done = Bun.spawnSync(
    ["bash", "-c", `${fn}\nscratch=${scratch}\nexplain_failure`],
    { stdout: "pipe", stderr: "pipe" },
  );
  const said = done.stderr.toString();
  rmSync(scratch, { recursive: true, force: true });
  expect(said).toContain('t =    12.40s Tap "Pair with the computer" Button');
  expect(said).toContain("TEND_PAIR_REASON Tend did not seal the line in time");
  expect(said).toContain("phone: sealing a frame for the phone: closed");
  expect(said).not.toContain("://");
  expect(said).not.toContain("secret");
  expect(said).not.toContain("TEND_PAIR_STAGE");
});

test("an optional iOS UI cache stores the compiled helper and runner once and reuses both without rebuilding", () => {
  const cache = join(root, "ui-cache");
  const first = probe(`
    TEND_IOS_UI_CACHE="${cache}"
    bounded() {
      if [[ "$2" == xcrun && "$3" == swiftc ]]; then
        echo swiftc >>"$TMPDIR/events"
        cp "${shared}/mobile-ios-ok" "$6"
        return 0
      fi
      echo "sim $*" >>"$TMPDIR/events"
    }
    xcodegen() { echo xcodegen >>"$TMPDIR/events"; }
    xcodebuild() {
      echo xcodebuild >>"$TMPDIR/events"
      runner="$scratch/tests/Build/Products/Debug-iphonesimulator/PairingTests-Runner.app"
      mkdir -p "$runner/PlugIns/PairingTests.xctest"
      cp "${shared}/mobile-ios-ok" "$runner/PairingTests-Runner"
      cp "${shared}/mobile-ios-ok" "$runner/PlugIns/PairingTests.xctest/PairingTests"
      touch "$scratch/tests/Build/Products/PairingGate.xctestrun"
    }
    prepare_ios
    build_ui_runner
  `);
  expect(first.code).toBe(0);
  expect(readFileSync(join(root, "events"), "utf8")).toContain("swiftc");
  expect(readFileSync(join(root, "events"), "utf8")).toContain("xcodebuild");

  const secondDir = mkdtempSync(join(root, "second-"));
  const second = probe(
    `
    TEND_IOS_UI_CACHE="${cache}"
    bounded() {
      if [[ "$2" == xcrun && "$3" == swiftc ]]; then
        echo unexpected-swiftc >>"$TMPDIR/events"
        return 1
      fi
      echo "sim $*" >>"$TMPDIR/events"
    }
    GITHUB_ACTIONS=true RUNNER_ENVIRONMENT=github-hosted
    brew() { echo unexpected-brew >>"$TMPDIR/events"; return 1; }
    xcodebuild() { echo unexpected-xcodebuild >>"$TMPDIR/events"; return 1; }
    prepare_ios
    build_ui_runner
  `,
    secondDir,
  );
  expect(second.code).toBe(0);
  expect(second.log).toContain("reused cached simulator helper");
  expect(second.log).toContain("reused cached iOS UI runner");
  const secondEvents = readFileSync(join(secondDir, "events"), "utf8");
  expect(secondEvents).not.toContain("unexpected-");
});

test("an iOS cache containing the test plan without its runner rebuilds before pairing", () => {
  const cache = join(root, "ui-cache");
  mkdirSync(join(cache, "Products"), { recursive: true });
  writeFileSync(join(cache, "Products/PairingGate.xctestrun"), "");
  writeStub(join(cache, "mobile-ios"), "exit 0");
  const result = probe(`
    TEND_IOS_UI_CACHE="${cache}"
    GITHUB_ACTIONS=true RUNNER_ENVIRONMENT=github-hosted
    PATH="$TMPDIR/bin:$PATH"
    brew() {
      echo "brew $*" >>"$TMPDIR/events"
      cp "${shared}/mobile-ios-ok" "$TMPDIR/bin/xcodegen"
    }
    sim() { echo "$*" >>"$TMPDIR/events"; }
    xcodebuild() {
      echo rebuilt >>"$TMPDIR/events"
      mkdir -p "$scratch/tests/Build/Products"
      touch "$scratch/tests/Build/Products/PairingGate.xctestrun"
    }
    prepare_ios
    build_ui_runner
  `);
  expect(result.code).toBe(0);
  expect(result.log).not.toContain("reused cached iOS UI runner");
  expect(readFileSync(join(root, "events"), "utf8")).toBe(
    "brew install --formula xcodegen\nlist runtimes --json\nrebuilt\n",
  );
});

test("a hosted XcodeGen failure stops a partial cache miss before any simulator boots", () => {
  const cache = join(root, "ui-cache");
  mkdirSync(join(cache, "Products"), { recursive: true });
  writeFileSync(join(cache, "Products/PairingGate.xctestrun"), "");
  writeStub(join(cache, "mobile-ios"), "exit 0");
  const result = probe(`
    GITHUB_ACTIONS=true RUNNER_ENVIRONMENT=github-hosted
    TEND_IOS_UI_CACHE="${cache}"
    ios_preflight() { :; }
    sim() { echo "$*" >>"$TMPDIR/events"; }
    begin_ios_boot() { echo boot >>"$TMPDIR/events"; }
    brew() { echo "brew $*" >>"$TMPDIR/events"; return 27; }
    run_ios prebuilt
  `);
  expect(result.code).toBe(27);
  expect(readFileSync(join(root, "events"), "utf8")).toBe(
    "brew install --formula xcodegen\n",
  );
});

test("ios-upgrade.sh ui-runner packages a verified UI runner archive and reuses a warm cache", () => {
  const iosScript = resolve(import.meta.dir, "ios-upgrade.sh");
  const cache = join(root, "ui-bundle-cache");
  const out = join(root, "runner-temp");
  const stubs = join(root, "ui-stubs");
  mkdirSync(out, { recursive: true });
  mkdirSync(stubs, { recursive: true });
  const events = join(root, "ui-events");
  writeFileSync(events, "");
  writeStub(
    join(stubs, "xcrun"),
    `echo "xcrun $*" >> "${events}"
cp "${shared}/mobile-ios-ok" "$4"`,
  );
  writeStub(join(stubs, "xcodegen"), `echo xcodegen >> "${events}"`);
  writeStub(
    join(stubs, "xcodebuild"),
    `echo xcodebuild >> "${events}"
derived=""
while (( $# )); do
  if [[ "$1" == "-derivedDataPath" ]]; then derived="$2"; shift 2; else shift; fi
done
runner="$derived/Build/Products/Debug-iphonesimulator/PairingTests-Runner.app"
mkdir -p "$runner/PlugIns/PairingTests.xctest"
cp "${shared}/mobile-ios-ok" "$runner/PairingTests-Runner"
cp "${shared}/mobile-ios-ok" "$runner/PlugIns/PairingTests.xctest/PairingTests"
touch "$derived/Build/Products/PairingGate.xctestrun"`,
  );
  const env = {
    PATH: `${stubs}:/usr/bin:/bin:/usr/sbin:/sbin`,
    RUNNER_TEMP: out,
    TEND_IOS_UI_CACHE: cache,
  };
  const first = Bun.spawnSync(["bash", iosScript, "ui-runner"], {
    env,
    stdout: "pipe",
    stderr: "pipe",
  });
  expect(first.exitCode).toBe(0);
  const verify = Bun.spawnSync(
    ["shasum", "-a", "256", "-c", "ios-ui-runner.tar.gz.sha256"],
    { cwd: out, stdout: "pipe", stderr: "pipe" },
  );
  expect(verify.exitCode).toBe(0);
  expect(readFileSync(events, "utf8")).toContain("xcodebuild");

  writeFileSync(events, "");
  const second = Bun.spawnSync(["bash", iosScript, "ui-runner"], {
    env,
    stdout: "pipe",
    stderr: "pipe",
  });
  expect(second.exitCode).toBe(0);
  expect(second.stdout.toString()).toContain("reused cached simulator helper");
  expect(second.stdout.toString()).toContain("reused cached iOS UI runner");
  expect(readFileSync(events, "utf8")).toBe("");
});
