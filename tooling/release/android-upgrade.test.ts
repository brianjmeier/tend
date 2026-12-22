import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import {
  type Installed,
  lostIn,
  pairButton,
  refusedApks,
  showsBoard,
  showsPairing,
} from "./android-upgrade";
import { type Asked, refusedRequest } from "./phone-upgrade";

const ASKED: Asked = {
  old: { version: "0.1.77", number: "1077" },
  next: { version: "0.1.78", number: "1078" },
};

const badgingOf = (
  version: string,
  number: string,
  {
    name = "dev.tend.window",
    abis = "'arm64-v8a' 'x86_64'",
    activity = "dev.tend.window.MainActivity",
  } = {},
) =>
  [
    `package: name='${name}' versionCode='${number}' versionName='${version}' platformBuildVersionName='15'`,
    `launchable-activity: name='${activity}'  label='Tend' icon=''`,
    `native-code: ${abis}`,
  ].join("\n");

const OLD = badgingOf("0.1.77", "1077");
const NEXT = badgingOf("0.1.78", "1078");
const signed = (badging: string, ...certificates: readonly string[]) => ({
  badging,
  certificates: certificates.length > 0 ? certificates : ["a".repeat(64)],
});

test("only a request to move to a newer version with a higher build number is taken", () => {
  const refusal = (old: string, next: string, was = "1", now = "2") =>
    refusedRequest({
      old: { version: old, number: was },
      next: { version: next, number: now },
    });
  expect(refusal("0.1.77", "0.1.78")).toBeNull();
  expect(refusal("0.9.9", "0.10.0")).toBeNull();
  expect(refusal("v0.1.77", "0.1.78")).toBe(
    "v0.1.77 is not a version like 0.1.77",
  );
  expect(refusal("0.1.77", "0.1.077")).toBe(
    "0.1.077 is not a version like 0.1.77",
  );
  for (const [old, next] of [
    ["0.1.77", "0.1.77"],
    ["0.2.0", "0.1.99"],
    ["1.0.0", "0.9.9"],
  ] as const)
    expect(refusal(old, next)).toBe(`${next} is not newer than ${old}`);
  expect(refusal("0.1.77", "0.1.78", "2", "2")).toBe(
    "build number 2 is not above 2",
  );
  expect(refusal("0.1.77", "0.1.78", "9", "10")).toBeNull();
  expect(refusal("0.1.77", "0.1.78", "0", "1")).toBe("0 is not a build number");
});

test("only the exact two asked builds of Tend, for every phone and signed alike, are compared", () => {
  const refusal = (old: string, next: string) =>
    refusedApks(signed(old), signed(next), ASKED);
  expect(refusal(OLD, NEXT)).toBeNull();
  expect(
    refusal(OLD, badgingOf("0.1.78", "1078", { name: "dev.other.app" })),
  ).toBe("the new build is dev.other.app, not dev.tend.window");
  expect(refusal("ERROR: not an APK", NEXT)).toBe(
    "the old build is not an app, not dev.tend.window",
  );
  expect(refusal(OLD, badgingOf("0.1.79", "1078"))).toBe(
    "the new build says it is 0.1.79, not 0.1.78",
  );
  expect(refusal(badgingOf("0.1.77", "1076"), NEXT)).toBe(
    "old Android build number 1076 differs from 1077",
  );
  expect(refusal(OLD, badgingOf("0.1.78", "1079"))).toBe(
    "new Android build number 1079 differs from 1078",
  );
  expect(
    refusal(OLD, badgingOf("0.1.78", "1078", { abis: "'arm64-v8a'" })),
  ).toBe(
    "the new build is not universal: it carries 'arm64-v8a', and needs both arm64-v8a and x86_64",
  );
  expect(
    refusal(
      OLD,
      badgingOf("0.1.78", "1078", { activity: "dev.tend.window.Other" }),
    ),
  ).toBe("the new build does not launch dev.tend.window.MainActivity");
  const alike = "the two builds are not signed by the same certificate";
  expect(refusedApks(signed(OLD), signed(NEXT, "b".repeat(64)), ASKED)).toBe(
    alike,
  );
  expect(
    refusedApks(
      { badging: OLD, certificates: [] },
      { badging: NEXT, certificates: [] },
      ASKED,
    ),
  ).toBe(alike);
});

const screen = (...nodes: readonly string[]) =>
  `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">${nodes.join("")}</hierarchy>`;
const ours = (attributes: string, bounds = "[100,200][300,400]") =>
  `<node index="0" package="dev.tend.window" ${attributes} bounds="${bounds}" />`;

test("the old phone can start at discovery or at the original manual form", () => {
  expect(
    showsPairing(
      screen(ours('text="Scan"'), ours('content-desc="Type a code"')),
    ),
  ).toBeTrue();
  expect(
    showsPairing(
      screen(
        ours('text="Pair this phone with Tend"'),
        ours('class="android.widget.EditText"'),
      ),
    ),
  ).toBeTrue();
  expect(
    showsPairing(screen(ours('text="Pair this phone with Tend"'))),
  ).toBeFalse();
  expect(
    showsPairing(
      screen(
        '<node package="elsewhere" text="Scan"/>',
        ours('text="Type a code"'),
      ),
    ),
  ).toBeFalse();
});

test("the board counts only when Tend itself shows it in a whole frame", () => {
  const board = ours('text="Blue Orchard, 3 Tendies"');
  expect(showsBoard(screen(board))).toBeTrue();
  expect(showsBoard(screen(board).slice(0, -8))).toBeFalse();
  expect(showsBoard("")).toBeFalse();
  expect(showsBoard(screen(ours('text="Amber Grove"')))).toBeFalse();
  expect(
    showsBoard(
      screen(
        '<node package="launcher" text="Blue Orchard" bounds="[0,0][9,9]"/>',
      ),
    ),
  ).toBeFalse();
  expect(
    showsBoard(screen(ours('text="Blue Orchard"', "[100,200][100,400]"))),
  ).toBeFalse();
  expect(
    showsBoard(screen(ours('text="Blue Orchard" visible-to-user="false"'))),
  ).toBeFalse();
});

test("the tap lands in the middle of the button that pairs", () => {
  const button = 'text="Pair with the computer"';
  expect(
    pairButton(screen(ours('text="Not now"', "[0,0][9,9]"), ours(button))),
  ).toEqual([200, 300]);
  expect(pairButton(screen(ours('text="Not now"')))).toBeNull();
  expect(pairButton(screen(ours(button, "[0,0][0,0]")))).toBeNull();
});

test("an update keeps the app's install time, user, data folder and every file in it", () => {
  const was: Installed = {
    version: "0.1.77",
    number: "1077",
    firstInstalled: "10:00",
    lastUpdated: "10:00",
    user: "10190",
    dataFolder: "4242",
    entries: ["files", "shared_prefs"],
    bytes: "a",
  };
  const now: Installed = {
    ...was,
    lastUpdated: "10:05",
    entries: ["databases", "files", "shared_prefs"],
  };
  expect(lostIn(was, now)).toBeNull();
  expect(lostIn(was, { ...now, firstInstalled: "10:05" })).toContain(
    "the app was reinstalled, not updated",
  );
  expect(lostIn(was, { ...now, lastUpdated: "10:00" })).toContain(
    "the last update time did not move",
  );
  for (const moved of [{ user: "10191" }, { dataFolder: "4243" }])
    expect(lostIn(was, { ...now, ...moved })).toBe(
      "the app's data folder or user changed across the update",
    );
  expect(lostIn(was, { ...now, entries: ["files"] })).toBe(
    "shared_prefs was lost from the app's data across the update",
  );
});

describe("the command", () => {
  let root = "";
  let checkout = "";
  let base = "";
  let temp = "";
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
      [process.execPath, join(import.meta.dir, "android-upgrade.ts"), ...words],
      {
        cwd: checkout,
        env: {
          HOME: root,
          PATH: `${join(root, "bin")}:/usr/bin:/bin`,
          LOG: log,
          RUNNER_TEMP: temp,
          ANDROID_HOME: join(root, "sdk"),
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
    return { code, said, steps: readFileSync(log, "utf8") };
  };

  beforeAll(() => {
    root = mkdtempSync(join(realpathSync(tmpdir()), "tend-android-test-"));
    checkout = join(root, "checkout");
    base = join(root, "current");
    temp = join(root, "temp");
    log = join(root, "steps");
    mkdirSync(temp);
    make(join(base, "tooling/release/mobile-peer.ts"), "");
    make(
      join(root, "bin/bun"),
      `if [[ "$*" == "run build:page" ]]; then exit 0; fi
if [[ "$1" == */transient.ts ]]; then shift; exec "$@"; fi
[[ "$1" == apps/phone/src/android-beta.ts ]]
echo "build $2" >> "$LOG"
[[ -z "\${BROKEN:-}" ]] || exit 17
mkdir -p .cache/cargo .cache/tend/phone/android
echo "$2" > .cache/cargo/built-"$2"
echo "$2" > .cache/tend/phone/android/unsigned.apk`,
    );
    mkdirSync(checkout);
    make(join(root, "bin/keytool"), 'echo key > "$3"');
    const tools = join(root, "sdk/build-tools/35.0.0");
    make(join(tools, "zipalign"), 'cp "$4" "$5"');
    make(
      join(tools, "apksigner"),
      `if [[ "$1" == sign ]]; then [[ "$(cat "$3")" == key ]]; cp "\${!#}" "$7"
else echo "Signer #1 certificate SHA-256 digest: aa"; fi`,
    );
    make(
      join(tools, "aapt2"),
      `if [[ "$(cat "$3")" == 1077 ]]; then cat <<'OLD'\n${OLD}\nOLD\nelse cat <<'NEXT'\n${NEXT}\nNEXT\nfi`,
    );
    make(
      join(root, "sdk/emulator/emulator"),
      'echo "emulator $1" >> "$LOG"; echo "no room for it"; exit 1',
    );
    make(join(root, "sdk/platform-tools/adb"), 'echo "adb $1" >> "$LOG"');
    mkdirSync(join(root, "no-image"));
    for (const part of ["build-tools", "emulator", "platform-tools"])
      symlinkSync(join(root, "sdk", part), join(root, "no-image", part));
    for (const abi of ["arm64-v8a", "x86_64"])
      make(
        join(
          root,
          "sdk/system-images/android-35/google_apis",
          abi,
          "system.img",
        ),
        "",
      );
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  const old = () => join(temp, "android-old.apk");
  const next = () => join(temp, "android-new.apk");

  const kvm = (() => {
    try {
      accessSync("/dev/kvm", constants.R_OK | constants.W_OK);
      return true;
    } catch {
      return false;
    }
  })();

  test("builds each side from its own source with one Cargo cache, and leaves a checksum GitHub can check", async () => {
    expect(await run(["build", "old"])).toMatchObject({
      code: 0,
      steps: "build 1077\n",
    });
    expect(existsSync(join(checkout, ".cache/cargo/built-1077"))).toBeTrue();
    expect(await run(["build", "new"])).toMatchObject({
      code: 0,
      steps: "build 1078\n",
    });
    expect([readFileSync(old(), "utf8"), readFileSync(next(), "utf8")]).toEqual(
      ["1077\n", "1078\n"],
    );
    expect(
      Bun.spawnSync(
        [
          ...["shasum", "-a", "256", "-c"],
          ...["android-old.apk.sha256", "android-new.apk.sha256"],
        ],
        { cwd: temp },
      ).exitCode,
    ).toBe(0);
  });

  test("a failed build says so and leaves no APK behind", async () => {
    const elsewhere = join(root, "elsewhere");
    mkdirSync(elsewhere);
    const { code } = await run(["build", "new"], {
      BROKEN: "yes",
      RUNNER_TEMP: elsewhere,
    });
    expect([code, readdirSync(elsewhere)]).toEqual([1, []]);
  });

  test("what cannot be a rehearsal is refused before anything is signed or started", async () => {
    writeFileSync(old(), "1077\n");
    writeFileSync(next(), "1078\n");
    const both = ["rehearse-apks", old(), next()];
    const none = join(root, "none");
    for (const [words, env, why] of [
      [[], {}, "usage: bun tooling/release/android-upgrade.ts"],
      [["build", "both"], {}, "usage: "],
      [["rehearse-apks", old()], {}, "usage: "],
      [["rehearse-apks", old(), none], {}, `${none} is not an APK file`],
      [both, { VERSION: "0.1.77" }, "0.1.77 is not newer than 0.1.77"],
      [both, { BASE_DIR: "" }, "BASE_DIR is required"],
      [both, { BASE_DIR: "current" }, "BASE_DIR must name the absolute source"],
      [both, { BASE_DIR: checkout }, "BASE_DIR must name the absolute source"],
      [both, { ANDROID_HOME: none }, "ANDROID_HOME must name the Android SDK"],
      [
        both,
        { ANDROID_HOME: checkout },
        `${checkout}/build-tools/35.0.0/aapt2 is missing: install build-tools;35.0.0`,
      ],
      [
        both,
        { ANDROID_HOME: join(root, "no-image") },
        `install system-images;android-35;google_apis;${process.arch === "x64" ? "x86_64" : "arm64-v8a"}`,
      ],
    ] as const) {
      const { code, said, steps } = await run(words, env);
      expect([code, steps]).toEqual([2, ""]);
      expect(said).toContain(`android-upgrade refused: ${why}`);
    }
  });

  test.skipIf(process.platform === "linux" && !kvm)(
    "an emulator that exits before booting fails in words, and the signing key and adb server go with it",
    async () => {
      writeFileSync(old(), "1077\n");
      writeFileSync(next(), "1078\n");
      const before = readdirSync(temp);
      const { code, said, steps } = await run(["rehearse-apks", old(), next()]);
      expect([code, said]).toEqual([
        1,
        "android-upgrade failed: the emulator exited: no room for it\n",
      ]);
      expect(steps).toContain("emulator -avd\n");
      expect(steps).toEndWith("adb kill-server\n");
      expect(readdirSync(temp)).toEqual(before);
    },
  );
});
