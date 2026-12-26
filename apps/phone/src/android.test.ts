import { describe, expect, test } from "bun:test";

import { join, normalize } from "node:path";

import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
} from "../../../packages/world/src/fake";
import type {
  Command,
  Output,
  Processes,
} from "../../../packages/world/src/index";
import { VERSION_PIN } from "../../../packages/world/src/install";
import { realWorld } from "../../../packages/world/src/real";
import type { PhoneWorld } from "./build";
import {
  ANDROID_GENERATED,
  ANDROID_GRADLE,
  ANDROID_MANIFEST,
  ANDROID_SURFACE,
  FIREBASE_ENV,
  androidDeviceOf,
  apkOf,
  buildAndroidRelease,
  buildForAndroid,
  manifestRefusals,
  openAndroidOn,
  patchAndroidBuildTask,
  patchAndroidGradle,
  patchAndroidMainActivity,
  patchAndroidManifest,
  startAndroidOn,
  type AndroidPush,
} from "./android";

const REPO = "/checkout";
const NODE = "/usr/local/bin/node";
const ADB = "/opt/homebrew/bin/adb";
const SHELL = `${REPO}/native/shell`;
const CLI = `${REPO}/node_modules/@tauri-apps/cli/tauri.js`;
const APK = apkOf(REPO);
const SDK = "/opt/homebrew/share/android-commandlinetools";
const NDK = `${SDK}/ndk/27.2.12479018`;
const JAVA = "/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home";
const LINK =
  "tend://pair?relay=http%3A%2F%2F127.0.0.1%3A8787&route=abc&code=ABCDEFGH&seal=xyz";

const GENERATED_MANIFEST = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.INTERNET" />
    <application android:usesCleartextTraffic="\${usesCleartextTraffic}">
        <activity
            android:name=".MainActivity"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>`;

const GENERATED_GRADLE = `android {
    compileSdk = 37
    defaultConfig {
        targetSdk = 37
    }
}`;

const encoded = (text: string): Uint8Array => new TextEncoder().encode(text);
const decoded = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);
const said = (stdout: string, code: number, stderr: string): Output => ({
  exit: { kind: "code", code },
  stdout: encoded(stdout),
  stderr: encoded(stderr),
});

const RELEASE_OUTPUTS = `${REPO}/${ANDROID_GENERATED}/app/build/outputs/apk/universal/release`;
const RELEASE_APK = `${RELEASE_OUTPUTS}/app-universal-release-unsigned.apk`;
const RELEASE_BUNDLE = `${REPO}/${ANDROID_GENERATED}/app/build/outputs/bundle/universalRelease/app-universal-release.aab`;
const AAB = `${REPO}/.cache/tend/phone/android/unsigned.aab`;
const RELEASE_METADATA = `${RELEASE_OUTPUTS}/output-metadata.json`;
const UNSIGNED = `${REPO}/.cache/tend/phone/android/unsigned.apk`;
const RES = `${REPO}/${ANDROID_GENERATED}/app/src/main/res`;

const metadataOf = (
  element: Record<string, unknown>,
  top?: Record<string, unknown>,
): string =>
  JSON.stringify({
    version: 3,
    artifactType: { type: "APK", kind: "Directory" },
    applicationId: "dev.tend.window",
    variantName: "universalRelease",
    elements: [
      {
        type: "SINGLE",
        filters: [],
        attributes: [],
        versionCode: 42,
        versionName: VERSION_PIN,
        outputFile: "app-universal-release-unsigned.apk",
        ...element,
      },
    ],
    elementType: "File",
    ...top,
  });

type Bench = {
  readonly failInit?: boolean;
  readonly failBuild?: boolean;
  readonly manifest?: string;
  readonly gradle?: string;
  readonly writeApk?: boolean;
  readonly writeBundle?: boolean;
  readonly metadata?: string;
};

const benched = async (options?: Bench) => {
  const bench = fakeWorld(FAKE_START);
  bench.env.set("PATH", "/usr/bin:/bin");
  bench.env.set("HOME", "/Users/someone");
  bench.env.set("ANDROID_KEYSTORE", "/secrets/release.keystore");
  bench.env.set("ANDROID_KEYSTORE_PASSWORD", "hunter2");
  bench.env.set("ANDROID_KEY_PASSWORD", "hunter3");
  const write = (path: string, text: string) =>
    bench.files.writeAtomic(path, encoded(text));
  await write(
    `${SHELL}/tauri.conf.json`,
    JSON.stringify({ productName: "Tend", identifier: "dev.tend.window" }),
  );
  await write(`${REPO}/.cache/tend/page/index.html`, "<!doctype html>");
  await write(CLI, "tauri cli");
  await write(`${REPO}/${ANDROID_SURFACE}/tend.gradle`, "surface");
  await write(`${JAVA}/release`, "17");
  await write(`${NDK}/source.properties`, "27");
  await write(`${SDK}/platforms/android-36/android.jar`, "36");
  await write(`${SDK}/platforms/android-35/android.jar`, "35");
  const ran: Command[] = [];
  const processes: Processes = {
    ...bench.processes,
    run: async (cmd) => {
      ran.push(cmd);
      if (cmd.program === ADB) {
        if (cmd.args[0] === "devices")
          return said(
            "List of devices attached\nemulator-5554\tdevice\n",
            0,
            "",
          );
        if (cmd.args[2] === "emu") return said("tend-phone\nOK\n", 0, "");
        return said("Success\n", 0, "");
      }
      if (cmd.args[2] === "init") {
        if (options?.failInit) return said("", 1, "ndk missing");
        await write(
          `${REPO}/${ANDROID_MANIFEST}`,
          options?.manifest ?? GENERATED_MANIFEST,
        );
        await write(
          `${REPO}/${ANDROID_GRADLE}`,
          options?.gradle ?? GENERATED_GRADLE,
        );
        await write(
          `${REPO}/${ANDROID_GENERATED}/buildSrc/src/main/java/dev/tend/window/kotlin/BuildTask.kt`,
          'val args = listOf("tauri", "android", "android-studio-script");',
        );
        await write(
          `${REPO}/${ANDROID_GENERATED}/app/src/main/java/dev/tend/window/MainActivity.kt`,
          `package dev.tend.window\n\nimport android.os.Bundle\nimport androidx.activity.enableEdgeToEdge\n\nclass MainActivity : TauriActivity() {\n  override fun onCreate(savedInstanceState: Bundle?) {\n    enableEdgeToEdge()\n    super.onCreate(savedInstanceState)\n  }\n}\n`,
        );
        return said("Project generated successfully!", 0, "");
      }
      if (cmd.args[1] === "icon") {
        const output = cmd.args[cmd.args.indexOf("--output") + 1]!;
        await write(`${output}/android/mipmap-hdpi/ic_launcher.png`, "Tendy");
        await write(
          `${output}/android/mipmap-hdpi/ic_launcher_foreground.png`,
          "Tendy with space for the launcher mask",
        );
        await write(
          `${output}/android/values/ic_launcher_background.xml`,
          "<resources />",
        );
        await write(`${output}/ios/AppIcon-512@2x.png`, "ios-leaf");
        return said("", 0, "");
      }
      if (options?.failBuild) return said("", 1, "gradle failed");
      const release = !cmd.args.includes("--debug");
      if (options?.writeApk ?? true)
        await write(
          release ? RELEASE_APK : APK,
          release ? "release-apk-bytes" : "apk-bytes",
        );
      if (release && (options?.writeBundle ?? true))
        await write(RELEASE_BUNDLE, "bundle-bytes");
      const asked = release
        ? (JSON.parse(cmd.args[cmd.args.indexOf("--config") + 1]!) as {
            readonly bundle: {
              readonly android: { readonly versionCode: number };
            };
          })
        : null;
      if (asked !== null)
        await write(
          RELEASE_METADATA,
          options?.metadata ??
            metadataOf({ versionCode: asked.bundle.android.versionCode }),
        );
      return said("Built APK", 0, "");
    },
  };
  const world: PhoneWorld = { files: bench.files, processes, env: bench.env };
  return { bench, world, ran };
};

const read = async (bench: FakeWorld, path: string): Promise<string> =>
  decoded(await bench.files.read(path));

const OFF: AndroidPush = { kind: "off" };

const FIREBASE: readonly (readonly [string, string])[] = [
  ["TEND_FIREBASE_APP_ID", "1:123456789012:android:0123456789abcdef"],
  ["TEND_FIREBASE_API_KEY", `AIza${"x".repeat(35)}`],
  ["TEND_FIREBASE_PROJECT_ID", "tend-phone"],
  ["TEND_FIREBASE_SENDER_ID", "123456789012"],
];

const firebaseNamesHandedOn = (
  ran: readonly Command[],
): readonly (readonly string[])[] =>
  ran.map((cmd) =>
    cmd.env
      .map(([name]) => name)
      .filter((name) => name.startsWith("TEND_FIREBASE_")),
  );

describe("building the Android phone app", () => {
  test("initializes the Android project, patches manifest and gradle to the installed SDK, builds the arm64 debug APK, and returns its path", async () => {
    const { bench, world, ran } = await benched();
    const built = await buildForAndroid(world, {
      repo: REPO,
      node: NODE,
      config: {},
    });
    expect(built).toEqual({ kind: "built", apk: APK });
    expect(
      await read(bench, `${RES}/mipmap-hdpi/ic_launcher_foreground.png`),
    ).toBe("Tendy with space for the launcher mask");
    expect(
      ran
        .filter((cmd) => cmd.args[2] === "build")
        .map((cmd) => [cmd.program, ...cmd.args]),
    ).toEqual([
      [
        NODE,
        CLI,
        "android",
        "build",
        "--debug",
        "--apk",
        "--target",
        "aarch64",
        "--ci",
        "--config",
        "{}",
      ],
    ]);
    const manifest = await read(bench, `${REPO}/${ANDROID_MANIFEST}`);
    const gradle = await read(bench, `${REPO}/${ANDROID_GRADLE}`);
    const task = await read(
      bench,
      `${REPO}/${ANDROID_GENERATED}/buildSrc/src/main/java/dev/tend/window/kotlin/BuildTask.kt`,
    );
    const activity = await read(
      bench,
      `${REPO}/${ANDROID_GENERATED}/app/src/main/java/dev/tend/window/MainActivity.kt`,
    );
    expect([
      manifestRefusals(manifest),
      gradle.endsWith('apply(from = "../../../android/tend.gradle")\n'),
      gradle.includes("compileSdk = 36"),
      gradle.includes("targetSdk = 36"),
      task.includes(JSON.stringify(CLI)),
      activity.includes("PhoneEdges.install(this)"),
      activity.includes("PhoneEdges.watch(webView)"),
      activity.includes("PhoneEdges.apply(webView)"),
      activity.includes("PhoneEdges.appearance(this)"),
      !activity.includes("view.setPadding(bars"),
      patchAndroidMainActivity(activity) === activity,
    ]).toEqual([
      [],
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
    ]);
    expect(
      patchAndroidBuildTask(
        'listOf("tauri", "android", "android-studio-script")',
        CLI,
      ),
    ).toBe(
      `listOf(${JSON.stringify(CLI)}, "android", "android-studio-script")`,
    );
    expect(ran[0]!.env).toContainEqual(["ANDROID_HOME", SDK]);
    expect(ran[0]!.env).toContainEqual(["NDK_HOME", NDK]);
    expect(ran[0]!.env).toContainEqual(["JAVA_HOME", JAVA]);
    expect(secretsHandedOn(ran)).toEqual([]);
    expect(ANDROID_GENERATED).toBe("native/shell/gen/android");
  });

  test("patching manifest and gradle is idempotent and refuses extra permissions or missing intent filter", () => {
    const once = patchAndroidManifest(GENERATED_MANIFEST, OFF);
    expect(patchAndroidManifest(once, OFF)).toBe(once);
    expect(manifestRefusals(once)).toEqual([]);
    expect(manifestRefusals(GENERATED_MANIFEST)).toEqual([
      "it does not register the tend link, so a pairing link would not open it",
      'it does not set android:windowSoftInputMode="adjustResize", so the keyboard could bury the composer',
      'it does not set android:allowBackup="false", so a backup could carry the pairing and shared text off the phone',
      "it does not declare the Tendy widget, bubble and share target",
      "it does not say which apps it looks for, so the phone would find no speech recognition and no app to open",
      "it does not ask for android.permission.CAMERA, so the phone could not scan a pairing code",
      "it does not ask for android.permission.RECORD_AUDIO, so the person could not talk to the phone",
      "it does not mark the microphone as optional, so a tablet without one could not install it",
      "it does not mark the camera as optional, so a tablet without one could not install it",
    ]);
    const besides =
      "and the phone app asks for none besides android.permission.INTERNET, android.permission.POST_NOTIFICATIONS, android.permission.CAMERA, android.permission.RECORD_AUDIO, com.android.alarm.permission.SET_ALARM, android.permission.RUN_USER_INITIATED_JOBS, android.permission.ACCESS_NETWORK_STATE, android.permission.FOREGROUND_SERVICE, android.permission.WAKE_LOCK: remove it";
    const asking = (permission: string) =>
      manifestRefusals(
        once.replace(
          'INTERNET" />',
          `INTERNET" /><uses-permission android:name="${permission}" />`,
        ),
      );
    expect(
      [
        "android.permission.READ_SMS",
        "android.permission.ACCESS_FINE_LOCATION",
        "android.permission.NEARBY_WIFI_DEVICES",
        "android.permission.CHANGE_WIFI_MULTICAST_STATE",
        "android.permission.ACCESS_LOCAL_NETWORK",
      ].map(asking),
    ).toEqual([
      [`it asks for a permission with android.permission.READ_SMS, ${besides}`],
      [
        `it asks for a permission with android.permission.ACCESS_FINE_LOCATION, ${besides}`,
      ],
      [
        `it asks for a permission with android.permission.NEARBY_WIFI_DEVICES, ${besides}`,
      ],
      [
        `it asks for a permission with android.permission.CHANGE_WIFI_MULTICAST_STATE, ${besides}`,
      ],
      [
        `it asks for a permission with android.permission.ACCESS_LOCAL_NETWORK, ${besides}`,
      ],
    ]);
    expect([
      once.includes(
        '<uses-permission android:name="android.permission.CAMERA" />',
      ),
      once.includes(
        '<uses-feature android:name="android.hardware.camera" android:required="false" />',
      ),
    ]).toEqual([true, true]);
    const gradle = patchAndroidGradle(GENERATED_GRADLE, 37);
    const sdks = (text: string) => [
      /compileSdk = (\d+)/.exec(text)![1],
      /targetSdk = (\d+)/.exec(text)![1],
    ];
    expect([
      sdks(gradle),
      sdks(patchAndroidGradle(GENERATED_GRADLE, 38)),
      sdks(patchAndroidGradle(GENERATED_GRADLE, null)),
      sdks(patchAndroidGradle(GENERATED_GRADLE, 35)),
    ]).toEqual([
      ["37", "36"],
      ["37", "36"],
      ["37", "36"],
      ["35", "35"],
    ]);
    expect(patchAndroidGradle(gradle, 37)).toBe(gradle);
  });
});

const secretsHandedOn = (ran: readonly Command[]): readonly string[] =>
  ran.flatMap((cmd) =>
    cmd.env.map(([name]) => name).filter((name) => name.includes("KEY")),
  );

describe("building the unsigned Android release APK for a beta", () => {
  const CONFIG = JSON.stringify({
    version: VERSION_PIN,
    bundle: { android: { versionCode: 42 } },
  });

  test("a stale AAB cannot stand in for a missing Play bundle", async () => {
    const { bench, world } = await benched({ writeBundle: false });
    for (const path of [RELEASE_BUNDLE, AAB])
      await bench.files.writeAtomic(path, new TextEncoder().encode("old"));
    const built = await buildAndroidRelease(world, {
      repo: REPO,
      node: NODE,
      versionCode: "42",
    });
    expect(built.kind).toBe("refused");
    expect((await bench.files.kind(AAB)).kind).toBe("missing");
  });

  test("builds every Android target in release with the caller's version code and the pinned version name, and leaves a universal APK and Play bundle under .cache", async () => {
    const { bench, world, ran } = await benched();
    const built = await buildAndroidRelease(world, {
      repo: REPO,
      node: NODE,
      versionCode: "42",
    });
    expect(built).toEqual({
      kind: "built",
      apk: UNSIGNED,
      bundle: AAB,
      versionCode: 42,
      versionName: VERSION_PIN,
    });
    expect(
      ran
        .filter((cmd) => cmd.args[2] === "build")
        .map((cmd) => [cmd.program, ...cmd.args]),
    ).toEqual([
      [
        NODE,
        CLI,
        "android",
        "build",
        "--apk",
        "--aab",
        "--ci",
        "--config",
        CONFIG,
      ],
    ]);
    expect([
      await read(bench, UNSIGNED),
      await read(bench, AAB),
      await read(bench, `${RES}/mipmap-hdpi/ic_launcher.png`),
      await read(bench, `${RES}/mipmap-hdpi/ic_launcher_foreground.png`),
      await read(bench, `${RES}/values/ic_launcher_background.xml`),
      (await bench.files.kind(`${RES}/AppIcon-512@2x.png`)).kind,
      manifestRefusals(await read(bench, `${REPO}/${ANDROID_MANIFEST}`)),
      secretsHandedOn(ran),
    ]).toEqual([
      "release-apk-bytes",
      "bundle-bytes",
      "Tendy",
      "Tendy with space for the launcher mask",
      "<resources />",
      "missing",
      [],
      [],
    ]);
  });

  test("refuses a version code that is not a whole number from 1 to 2100000000 before running anything, and removes an earlier unsigned APK", async () => {
    for (const versionCode of [
      "",
      "0",
      "-1",
      "01",
      "1.5",
      "1e3",
      " 7",
      "abc",
      "2100000001",
      "99999999999",
    ]) {
      const { bench, world } = await benched();
      await bench.files.writeAtomic(UNSIGNED, encoded("old"));
      const built = await buildAndroidRelease(world, {
        repo: REPO,
        node: NODE,
        versionCode,
      });
      expect([
        versionCode,
        built.kind,
        (await bench.files.kind(`${REPO}/${ANDROID_MANIFEST}`)).kind,
        (await bench.files.kind(UNSIGNED)).kind,
      ]).toEqual([versionCode, "refused", "missing", "missing"]);
    }
    const { world } = await benched();
    expect(
      (
        await buildAndroidRelease(world, {
          repo: REPO,
          node: NODE,
          versionCode: "2100000000",
        })
      ).kind,
    ).toBe("built");
  });

  test("an APK left by an earlier build is never handed on when this build fails or writes none", async () => {
    for (const options of [{ failBuild: true }, { writeApk: false }] as const) {
      const { bench, world } = await benched(options);
      await bench.files.writeAtomic(UNSIGNED, encoded("old"));
      await bench.files.writeAtomic(RELEASE_APK, encoded("old"));
      await bench.files.writeAtomic(RELEASE_METADATA, encoded(metadataOf({})));
      const built = await buildAndroidRelease(world, {
        repo: REPO,
        node: NODE,
        versionCode: "42",
      });
      expect([built.kind, (await bench.files.kind(UNSIGNED)).kind]).toEqual([
        "refused",
        "missing",
      ]);
    }
  });

  test("refuses a project whose Gradle would sign the release itself, before building", async () => {
    const gradle = GENERATED_GRADLE.replace(
      "defaultConfig {",
      'signingConfigs { create("release") { storeFile = file(System.getenv("ANDROID_KEYSTORE")) } }\n    defaultConfig {',
    );
    const { bench, world } = await benched({ gradle });
    const built = await buildAndroidRelease(world, {
      repo: REPO,
      node: NODE,
      versionCode: "42",
    });
    expect([
      built.kind,
      (await bench.files.kind(RELEASE_APK)).kind,
      (await bench.files.kind(UNSIGNED)).kind,
    ]).toEqual(["refused", "missing", "missing"]);
  });

  test("refuses an APK whose build record names another app, version, variant or a signed file", async () => {
    const cases: readonly (readonly [string, string])[] = [
      [
        metadataOf({}, { applicationId: "dev.other.app" }),
        "its application id is dev.other.app, not dev.tend.window",
      ],
      [
        metadataOf({}, { variantName: "universalDebug" }),
        "it is the universalDebug build, not universalRelease",
      ],
      [metadataOf({ versionCode: 7 }), "its version code is 7, not 42"],
      [
        metadataOf({ versionName: "9.9.9" }),
        `its version name is 9.9.9, not ${VERSION_PIN}`,
      ],
      [
        metadataOf({ outputFile: "app-universal-release.apk" }),
        "its APK is app-universal-release.apk, not the unsigned app-universal-release-unsigned.apk",
      ],
      [
        metadataOf({}, { elements: [] }),
        "it lists 0 APKs, not one universal APK",
      ],
      ["not json", "it is not JSON"],
    ];
    for (const [metadata, why] of cases) {
      const { bench, world } = await benched({ metadata });
      const built = await buildAndroidRelease(world, {
        repo: REPO,
        node: NODE,
        versionCode: "42",
      });
      expect([
        built.kind === "refused" && built.why.includes(`- ${why}`),
        (await bench.files.kind(UNSIGNED)).kind,
      ]).toEqual([true, "missing"]);
    }
  });
});

describe("starting and opening links on an Android emulator", () => {
  const PHONE = androidDeviceOf("phone")!;

  test("installs the built APK and launches MainActivity on the matching running emulator", async () => {
    const { bench, world, ran } = await benched();
    await bench.files.writeAtomic(APK, encoded("apk"));
    const started = await startAndroidOn(world, {
      repo: REPO,
      adb: ADB,
      device: PHONE,
    });
    expect(started).toEqual({
      kind: "started",
      name: "Tend Android Phone",
      serial: "emulator-5554",
    });
    expect(
      ran
        .filter((cmd) => cmd.args[2] === "install" || cmd.args[2] === "shell")
        .map((cmd) => cmd.args),
    ).toEqual([
      ["-s", "emulator-5554", "install", "-r", APK],
      [
        "-s",
        "emulator-5554",
        "shell",
        "am",
        "start",
        "-n",
        "dev.tend.window/.MainActivity",
      ],
    ]);
  });

  test("opens a tend:// link safely quoted through adb shell so query ampersands are preserved", async () => {
    const { world, ran } = await benched();
    const opened = await openAndroidOn(world, {
      adb: ADB,
      device: PHONE,
      link: LINK,
    });
    expect(opened).toEqual({
      kind: "opened",
      name: "Tend Android Phone",
      serial: "emulator-5554",
    });
    expect(ran.at(-1)?.args).toEqual([
      "-s",
      "emulator-5554",
      "shell",
      `am start -a android.intent.action.VIEW -d '${LINK}' dev.tend.window`,
    ]);
  });

  test("refuses a non-tend link before touching adb", async () => {
    const { world, ran } = await benched();
    const opened = await openAndroidOn(world, {
      adb: ADB,
      device: PHONE,
      link: "https://example.com",
    });
    expect(opened.kind).toBe("refused");
    expect(ran).toEqual([]);
  });
});

describe("the Android surface: widget, bubble, share target and push", () => {
  test("an ordinary build declares the widget, bubble and share target, asks only for notifications, the camera, the microphone and alarms, and hands no Firebase setting to the build", async () => {
    const { bench, world, ran } = await benched();
    expect(
      (await buildForAndroid(world, { repo: REPO, node: NODE, config: {} }))
        .kind,
    ).toBe("built");
    const manifest = await read(bench, `${REPO}/${ANDROID_MANIFEST}`);
    expect([
      [
        'android:name=".ShareActivity"',
        'android:name=".BubbleActivity"',
        'android:name=".TendyWidget"',
        "android.permission.POST_NOTIFICATIONS",
        "android.permission.CAMERA",
        'android:allowBackup="false"',
      ].map((piece) => manifest.includes(piece)),
      manifest.includes(".PushService"),
      firebaseNamesHandedOn(ran),
    ]).toEqual([
      [true, true, true, true, true, true],
      false,
      ran.map(() => []),
    ]);
  });

  test("a build given every Firebase setting declares the push service with auto-init off and hands exactly those settings to every Tauri run", async () => {
    const { bench, world, ran } = await benched();
    for (const [name, value] of FIREBASE) bench.env.set(name, value);
    expect(
      (await buildForAndroid(world, { repo: REPO, node: NODE, config: {} }))
        .kind,
    ).toBe("built");
    const manifest = await read(bench, `${REPO}/${ANDROID_MANIFEST}`);
    const names = FIREBASE.map(([name]) => name);
    expect([
      manifest.includes('android:name=".PushService"'),
      manifest.includes(
        '"firebase_messaging_auto_init_enabled" android:value="false"',
      ),
      manifestRefusals(manifest),
      firebaseNamesHandedOn(ran),
    ]).toEqual([true, true, [], ran.map(() => names)]);
  });

  test("the share target takes text, a photo with a caption, or several files of any type, stays alive while it copies, and asks for no storage permission", () => {
    const manifest = patchAndroidManifest(GENERATED_MANIFEST, OFF);
    const share =
      /<activity\s+android:name="\.ShareActivity"[\s\S]*?<\/activity>/.exec(
        manifest,
      )![0];
    expect([
      ["android.intent.action.SEND", "android.intent.action.SEND_MULTIPLE"].map(
        (action) => share.includes(`<action android:name="${action}" />`),
      ),
      share.includes('<data android:mimeType="*/*" />'),
      share.includes("Theme.NoDisplay"),
      share.includes(
        'android:theme="@android:style/Theme.Translucent.NoTitleBar"',
      ),
      share.includes('android:configChanges="'),
      [...manifest.matchAll(/<uses-permission\b[^>]*android:name="([^"]+)"/g)]
        .map((found) => found[1])
        .filter((name) => /STORAGE|MEDIA/.test(name!)),
      manifestRefusals(manifest),
    ]).toEqual([[true, true], true, false, true, true, [], []]);
  });

  test("turning push off again removes the push service and keeps one surface block", () => {
    const firebase: AndroidPush = { kind: "firebase", env: FIREBASE };
    const withPush = patchAndroidManifest(GENERATED_MANIFEST, firebase);
    const back = patchAndroidManifest(withPush, OFF);
    expect([
      patchAndroidManifest(withPush, firebase) === withPush,
      back.includes("PushService"),
      back === patchAndroidManifest(GENERATED_MANIFEST, OFF),
      back.split("tend:surface -->").length,
    ]).toEqual([true, false, true, 3]);
  });

  test("refuses some but not all Firebase settings, or a malformed one, before running anything and without echoing a value", async () => {
    const cases: readonly (readonly [
      readonly (readonly [string, string])[],
      string,
    ])[] = [
      [
        FIREBASE.slice(0, 2),
        "TEND_FIREBASE_PROJECT_ID, TEND_FIREBASE_SENDER_ID are not set",
      ],
      [
        [...FIREBASE.slice(0, 3), ["TEND_FIREBASE_SENDER_ID", "not-digits"]],
        "TEND_FIREBASE_SENDER_ID does not look like a Firebase Android setting",
      ],
    ];
    for (const [given, why] of cases) {
      const { bench, world, ran } = await benched();
      for (const [name, value] of given) bench.env.set(name, value);
      const built = await buildForAndroid(world, {
        repo: REPO,
        node: NODE,
        config: {},
      });
      expect([
        built.kind === "refused" && built.why.includes(why),
        built.kind === "refused" &&
          given.some(([, value]) => built.why.includes(value)),
        ran,
      ]).toEqual([true, false, []]);
    }
  });

  test("refuses a checkout without the Android surface sources", async () => {
    const { bench, world, ran } = await benched();
    await bench.files.remove(`${REPO}/${ANDROID_SURFACE}/tend.gradle`);
    expect([
      (await buildForAndroid(world, { repo: REPO, node: NODE, config: {} }))
        .kind,
      ran,
    ]).toEqual(["refused", []]);
  });

  test("the surface sources in this checkout fit the build: the Gradle hook reaches them, every declared class and resource exists, and the plugin answers surface", async () => {
    const files = realWorld().files;
    const root = join(import.meta.dir, "..", "..", "..");
    const surface = join(root, ANDROID_SURFACE);
    const text = async (path: string) => decoded(await files.read(path));
    const kotlinIn = async (folder: string) =>
      Promise.all((await files.list(folder)).map(text));
    const main = (
      await kotlinIn(join(surface, "src/main/java/dev/tend/window"))
    ).join("\n");
    const firebase = (
      await kotlinIn(join(surface, "src/firebase/java/dev/tend/window"))
    ).join("\n");
    const gradle = await text(join(surface, "tend.gradle"));
    const manifest = patchAndroidManifest(GENERATED_MANIFEST, {
      kind: "firebase",
      env: FIREBASE,
    });
    const declared = [...manifest.matchAll(/android:name="\.(\w+)"/g)]
      .map((found) => found[1]!)
      .filter((name) => name !== "MainActivity");
    const hooked = /apply\(from = "([^"]+)"\)/.exec(
      patchAndroidGradle(GENERATED_GRADLE, null),
    )![1]!;
    const resources = async (kind: string) =>
      (await files.list(join(surface, "src/main/res", kind))).map((path) =>
        path
          .split("/")
          .at(-1)!
          .replace(/\.xml$/, ""),
      );
    const strings = [
      ...(
        await text(join(surface, "src/main/res/values/tend_surface.xml"))
      ).matchAll(/<string name="(\w+)"/g),
      ...gradle.matchAll(/defaultConfig\.resValue\("string", "(\w+)"/g),
    ].map((found) => found[1]!);
    const layouts = await kotlinIn(join(surface, "src/main/res/layout"));
    const ids = [...layouts.join("\n").matchAll(/@\+id\/(\w+)/g)].map(
      (found) => found[1]!,
    );
    const boolsIn = async (folder: string, name: string) =>
      [
        ...(
          await text(join(surface, "src/main/res", folder, `${name}.xml`))
        ).matchAll(/<bool name="(\w+)">(\w+)</g),
      ].map((found) => [found[1]!, found[2]!] as const);
    const known: Record<string, readonly string[]> = {
      string: strings,
      drawable: await resources("drawable"),
      layout: await resources("layout"),
      xml: await resources("xml"),
      bool: [
        ...(await boolsIn("values", "tend_assistant")),
        ...(await boolsIn("values", "tend_send_service")),
      ].map(([name]) => name),
      id: ids,
    };
    const unknown = [
      ...`${main}\n${firebase}\n${manifest}`.matchAll(
        /(?:(?<![\w.])R\.|@)(string|drawable|layout|xml|bool|id)[./](\w+)/g,
      ),
    ]
      .filter(([, kind, name]) => !(known[kind!] ?? []).includes(name!))
      .map((found) => found[0]);
    expect([
      normalize(join(root, ANDROID_GENERATED, "app", hooked)) ===
        join(surface, "tend.gradle"),
      ["src/main/java", "src/main/res", "src/firebase/java"].every((dir) =>
        gradle.includes(`"${dir}"`),
      ),
      FIREBASE_ENV.map(([name]) => gradle.includes(`System.getenv("${name}")`)),
      declared.filter(
        (name) => !new RegExp(`class ${name}\\b`).test(`${main}\n${firebase}`),
      ),
      unknown,
      /@Command\s+fun surface\(invoke: Invoke\)/.test(main) &&
        main.includes("class SurfacePlugin(") &&
        main.includes("package dev.tend.window") &&
        main.includes('"piece" ->'),
      main.includes("com.google.firebase"),
      main.includes('Class.forName("dev.tend.window.FirebasePush")') &&
        firebase.includes("object FirebasePush : PushSource"),
    ]).toEqual([
      true,
      true,
      [true, true, true, true],
      [],
      [],
      true,
      false,
      true,
    ]);
    expect([
      await boolsIn("values", "tend_assistant"),
      await boolsIn("values-v33", "tend_assistant"),
    ]).toEqual([[["tend_assistant", "false"]], [["tend_assistant", "true"]]]);
    expect([
      await boolsIn("values", "tend_send_service"),
      await boolsIn("values-v34", "tend_send_service"),
    ]).toEqual([
      [["tend_send_service", "true"]],
      [["tend_send_service", "false"]],
    ]);
  });

  test("Stop on the notification reaches the page by the name the page listens for", async () => {
    const files = realWorld().files;
    const inRepo = async (path: string) =>
      decoded(await files.read(join(import.meta.dir, "..", "..", "..", path)));
    const heard = /STOP_SENDING = "([\w-]+)"/.exec(
      await inRepo("apps/app/src/phone/surface.ts"),
    )![1];
    const said = /new Event\('([\w-]+)'\)/.exec(
      await inRepo(
        `${ANDROID_SURFACE}/src/main/java/dev/tend/window/Sendings.kt`,
      ),
    )![1];
    expect(said).toBe(heard);
  });

  test("what keeps Tend awake while it sends is closed to other apps: a job only Android may bind, a service off where Android has the job, and a Stop only Tend's own notification presses", () => {
    const manifest = patchAndroidManifest(GENERATED_MANIFEST, OFF);
    const tagOf = (name: string) =>
      new RegExp(`<(?:service|receiver)\\s+android:name="\\.${name}"[^>]*>`)
        .exec(manifest)![0]
        .replace(/\s+/g, " ");
    expect(["SendJob", "SendService", "StopSending"].map(tagOf)).toEqual([
      '<service android:name=".SendJob" android:exported="false" android:permission="android.permission.BIND_JOB_SERVICE" />',
      '<service android:name=".SendService" android:enabled="@bool/tend_send_service" android:exported="false" android:foregroundServiceType="dataSync" />',
      '<receiver android:name=".StopSending" android:exported="false" />',
    ]);
  });

  test("the assistant is a service only Android may bind, named with a recognition service no other app is given, and off where Android cannot keep it from them", async () => {
    const files = realWorld().files;
    const xml = async (name: string) =>
      decoded(
        await files.read(
          join(
            import.meta.dir,
            "..",
            "..",
            "..",
            ANDROID_SURFACE,
            "src/main/res/xml",
            `${name}.xml`,
          ),
        ),
      );
    const manifest = patchAndroidManifest(GENERATED_MANIFEST, OFF);
    const service = (name: string) =>
      new RegExp(`<service\\s+android:name="\\.${name}"[^>]*>`).exec(
        manifest,
      )![0];
    const assistant = await xml("tend_assistant");
    const bound =
      'android:permission="android.permission.BIND_VOICE_INTERACTION"';
    expect([
      ["TendAssistant", "TendAssistantSessions"].map((name) =>
        service(name).includes(bound),
      ),
      ["TendAssistant", "TendAssistantSessions", "NoRecognition"].map((name) =>
        service(name).includes('android:enabled="@bool/tend_assistant"'),
      ),
      ["TendAssistantSessions", "NoRecognition"].map((name) =>
        assistant.includes(`"dev.tend.window.${name}"`),
      ),
      assistant.includes('supportsLaunchVoiceAssistFromKeyguard="false"'),
      (await xml("tend_recognition")).includes('selectableAsDefault="false"'),
    ]).toEqual([[true, true], [true, true, true], [true, true], true, true]);
  });

  test("the card that listens opens for nothing outside the app, and in a task that can still ask for the microphone", () => {
    const talk = /<activity\s+android:name="\.TalkActivity"[^>]*>/.exec(
      patchAndroidManifest(GENERATED_MANIFEST, OFF),
    )![0];
    expect([
      talk.includes('android:exported="false"'),
      talk.includes('android:launchMode="singleTask"'),
      talk.includes('android:taskAffinity=""'),
    ]).toEqual([true, true, true]);
  });
});
