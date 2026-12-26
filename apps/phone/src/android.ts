import { BUILT_PAGE, confOf, SHELL, type Conf } from "../../pack/src/app";
import { VERSION_PIN } from "../../../packages/world/src/install";
import {
  handedOn,
  nameOf,
  outputWords,
  succeeded,
  type Command,
  type Files,
  type Output,
} from "../../../packages/world/src/index";
import { refused, type Refused } from "./answers";
import {
  HANDED_ON,
  PHONE_ICONS,
  SCHEME,
  TAURI_CLI,
  type PhoneWorld,
} from "./build";

type AndroidProject = {
  readonly repo: string;
  readonly node: string | null;
};

export type AndroidBuildAsked = AndroidProject & {
  readonly config: Readonly<Record<string, unknown>>;
};

export type AndroidBuilt =
  { readonly kind: "built"; readonly apk: string } | Refused;

export type AndroidDevice = {
  readonly key: "phone" | "tablet";
  readonly name: string;
  readonly avd: string;
};

export const ANDROID_DEVICES: readonly AndroidDevice[] = [
  { key: "phone", name: "Tend Android Phone", avd: "tend-phone" },
  { key: "tablet", name: "Tend Android Tablet", avd: "tend-tablet" },
];

export const androidDeviceOf = (key: string): AndroidDevice | null =>
  ANDROID_DEVICES.find((device) => device.key === key) ?? null;

export type AndroidStartAsked = {
  readonly repo: string;
  readonly adb: string | null;
  readonly device: AndroidDevice;
};

export type AndroidOpenAsked = {
  readonly adb: string | null;
  readonly device: AndroidDevice;
  readonly link: string;
};

export type AndroidStarted =
  | { readonly kind: "started"; readonly name: string; readonly serial: string }
  | Refused;

export type AndroidOpened =
  | { readonly kind: "opened"; readonly name: string; readonly serial: string }
  | Refused;

export const ANDROID_GENERATED = `${SHELL}/gen/android`;

export const ANDROID_MANIFEST = `${ANDROID_GENERATED}/app/src/main/AndroidManifest.xml`;

export const ANDROID_GRADLE = `${ANDROID_GENERATED}/app/build.gradle.kts`;

export const ANDROID_TARGET = "aarch64";

const ANDROID_APK_RELATIVE = `${ANDROID_GENERATED}/app/build/outputs/apk/universal/debug/app-universal-debug.apk`;

const ANDROID_HANDED_ON = [
  ...HANDED_ON,
  "JAVA_HOME",
  "ANDROID_HOME",
  "ANDROID_SDK_ROOT",
  "NDK_HOME",
  "GRADLE_USER_HOME",
  "TEND_RELEASE_REPOSITORY",
] as const;

const JAVA_CANDIDATES = [
  "/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home",
  "/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home",
  "/usr/local/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home",
] as const;

const SDK_CANDIDATES = [
  "/opt/homebrew/share/android-commandlinetools",
  "/usr/local/share/android-commandlinetools",
] as const;

export const ANDROID_SURFACE = `${SHELL}/android`;

const SURFACE_GRADLE = `apply(from = "../../../android/tend.gradle")`;

const TARGET_API = 36;

const NOTIFICATIONS = "android.permission.POST_NOTIFICATIONS";

const CAMERA = "android.permission.CAMERA";

const MICROPHONE = "android.permission.RECORD_AUDIO";

const ALARMS = "com.android.alarm.permission.SET_ALARM";

/** Keeps Tend awake while a message is on its way and the person is elsewhere. */
const SENDING = [
  "android.permission.RUN_USER_INITIATED_JOBS",
  "android.permission.ACCESS_NETWORK_STATE",
  "android.permission.FOREGROUND_SERVICE",
  "android.permission.WAKE_LOCK",
] as const;

const ASKED_PERMISSIONS = [
  NOTIFICATIONS,
  CAMERA,
  MICROPHONE,
  ALARMS,
  ...SENDING,
] as const;

const ALLOWED_PERMISSIONS = [
  "android.permission.INTERNET",
  ...ASKED_PERMISSIONS,
] as const;

const CAMERA_OPTIONAL =
  '<uses-feature android:name="android.hardware.camera" android:required="false" />';

const MICROPHONE_OPTIONAL =
  '<uses-feature android:name="android.hardware.microphone" android:required="false" />';

const NO_BACKUP = 'android:allowBackup="false"';

const SOFT_INPUT_MODE = 'android:windowSoftInputMode="adjustResize"';

export const FIREBASE_ENV = [
  ["TEND_FIREBASE_APP_ID", /^1:\d{1,20}:android:[0-9a-f]{1,64}$/],
  ["TEND_FIREBASE_API_KEY", /^AIza[0-9A-Za-z_-]{35}$/],
  ["TEND_FIREBASE_PROJECT_ID", /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/],
  ["TEND_FIREBASE_SENDER_ID", /^\d{1,20}$/],
] as const;

export type AndroidPush =
  | { readonly kind: "off" }
  | {
      readonly kind: "firebase";
      readonly env: readonly (readonly [string, string])[];
    };

export const androidPushOf = (
  env: PhoneWorld["env"],
): AndroidPush | Refused => {
  const given = handedOn(
    env,
    FIREBASE_ENV.map(([name]) => name),
  );
  if (given.every(([, value]) => value === "")) return { kind: "off" };
  const missing = FIREBASE_ENV.filter(
    ([name]) => !given.some(([one]) => one === name),
  ).map(([name]) => name);
  if (missing.length > 0)
    return refused(
      `Push on Android needs all of the Firebase settings, and ${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} not set: set every one or none.`,
    );
  const malformed = FIREBASE_ENV.filter(
    ([name, shape]) =>
      !given.some(([one, value]) => one === name && shape.test(value)),
  ).map(([name]) => name);
  if (malformed.length > 0)
    return refused(
      `${malformed.join(", ")} ${malformed.length === 1 ? "does" : "do"} not look like a Firebase Android setting: copy it from the Firebase console.`,
    );
  return { kind: "firebase", env: given };
};

const SURFACE_START = "<!-- tend:surface -->";

const SURFACE_END = "<!-- /tend:surface -->";

const SURFACE_COMPONENTS = `        <activity
            android:name=".ShareActivity"
            android:exported="true"
            android:excludeFromRecents="true"
            android:noHistory="true"
            android:label="@string/tend_share"
            android:theme="@android:style/Theme.Translucent.NoTitleBar"
            android:configChanges="orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode|density|fontScale">
            <intent-filter>
                <action android:name="android.intent.action.SEND" />
                <action android:name="android.intent.action.SEND_MULTIPLE" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="*/*" />
            </intent-filter>
        </activity>
        <activity
            android:name=".BubbleActivity"
            android:exported="false"
            android:allowEmbedded="true"
            android:documentLaunchMode="always"
            android:resizeableActivity="true"
            android:configChanges="orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode"
            ${SOFT_INPUT_MODE} />
        <receiver
            android:name=".TendyWidget"
            android:exported="false"
            android:label="@string/tend_widget">
            <intent-filter>
                <action android:name="android.appwidget.action.APPWIDGET_UPDATE" />
            </intent-filter>
            <meta-data android:name="android.appwidget.provider" android:resource="@xml/tend_tendy_widget" />
        </receiver>
        <receiver
            android:name=".TalkWidget"
            android:exported="false"
            android:label="@string/tend_talk_widget">
            <intent-filter>
                <action android:name="android.appwidget.action.APPWIDGET_UPDATE" />
            </intent-filter>
            <meta-data android:name="android.appwidget.provider" android:resource="@xml/tend_talk_widget" />
        </receiver>
        <activity
            android:name=".TalkActivity"
            android:exported="false"
            android:excludeFromRecents="true"
            android:launchMode="singleTask"
            android:taskAffinity=""
            android:label="@string/tend_talk"
            android:theme="@android:style/Theme.Material.Dialog.NoActionBar"
            android:configChanges="orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode|density|fontScale" />
        <service
            android:name=".TendAssistant"
            android:enabled="@bool/tend_assistant"
            android:exported="true"
            android:label="@string/tend_assistant"
            android:permission="android.permission.BIND_VOICE_INTERACTION">
            <intent-filter>
                <action android:name="android.service.voice.VoiceInteractionService" />
            </intent-filter>
            <meta-data android:name="android.voice_interaction" android:resource="@xml/tend_assistant" />
        </service>
        <service
            android:name=".TendAssistantSessions"
            android:enabled="@bool/tend_assistant"
            android:exported="true"
            android:permission="android.permission.BIND_VOICE_INTERACTION" />
        <service
            android:name=".NoRecognition"
            android:enabled="@bool/tend_assistant"
            android:exported="true"
            android:label="@string/tend_assistant">
            <intent-filter>
                <action android:name="android.speech.RecognitionService" />
            </intent-filter>
            <meta-data android:name="android.speech" android:resource="@xml/tend_recognition" />
        </service>
        <service
            android:name=".SendJob"
            android:exported="false"
            android:permission="android.permission.BIND_JOB_SERVICE" />
        <service
            android:name=".SendService"
            android:enabled="@bool/tend_send_service"
            android:exported="false"
            android:foregroundServiceType="dataSync" />
        <receiver android:name=".StopSending" android:exported="false" />`;

const QUERIES_START = "<!-- tend:queries -->";

const QUERIES_END = "<!-- /tend:queries -->";

// Android hides other apps from this one unless it names what it looks for: speech recognition, and the apps a person can open.
const QUERIES = `    ${QUERIES_START}
    <queries>
        <intent>
            <action android:name="android.speech.RecognitionService" />
        </intent>
        <intent>
            <action android:name="android.intent.action.MAIN" />
            <category android:name="android.intent.category.LAUNCHER" />
        </intent>
    </queries>
    ${QUERIES_END}
`;

const PUSH_COMPONENTS = `
        <service android:name=".PushService" android:exported="false">
            <intent-filter>
                <action android:name="com.google.firebase.MESSAGING_EVENT" />
            </intent-filter>
        </service>
        <meta-data android:name="firebase_messaging_auto_init_enabled" android:value="false" />
        <meta-data android:name="firebase_analytics_collection_enabled" android:value="false" />`;

const surfaceBlock = (push: AndroidPush): string =>
  `        ${SURFACE_START}\n${SURFACE_COMPONENTS}${push.kind === "firebase" ? PUSH_COMPONENTS : ""}\n        ${SURFACE_END}\n`;

const LINK_FILTER = `            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="${SCHEME}" />
            </intent-filter>`;

export const apkOf = (repo: string): string =>
  `${repo}/${ANDROID_APK_RELATIVE}`;

const encoded = (text: string): Uint8Array => new TextEncoder().encode(text);

const decoded = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

const isFolder = async (files: Files, path: string): Promise<boolean> => {
  const { kind } = await files.kind(path);
  return kind === "folder" || kind === "symlink";
};

const firstFolder = async (
  files: Files,
  candidates: readonly string[],
): Promise<string | null> => {
  for (const path of candidates) {
    if (await isFolder(files, path)) return path;
  }
  return null;
};

const highestInstalled = async (
  files: Files,
  folder: string,
  prefix: string,
): Promise<string | null> => {
  if (!(await isFolder(files, folder))) return null;
  const entries = await files.list(folder);
  const versions = entries
    .map((entry) => nameOf(entry))
    .filter((name) => name.startsWith(prefix))
    .map((name) => ({
      name,
      parts: name.slice(prefix.length).split(/[.-]/).map(Number),
    }))
    .filter((item) => item.parts.every((part) => Number.isFinite(part)))
    .sort((one, other) => {
      const length = Math.max(one.parts.length, other.parts.length);
      for (let at = 0; at < length; at += 1) {
        const diff = (other.parts[at] ?? 0) - (one.parts[at] ?? 0);
        if (diff !== 0) return diff;
      }
      return 0;
    });
  return versions[0] ? `${folder}/${versions[0].name}` : null;
};

export const androidEnv = async (
  world: PhoneWorld,
): Promise<readonly (readonly [string, string])[]> => {
  const base = new Map<string, string>(handedOn(world.env, ANDROID_HANDED_ON));
  const home = base.get("HOME") ?? null;
  if (!base.has("JAVA_HOME")) {
    const java = await firstFolder(world.files, JAVA_CANDIDATES);
    if (java !== null) base.set("JAVA_HOME", java);
  }
  const sdk =
    base.get("ANDROID_HOME") ??
    base.get("ANDROID_SDK_ROOT") ??
    (await firstFolder(world.files, [
      ...SDK_CANDIDATES,
      ...(home ? [`${home}/Library/Android/sdk`] : []),
    ]));
  if (sdk !== null) {
    base.set("ANDROID_HOME", sdk);
    base.set("ANDROID_SDK_ROOT", sdk);
    if (!base.has("NDK_HOME")) {
      const ndk = await highestInstalled(world.files, `${sdk}/ndk`, "");
      if (ndk !== null) base.set("NDK_HOME", ndk);
    }
  }
  return [...base.entries()];
};

const highestPlatformApi = async (
  files: Files,
  sdk: string | null,
): Promise<number | null> => {
  if (sdk === null) return null;
  const folder = `${sdk}/platforms`;
  if (!(await isFolder(files, folder))) return null;
  const apis = (await files.list(folder))
    .map((entry) => /^android-(\d+)$/.exec(nameOf(entry))?.[1] ?? null)
    .filter((one): one is string => one !== null)
    .map(Number)
    .sort((one, other) => other - one);
  return apis[0] ?? null;
};

export const patchAndroidManifest = (
  xml: string,
  push: AndroidPush,
): string => {
  let next = xml;
  if (!next.includes("android:windowSoftInputMode=")) {
    next = next.replace(
      /(<activity\b[^>]*)(>)/,
      `$1\n            ${SOFT_INPUT_MODE}$2`,
    );
  }
  if (!next.includes(`android:scheme="${SCHEME}"`)) {
    next = next.replace(/(\s*<\/activity>)/, `\n${LINK_FILTER}$1`);
  }
  for (const permission of ASKED_PERMISSIONS) {
    if (!next.includes(`android:name="${permission}"`))
      next = next.replace(
        /(\s*)(<application\b)/,
        `$1<uses-permission android:name="${permission}" />$1$2`,
      );
  }
  if (!next.includes(QUERIES_START))
    next = next.replace(/([ \t]*<application\b)/, `${QUERIES}$1`);
  if (!next.includes(CAMERA_OPTIONAL))
    next = next.replace(/(\s*)(<application\b)/, `$1${CAMERA_OPTIONAL}$1$2`);
  if (!next.includes(MICROPHONE_OPTIONAL))
    next = next.replace(
      /(\s*)(<application\b)/,
      `$1${MICROPHONE_OPTIONAL}$1$2`,
    );
  if (!next.includes("android:allowBackup=")) {
    next = next.replace(/<application\b/, `<application ${NO_BACKUP}`);
  }
  const withoutSurface = next.replace(
    new RegExp(`[ \\t]*${SURFACE_START}[\\s\\S]*?${SURFACE_END}\\n?`),
    "",
  );
  return withoutSurface.replace(
    /([ \t]*<\/application>)/,
    `${surfaceBlock(push)}$1`,
  );
};

export const patchAndroidGradle = (
  gradle: string,
  installedApi: number | null,
): string => {
  const withSurface = gradle.includes(SURFACE_GRADLE)
    ? gradle
    : `${gradle.trimEnd()}\n\n${SURFACE_GRADLE}\n`;
  const generated = /compileSdk\s*=\s*(\d+)/.exec(withSurface);
  if (generated === null) return withSurface;
  const compileApi =
    installedApi === null
      ? Number(generated[1])
      : Math.min(Number(generated[1]), installedApi);
  return withSurface
    .replace(/compileSdk\s*=\s*\d+/, `compileSdk = ${compileApi}`)
    .replace(
      /targetSdk\s*=\s*\d+/,
      `targetSdk = ${Math.min(compileApi, TARGET_API)}`,
    );
};

export const patchAndroidBuildTask = (kotlin: string, cli: string): string =>
  kotlin.replace(
    'listOf("tauri", "android", "android-studio-script")',
    `listOf(${JSON.stringify(cli)}, "android", "android-studio-script")`,
  );

const APPLY_INSETS = `    super.onCreate(savedInstanceState)
    PhoneEdges.install(this)
  }

  override fun onWebViewCreate(webView: android.webkit.WebView) {
    super.onWebViewCreate(webView)
    PhoneEdges.watch(webView)
  }

  override fun onWebViewHistoryChanged(webView: android.webkit.WebView) {
    super.onWebViewHistoryChanged(webView)
    PhoneEdges.apply(webView)
  }

  override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {
    super.onConfigurationChanged(newConfig)
    PhoneEdges.appearance(this)`;

export const patchAndroidMainActivity = (kotlin: string): string => {
  if (kotlin.includes("PhoneEdges.install(this)")) return kotlin;
  return kotlin
    .replace(
      /import androidx\.core\.view\.(?:ViewCompat|WindowInsetsCompat)\n/g,
      "",
    )
    .replace(
      /    val content = findViewById<android\.view\.View>\(android\.R\.id\.content\)\n    ViewCompat\.setOnApplyWindowInsetsListener\(content\)[\s\S]+?\n    }\n/,
      "",
    )
    .replace("import androidx.activity.enableEdgeToEdge\n", "")
    .replace("    enableEdgeToEdge()\n", "")
    .replace("    super.onCreate(savedInstanceState)", APPLY_INSETS);
};

export const manifestRefusals = (xml: string): readonly string[] => {
  const refusals: string[] = [];
  const hasView = xml.includes('android:name="android.intent.action.VIEW"');
  const hasScheme = xml.includes(`android:scheme="${SCHEME}"`);
  if (!hasView || !hasScheme)
    refusals.push(
      `it does not register the ${SCHEME} link, so a pairing link would not open it`,
    );
  if (!xml.includes(SOFT_INPUT_MODE))
    refusals.push(
      `it does not set ${SOFT_INPUT_MODE}, so the keyboard could bury the composer`,
    );
  if (!xml.includes(NO_BACKUP))
    refusals.push(
      `it does not set ${NO_BACKUP}, so a backup could carry the pairing and shared text off the phone`,
    );
  if (!xml.includes(SURFACE_START))
    refusals.push(
      "it does not declare the Tendy widget, bubble and share target",
    );
  if (!xml.includes(QUERIES_START))
    refusals.push(
      "it does not say which apps it looks for, so the phone would find no speech recognition and no app to open",
    );
  const permissions = [
    ...xml.matchAll(/<uses-permission\b[^>]*android:name="([^"]+)"/g),
  ].map((found) => found[1]!);
  if (!permissions.includes(CAMERA))
    refusals.push(
      `it does not ask for ${CAMERA}, so the phone could not scan a pairing code`,
    );
  if (!permissions.includes(MICROPHONE))
    refusals.push(
      `it does not ask for ${MICROPHONE}, so the person could not talk to the phone`,
    );
  if (!xml.includes(MICROPHONE_OPTIONAL))
    refusals.push(
      "it does not mark the microphone as optional, so a tablet without one could not install it",
    );
  if (!xml.includes(CAMERA_OPTIONAL))
    refusals.push(
      "it does not mark the camera as optional, so a tablet without one could not install it",
    );
  for (const permission of permissions) {
    if (!ALLOWED_PERMISSIONS.some((allowed) => allowed === permission)) {
      refusals.push(
        `it asks for a permission with ${permission}, and the phone app asks for none besides ${ALLOWED_PERMISSIONS.join(", ")}: remove it`,
      );
    }
  }
  return refusals;
};

const tauri = (
  node: string,
  cli: string,
  cwd: string,
  args: readonly string[],
  env: Command["env"],
): Command => ({
  program: node,
  args: [cli, ...args],
  cwd,
  env,
  stdin: new Uint8Array(),
});

type Prepared = {
  readonly kind: "prepared";
  readonly conf: Conf;
  readonly gradle: string;
  readonly run: (args: readonly string[]) => Promise<Output>;
};

const preparedProject = async (
  world: PhoneWorld,
  asked: AndroidProject,
  pageFirst: string,
): Promise<Prepared | Refused> => {
  const { files, processes } = world;
  const { repo } = asked;
  const shell = `${repo}/${SHELL}`;
  const cli = `${repo}/${TAURI_CLI}`;
  if ((await files.kind(`${repo}/${BUILT_PAGE}/index.html`)).kind !== "file")
    return refused(
      `The page is not built at ${repo}/${BUILT_PAGE}: ${pageFirst}`,
    );
  if ((await files.kind(cli)).kind !== "file")
    return refused(`The Tauri CLI is not at ${cli}: run bun install.`);
  const node = asked.node;
  if (node === null)
    return refused("The Tauri CLI runs on Node, and node is not on the PATH.");
  const conf = await confOf(files, repo);
  if (typeof conf === "string") return refused(conf);
  if (
    (await files.kind(`${repo}/${ANDROID_SURFACE}/tend.gradle`)).kind !== "file"
  )
    return refused(
      `The Android surface is not at ${repo}/${ANDROID_SURFACE}: the widget, bubble, share target and push would be missing.`,
    );
  const push = androidPushOf(world.env);
  if (push.kind === "refused") return push;
  const env = [
    ...(await androidEnv(world)),
    ...(push.kind === "firebase" ? push.env : []),
  ];
  const envMap = new Map(env);
  if (!envMap.has("ANDROID_HOME"))
    return refused(
      "ANDROID_HOME is not set and no Android SDK was found on this Mac.",
    );
  if (!envMap.has("NDK_HOME"))
    return refused(
      "NDK_HOME is not set and no Android NDK was found under the Android SDK.",
    );
  if (!envMap.has("JAVA_HOME"))
    return refused(
      "JAVA_HOME is not set and no OpenJDK was found on this Mac.",
    );
  const run = (args: readonly string[]) =>
    processes.run(tauri(node, cli, shell, args, env), null);
  const made = await run(["android", "init", "--ci"]);
  if (!succeeded(made))
    return refused(`The Android project was not made: ${outputWords(made)}`);
  const manifestPath = `${repo}/${ANDROID_MANIFEST}`;
  const patchedManifest = patchAndroidManifest(
    decoded(await files.read(manifestPath)),
    push,
  );
  await files.writeAtomic(manifestPath, encoded(patchedManifest));
  const refusals = manifestRefusals(patchedManifest);
  if (refusals.length > 0)
    return refused(
      `${manifestPath} is not what ${conf.name} needs:\n${refusals.map((why) => `- ${why}`).join("\n")}`,
    );
  const gradlePath = `${repo}/${ANDROID_GRADLE}`;
  const api = await highestPlatformApi(
    files,
    envMap.get("ANDROID_HOME") ?? null,
  );
  const patchedGradle = patchAndroidGradle(
    decoded(await files.read(gradlePath)),
    api,
  );
  await files.writeAtomic(gradlePath, encoded(patchedGradle));
  const buildTaskPath = `${repo}/${ANDROID_GENERATED}/buildSrc/src/main/java/${conf.identifier.replaceAll(".", "/")}/kotlin/BuildTask.kt`;
  if ((await files.kind(buildTaskPath)).kind === "file") {
    const patchedTask = patchAndroidBuildTask(
      decoded(await files.read(buildTaskPath)),
      cli,
    );
    await files.writeAtomic(buildTaskPath, encoded(patchedTask));
  }
  const mainActivityPath = `${repo}/${ANDROID_GENERATED}/app/src/main/java/${conf.identifier.replaceAll(".", "/")}/MainActivity.kt`;
  if ((await files.kind(mainActivityPath)).kind === "file") {
    const patchedActivity = patchAndroidMainActivity(
      decoded(await files.read(mainActivityPath)),
    );
    await files.writeAtomic(mainActivityPath, encoded(patchedActivity));
  }
  await files.remove(`${repo}/${SCRATCH_ICONS}`);
  const drawn = await run([
    "icon",
    `${repo}/${PHONE_ICONS}`,
    "--output",
    `${repo}/${SCRATCH_ICONS}`,
  ]);
  if (!succeeded(drawn))
    return refused(
      `Tend's icon was not drawn for Android: ${outputWords(drawn)}`,
    );
  await withTendIcons(files, repo);
  return { kind: "prepared", conf, gradle: patchedGradle, run };
};

export const buildForAndroid = async (
  world: PhoneWorld,
  asked: AndroidBuildAsked,
): Promise<AndroidBuilt> => {
  const prepared = await preparedProject(
    world,
    asked,
    "run bun run build:phone-android, which builds it first.",
  );
  if (prepared.kind === "refused") return prepared;
  const apk = apkOf(asked.repo);
  const built = await prepared.run([
    "android",
    "build",
    "--debug",
    "--apk",
    "--target",
    ANDROID_TARGET,
    "--ci",
    "--config",
    JSON.stringify(asked.config),
  ]);
  if (!succeeded(built))
    return refused(`The app did not build for Android: ${outputWords(built)}`);
  if ((await world.files.kind(apk)).kind !== "file")
    return refused(
      `The Android build finished, but no APK was written at ${apk}.`,
    );
  return { kind: "built", apk };
};

export type AndroidReleaseAsked = AndroidProject & {
  readonly versionCode: string;
};

export type AndroidReleased =
  | {
      readonly kind: "built";
      readonly apk: string;
      readonly bundle: string;
      readonly versionCode: number;
      readonly versionName: string;
    }
  | Refused;

type ReleaseExpected = {
  readonly identifier: string;
  readonly versionCode: number;
  readonly versionName: string;
};

const MOST_VERSION_CODE = 2_100_000_000;

const MOST_APK_BYTES = 1024 * 1024 * 1024;

const RELEASE_OUTPUTS = `${ANDROID_GENERATED}/app/build/outputs/apk/universal/release`;

const RELEASE_VARIANT = "universalRelease";
const RELEASE_BUNDLES = `${ANDROID_GENERATED}/app/build/outputs/bundle/${RELEASE_VARIANT}`;

const UNSIGNED_APK = "app-universal-release-unsigned.apk";

const SCRATCH_ICONS = ".cache/phone/android-icons";

const ANDROID_RES = `${ANDROID_GENERATED}/app/src/main/res`;

export const ANDROID_UNSIGNED = ".cache/tend/phone/android/unsigned.apk";

export const versionCodeOf = (text: string): number | null =>
  /^[1-9]\d{0,9}$/.test(text) && Number(text) <= MOST_VERSION_CODE
    ? Number(text)
    : null;

export const releaseRecordRefusals = (
  text: string,
  expected: ReleaseExpected,
): readonly string[] => {
  const record = (() => {
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return null;
    }
  })();
  if (typeof record !== "object" || record === null) return ["it is not JSON"];
  const { applicationId, variantName, elements } = record as {
    readonly applicationId?: unknown;
    readonly variantName?: unknown;
    readonly elements?: unknown;
  };
  const apks = Array.isArray(elements) ? elements : [];
  if (apks.length !== 1)
    return [`it lists ${apks.length} APKs, not one universal APK`];
  const { versionCode, versionName, outputFile } = (apks[0] ?? {}) as {
    readonly versionCode?: unknown;
    readonly versionName?: unknown;
    readonly outputFile?: unknown;
  };
  const needs: readonly (readonly [boolean, string])[] = [
    [
      applicationId === expected.identifier,
      `its application id is ${String(applicationId)}, not ${expected.identifier}`,
    ],
    [
      variantName === RELEASE_VARIANT,
      `it is the ${String(variantName)} build, not ${RELEASE_VARIANT}`,
    ],
    [
      versionCode === expected.versionCode,
      `its version code is ${String(versionCode)}, not ${expected.versionCode}`,
    ],
    [
      versionName === expected.versionName,
      `its version name is ${String(versionName)}, not ${expected.versionName}`,
    ],
    [
      outputFile === UNSIGNED_APK,
      `its APK is ${String(outputFile)}, not the unsigned ${UNSIGNED_APK}`,
    ],
  ];
  return needs.flatMap(([held, why]) => (held ? [] : [why]));
};

const withTendIcons = async (files: Files, repo: string): Promise<void> => {
  for (const folder of await files.list(`${repo}/${SCRATCH_ICONS}/android`)) {
    for (const icon of await files.list(folder))
      await files.writeAtomic(
        `${repo}/${ANDROID_RES}/${nameOf(folder)}/${nameOf(icon)}`,
        await files.read(icon),
      );
  }
};

export const buildAndroidRelease = async (
  world: PhoneWorld,
  asked: AndroidReleaseAsked,
): Promise<AndroidReleased> => {
  const { files } = world;
  const { repo } = asked;
  const unsigned = `${repo}/${ANDROID_UNSIGNED}`;
  const bundle = `${repo}/.cache/tend/phone/android/unsigned.aab`;
  await files.remove(unsigned);
  await files.remove(bundle);
  const versionCode = versionCodeOf(asked.versionCode);
  if (versionCode === null)
    return refused(
      `${JSON.stringify(asked.versionCode)} is not an Android version code: give a whole number from 1 to ${MOST_VERSION_CODE}, higher than the last one shipped.`,
    );
  const prepared = await preparedProject(
    world,
    asked,
    "run bun run build:page first.",
  );
  if (prepared.kind === "refused") return prepared;
  if (prepared.gradle.includes("signingConfig"))
    return refused(
      `${repo}/${ANDROID_GRADLE} signs the release itself, and this build makes an unsigned APK for a separate signing step: remove its signingConfig.`,
    );
  const outputs = `${repo}/${RELEASE_OUTPUTS}`;
  await files.remove(outputs);
  const bundles = `${repo}/${RELEASE_BUNDLES}`;
  await files.remove(bundles);
  const expected: ReleaseExpected = {
    identifier: prepared.conf.identifier,
    versionCode,
    versionName: VERSION_PIN,
  };
  const config = JSON.stringify({
    version: VERSION_PIN,
    bundle: { android: { versionCode } },
  });
  const built = await prepared.run([
    "android",
    "build",
    "--apk",
    "--aab",
    "--ci",
    "--config",
    config,
  ]);
  if (!succeeded(built))
    return refused(
      `The release did not build for Android: ${outputWords(built)}`,
    );
  const recordPath = `${outputs}/output-metadata.json`;
  if ((await files.kind(recordPath)).kind !== "file")
    return refused(`The Android build finished, but wrote no ${recordPath}.`);
  const refusals = releaseRecordRefusals(
    decoded(await files.read(recordPath)),
    expected,
  );
  if (refusals.length > 0)
    return refused(
      `${recordPath} is not the release asked for:\n${refusals.map((why) => `- ${why}`).join("\n")}`,
    );
  const apk = `${outputs}/${UNSIGNED_APK}`;
  if ((await files.kind(apk)).kind !== "file")
    return refused(
      `The Android build finished, but no APK was written at ${apk}.`,
    );
  const copied = await files.copyPrivate(apk, unsigned, MOST_APK_BYTES);
  if (copied.kind === "over")
    return refused(
      `${apk} is over ${copied.most} bytes, more than any phone app of Tend's should be.`,
    );
  if ((await files.kind(bundles)).kind !== "folder")
    return refused(`No Android App Bundle was written to ${bundles}.`);
  const candidates = (await files.list(bundles)).filter((path) =>
    path.endsWith(".aab"),
  );
  const source = candidates[0];
  if (
    candidates.length !== 1 ||
    !source ||
    (await files.kind(source)).kind !== "file"
  )
    return refused(`Expected a single Android App Bundle in ${bundles}.`);
  const saved = await files.copyPrivate(source, bundle, MOST_APK_BYTES);
  if (saved.kind === "over")
    return refused(`The Android App Bundle exceeds ${saved.most} bytes.`);
  return {
    kind: "built",
    apk: unsigned,
    bundle,
    versionCode,
    versionName: VERSION_PIN,
  };
};

type Adb = (args: readonly string[]) => Promise<Output>;

const adbOf =
  (
    world: PhoneWorld,
    adb: string,
    env: readonly (readonly [string, string])[],
  ): Adb =>
  (args) =>
    world.processes.run(
      {
        program: adb,
        args,
        cwd: "/",
        env,
        stdin: new Uint8Array(),
      } satisfies Command,
      null,
    );

const runningEmulators = (stdout: string): readonly string[] =>
  stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.endsWith("\tdevice") || /\s+device$/.test(line))
    .map((line) => line.split(/\s+/)[0]!)
    .filter((serial) => serial.startsWith("emulator-"));

const findRunningDevice = async (
  adb: Adb,
  device: AndroidDevice,
): Promise<string | null | Refused> => {
  const listed = await adb(["devices"]);
  if (!succeeded(listed))
    return refused(
      `Android devices could not be listed: ${outputWords(listed)}`,
    );
  const serials = runningEmulators(decoded(listed.stdout));
  for (const serial of serials) {
    const avd = await adb(["-s", serial, "emu", "avd", "name"]);
    if (succeeded(avd)) {
      const name = decoded(avd.stdout).split(/\r?\n/)[0]?.trim() ?? "";
      if (name === device.avd) return serial;
    }
  }
  return serials.length === 1 ? serials[0]! : null;
};

const ofScheme = (link: string): boolean => {
  try {
    return new URL(link).protocol === `${SCHEME}:`;
  } catch {
    return false;
  }
};

const singleQuoted = (value: string): string =>
  `'${value.replaceAll("'", "'\\''")}'`;

export const startAndroidOn = async (
  world: PhoneWorld,
  asked: AndroidStartAsked,
): Promise<AndroidStarted> => {
  const { device } = asked;
  if (asked.adb === null) return refused("adb is not on the PATH.");
  const conf = await confOf(world.files, asked.repo);
  if (typeof conf === "string") return refused(conf);
  const apk = apkOf(asked.repo);
  if ((await world.files.kind(apk)).kind !== "file")
    return refused(
      `${apk} is not built: run bun run build:phone-android first.`,
    );
  const env = await androidEnv(world);
  const adb = adbOf(world, asked.adb, env);
  const serial = await findRunningDevice(adb, device);
  if (serial !== null && typeof serial !== "string") return serial;
  if (serial === null)
    return refused(
      `${device.name} (${device.avd}) is not running: start the Android emulator first (emulator -avd ${device.avd}).`,
    );
  const installed = await adb(["-s", serial, "install", "-r", apk]);
  if (!succeeded(installed))
    return refused(
      `${conf.name} was not installed on ${device.name}: ${outputWords(installed)}`,
    );
  const launched = await adb([
    "-s",
    serial,
    "shell",
    "am",
    "start",
    "-n",
    `${conf.identifier}/.MainActivity`,
  ]);
  if (!succeeded(launched))
    return refused(
      `${conf.name} did not start on ${device.name}: ${outputWords(launched)}`,
    );
  return { kind: "started", name: device.name, serial };
};

export const openAndroidOn = async (
  world: PhoneWorld,
  asked: AndroidOpenAsked,
): Promise<AndroidOpened> => {
  const { device, link } = asked;
  if (!ofScheme(link))
    return refused(
      `${JSON.stringify(link)} is not a ${SCHEME}:// link, and the app opens only those.`,
    );
  if (asked.adb === null) return refused("adb is not on the PATH.");
  const env = await androidEnv(world);
  const adb = adbOf(world, asked.adb, env);
  const serial = await findRunningDevice(adb, device);
  if (serial !== null && typeof serial !== "string") return serial;
  if (serial === null)
    return refused(
      `${device.name} (${device.avd}) is not running: start the Android emulator first (emulator -avd ${device.avd}).`,
    );
  const opened = await adb([
    "-s",
    serial,
    "shell",
    `am start -a android.intent.action.VIEW -d ${singleQuoted(link)} dev.tend.window`,
  ]);
  if (!succeeded(opened))
    return refused(
      `The link was not opened on ${device.name}: ${outputWords(opened)}`,
    );
  return { kind: "opened", name: device.name, serial };
};
