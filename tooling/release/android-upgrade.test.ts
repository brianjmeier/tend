import { expect, test } from "bun:test";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const replay = (
  scenario: "hosted" | "local" | "existing" | "linked" | "scratch" | "broken",
) => {
  const root = mkdtempSync(join(realpathSync(tmpdir()), "tend-apk-space-"));
  const runner = join(root, "runner");
  const checkout = join(root, "checkout");
  const base = join(runner, "current");
  const tools = join(root, "bin");
  const sdk = join(root, "sdk");
  const release = join(checkout, "tooling/release");
  const log = join(root, "steps");
  const make = (file: string, body: string) => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, "#!/bin/bash\nset -eu\n" + body + "\n");
    chmodSync(file, 0o700);
  };
  try {
    mkdirSync(base, { recursive: true });
    mkdirSync(release, { recursive: true });
    writeFileSync(log, "");
    copyFileSync(
      join(import.meta.dir, "android-upgrade.sh"),
      join(release, "android-upgrade.sh"),
    );
    copyFileSync(
      join(import.meta.dir, "transient.sh"),
      join(release, "transient.sh"),
    );
    make(join(tools, "bun"), '[[ "$*" == "run build:page" ]]');
    make(join(tools, "keytool"), 'touch "$RUNNER_TEMP/apk-test/key.jks"');
    make(
      join(release, "build-apk.sh"),
      `
echo "build $1" >> "$LOG"
if [[ $1 == 1078 && $SCENARIO != local ]]; then
  [[ ! -d "$BASE_DIR/.cache/cargo" && ! -d "$BASE_DIR/native/shell/gen/android" ]]
fi
mkdir -p .cache/cargo native/shell/gen/android .cache/tend/phone/android
touch .cache/cargo/lib.a native/shell/gen/android/build-output
echo "$1" >.cache/tend/phone/android/unsigned.apk
if [[ $SCENARIO == broken ]]; then exit 17; fi`,
    );
    make(join(sdk, "build-tools/35.0.0/zipalign"), 'cp "$4" "$5"');
    make(join(sdk, "build-tools/35.0.0/apksigner"), 'cp "$8" "$7"');
    make(
      join(tools, "sdkmanager"),
      `
[[ "$*" == "emulator system-images;android-35;google_apis;x86_64" ]]
for dir in "$BASE_DIR" "$GITHUB_WORKSPACE"; do
  [[ ! -d "$dir/.cache/cargo" && ! -d "$dir/native/shell/gen/android" ]]
done
echo emulator >> "$LOG"`,
    );
    make(
      join(release, "mobile-upgrade.sh"),
      `
[[ $1 == android && $(cat "$2") == 1077 && $(cat "$3") == 1078 && "$4" == 0.1.77 && "$5" == 0.1.78 ]]
echo probe >> "$LOG"`,
    );
    let inUse = join(base, ".cache/cargo/keep");
    if (scenario === "scratch") {
      inUse = join(root, "stale/key.jks");
      make(inUse, "preserve");
      symlinkSync(join(root, "stale"), join(runner, "apk-test"));
    }
    if (scenario === "linked") {
      inUse = join(root, "personal/tend/phone/android/unsigned.apk");
      make(inUse, "preserve");
      symlinkSync(join(root, "personal"), join(base, ".cache"));
    }
    if (scenario === "existing") make(inUse, "exit 1");
    const result = Bun.spawnSync(
      ["bash", join(release, "android-upgrade.sh"), "rehearse"],
      {
        cwd: checkout,
        stdout: "pipe",
        stderr: "pipe",
        env: {
          HOME: root,
          PATH: tools + ":/usr/bin:/bin",
          LOG: log,
          SCENARIO: scenario,
          GITHUB_ACTIONS: scenario === "local" ? "" : "true",
          RUNNER_ENVIRONMENT: "github-hosted",
          RUNNER_TEMP: runner,
          GITHUB_WORKSPACE: checkout,
          ANDROID_HOME: sdk,
          BASE_DIR: base,
          OLD_NUMBER: "1077",
          BUILD_NUMBER: "1078",
          CURRENT: "0.1.77",
          VERSION: "0.1.78",
        },
      },
    );
    return {
      status: result.exitCode,
      log: readFileSync(log, "utf8").trim().split("\n"),
      kept:
        existsSync(inUse) &&
        readFileSync(inUse, "utf8").startsWith("#!/bin/bash"),
      oldBuild: existsSync(join(base, ".cache/cargo/lib.a")),
      oldApk: existsSync(join(base, ".cache/tend/phone/android/unsigned.apk")),
      key: existsSync(join(runner, "apk-test/key.jks")),
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

test("the hosted rehearsal keeps both APKs but holds only one build tree or emulator image at a time", () => {
  expect(replay("hosted")).toMatchObject({
    status: 0,
    oldApk: true,
    oldBuild: false,
    key: false,
    log: ["build 1077", "build 1078", "emulator", "probe"],
  });
});

test("local rehearsals leave build trees alone and never install an SDK", () => {
  expect(replay("local")).toMatchObject({
    status: 0,
    oldBuild: true,
    oldApk: true,
    log: ["build 1077", "build 1078", "probe"],
  });
});

test("an existing output or a failed APK build stops before an emulator starts", () => {
  expect(replay("existing")).toMatchObject({
    status: 1,
    kept: true,
    key: false,
    log: [""],
  });
  expect(replay("linked")).toMatchObject({
    status: 1,
    kept: true,
    key: false,
    log: [""],
  });
  expect(replay("scratch")).toMatchObject({ status: 1, kept: true, log: [""] });
  expect(replay("broken")).toMatchObject({
    status: 17,
    key: false,
    log: ["build 1077"],
  });
});

test("parallel build mode shares the cargo cache for old, writes verified unsigned APKs, and rehearse-apks signs both with one disposable key", () => {
  const root = mkdtempSync(join(realpathSync(tmpdir()), "tend-apk-split-"));
  const runner = join(root, "runner");
  const checkout = join(root, "checkout");
  const base = join(runner, "current");
  const tools = join(root, "bin");
  const sdk = join(root, "sdk");
  const release = join(checkout, "tooling/release");
  const log = join(root, "steps");
  const make = (file: string, body: string) => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, "#!/bin/bash\nset -eu\n" + body + "\n");
    chmodSync(file, 0o700);
  };
  try {
    mkdirSync(base, { recursive: true });
    mkdirSync(release, { recursive: true });
    writeFileSync(log, "");
    copyFileSync(
      join(import.meta.dir, "android-upgrade.sh"),
      join(release, "android-upgrade.sh"),
    );
    copyFileSync(
      join(import.meta.dir, "transient.sh"),
      join(release, "transient.sh"),
    );
    make(join(tools, "bun"), '[[ "$*" == "run build:page" ]]');
    make(join(tools, "keytool"), 'touch "$RUNNER_TEMP/apk-test/key.jks"');
    make(
      join(release, "build-apk.sh"),
      `
echo "build $1" >> "$LOG"
mkdir -p .cache/cargo .cache/tend/phone/android
echo "$1" >.cache/cargo/built-"$1"
echo "$1" >.cache/tend/phone/android/unsigned.apk`,
    );
    make(join(sdk, "build-tools/35.0.0/zipalign"), 'cp "$4" "$5"');
    make(join(sdk, "build-tools/35.0.0/apksigner"), 'cp "$8" "$7"');
    make(
      join(release, "mobile-upgrade.sh"),
      `
[[ $1 == android && $(cat "$2") == 1077 && $(cat "$3") == 1078 && "$4" == 0.1.77 && "$5" == 0.1.78 ]]
echo probe >> "$LOG"`,
    );
    const env = {
      HOME: root,
      PATH: tools + ":/usr/bin:/bin",
      LOG: log,
      RUNNER_TEMP: runner,
      GITHUB_WORKSPACE: checkout,
      ANDROID_HOME: sdk,
      BASE_DIR: base,
      OLD_NUMBER: "1077",
      BUILD_NUMBER: "1078",
      CURRENT: "0.1.77",
      VERSION: "0.1.78",
    };
    expect(
      Bun.spawnSync(
        ["bash", join(release, "android-upgrade.sh"), "build", "old"],
        { cwd: checkout, env },
      ).exitCode,
    ).toBe(0);
    expect(existsSync(join(checkout, ".cache/cargo/built-1077"))).toBe(true);
    expect(
      Bun.spawnSync(
        ["bash", join(release, "android-upgrade.sh"), "build", "new"],
        { cwd: checkout, env },
      ).exitCode,
    ).toBe(0);
    expect(existsSync(join(runner, "android-old.apk.sha256"))).toBe(true);
    expect(existsSync(join(runner, "android-new.apk.sha256"))).toBe(true);
    const { BASE_DIR: _, ...withoutOld } = env;
    expect(
      Bun.spawnSync(
        [
          "bash",
          join(release, "android-upgrade.sh"),
          "rehearse-apks",
          join(runner, "android-old.apk"),
          join(runner, "android-new.apk"),
        ],
        { cwd: checkout, env: withoutOld, stderr: "pipe" },
      ).exitCode,
    ).toBe(1);
    expect(
      Bun.spawnSync(
        [
          "bash",
          join(release, "android-upgrade.sh"),
          "rehearse-apks",
          join(runner, "android-old.apk"),
          join(runner, "android-new.apk"),
        ],
        { cwd: checkout, env },
      ).exitCode,
    ).toBe(0);
    expect(readFileSync(log, "utf8").trim().split("\n")).toEqual([
      "build 1077",
      "build 1078",
      "probe",
    ]);
    expect(existsSync(join(runner, "apk-test/key.jks"))).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
