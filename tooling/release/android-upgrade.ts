import {
  accessSync,
  constants,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { isAbsolute, join } from "node:path";

import { $ } from "bun";

/**
 * Build the old and new Android apps, sign them alike, and install the new one
 * over the paired old one on an emulator made for this check.
 */

const PACKAGE = "dev.tend.window";
const ACTIVITY = `${PACKAGE}.MainActivity`;
const BOARD = "Blue Orchard";
const DATA = `/data/user/0/${PACKAGE}`;
const VERSION =
  /^(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})$/;
const NUMBER = /^[1-9][0-9]{0,9}$/;

/** The request cannot be carried out, and nothing was started. */
class Refused extends Error {}
/** The check ran and the app did not hold. */
class Failed extends Error {}
/** One command did not succeed. While waiting, that only means "not yet". */
class CommandFailed extends Error {}

const say = (words: string) => console.log(`android-upgrade: ${words}`);

/** A failed shell command's own words, since its error holds only an exit code. */
const wordsIn = (error: unknown): string =>
  error instanceof $.ShellError
    ? `${error.message}: ${error.stderr.toString().trim().split("\n").slice(-5).join(" ")}`
    : (error as Error).message;

const needed = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Refused(`${name} is required`);
  return value;
};

const isFull = (path: string): boolean => {
  if (!existsSync(path)) return false;
  const seen = lstatSync(path);
  return seen.isFile() && seen.size > 0;
};

export type Release = { readonly version: string; readonly number: string };
export type Asked = { readonly old: Release; readonly next: Release };

export const refusedRequest = ({ old, next }: Asked): string | null => {
  for (const { version } of [old, next])
    if (!VERSION.test(version))
      return `${version} is not a version like 0.1.77`;
  if (Bun.semver.order(next.version, old.version) !== 1)
    return `${next.version} is not newer than ${old.version}`;
  for (const { number } of [old, next])
    if (!NUMBER.test(number)) return `${number} is not a build number`;
  if (Number(next.number) <= Number(old.number))
    return `build number ${next.number} is not above ${old.number}`;
  return null;
};

export type Apk = {
  readonly badging: string;
  readonly certificates: readonly string[];
};

const inBadging = (badging: string, field: string): string =>
  new RegExp(`^package:.* ${field}='([^']*)'`, "m").exec(badging)?.[1] ?? "";

/** Why this pair of APKs is not the asked upgrade of one app, or null. */
export const refusedApks = (old: Apk, next: Apk, asked: Asked) => {
  for (const [side, apk, release] of [
    ["old", old, asked.old],
    ["new", next, asked.next],
  ] as const) {
    const { badging } = apk;
    const name = inBadging(badging, "name");
    if (name !== PACKAGE)
      return `the ${side} build is ${name || "not an app"}, not ${PACKAGE}`;
    const version = inBadging(badging, "versionName");
    if (version !== release.version)
      return `the ${side} build says it is ${version}, not ${release.version}`;
    const number = inBadging(badging, "versionCode");
    if (number !== release.number)
      return `${side} Android build number ${number} differs from ${release.number}`;
    const abis = /^native-code: (.*)$/m.exec(badging)?.[1] ?? "";
    if (!abis.includes("'arm64-v8a'") || !abis.includes("'x86_64'"))
      return `the ${side} build is not universal: it carries ${abis || "no native code"}, and needs both arm64-v8a and x86_64`;
    if (!badging.includes(`\nlaunchable-activity: name='${ACTIVITY}'`))
      return `the ${side} build does not launch ${ACTIVITY}`;
  }
  if (
    old.certificates.length === 0 ||
    old.certificates.join() !== next.certificates.join()
  )
    return "the two builds are not signed by the same certificate";
  return null;
};

type Shown = Readonly<Record<string, string>>;

/** What Tend itself has on screen, from a uiautomator dump. Nothing, if the dump was cut short. */
const shownIn = (dump: string): readonly Shown[] =>
  dump.trimEnd().endsWith("</hierarchy>")
    ? [...dump.matchAll(/<node((?:\s+[\w-]+="[^"]*")*)/g)]
        .map(([, written]) =>
          Object.fromEntries(
            [...written!.matchAll(/([\w-]+)="([^"]*)"/g)].map(
              ([, name, value]) => [name!, value!],
            ),
          ),
        )
        .filter((node) => node["package"] === PACKAGE)
    : [];

const wordsOf = (node: Shown) => [node["text"], node["content-desc"]];

const middleOf = (node: Shown): readonly [number, number] | null => {
  const [x, y, right, bottom] = (node["bounds"]?.match(/\d+/g) ?? []).map(
    Number,
  );
  return right! > x! && bottom! > y!
    ? [Math.floor((x! + right!) / 2), Math.floor((y! + bottom!) / 2)]
    : null;
};

/** The old app's first page: the search for a computer, or the form it once was. */
export const showsPairing = (dump: string): boolean => {
  const nodes = shownIn(dump);
  const says = (words: RegExp) =>
    nodes.some((node) => wordsOf(node).some((one) => words.test(one ?? "")));
  return says(/^Pair this [A-Za-z]+ with Tend$/)
    ? nodes.some((node) => node["class"] === "android.widget.EditText")
    : says(/^Scan( the code)?$/) && says(/^Type a code$/);
};

export const pairButton = (dump: string): readonly [number, number] | null => {
  const button = shownIn(dump).find((node) =>
    wordsOf(node).includes("Pair with the computer"),
  );
  return button ? middleOf(button) : null;
};

export const showsBoard = (dump: string): boolean =>
  shownIn(dump).some(
    (node) =>
      wordsOf(node).some((one) => one?.includes(BOARD)) &&
      node["visible-to-user"] !== "false" &&
      middleOf(node) !== null,
  );

/** What the emulator holds of the installed app. */
export type Installed = {
  readonly version: string;
  readonly number: string;
  readonly firstInstalled: string;
  readonly lastUpdated: string;
  readonly user: string;
  readonly dataFolder: string;
  readonly entries: readonly string[];
  readonly bytes: string;
};

/** What the update lost of the app that was there, or null. */
export const lostIn = (was: Installed, now: Installed): string | null => {
  if (now.firstInstalled !== was.firstInstalled)
    return `the first install time moved from ${was.firstInstalled} to ${now.firstInstalled}: the app was reinstalled, not updated`;
  if (now.lastUpdated === was.lastUpdated)
    return `the last update time did not move from ${was.lastUpdated}`;
  if (now.user !== was.user || now.dataFolder !== was.dataFolder)
    return "the app's data folder or user changed across the update";
  const lost = was.entries.find((entry) => !now.entries.includes(entry));
  return lost === undefined
    ? null
    : `${lost} was lost from the app's data across the update`;
};

const until = async (
  limitMs: number,
  otherwise: string,
  check: () => Promise<boolean> | boolean,
): Promise<void> => {
  const end = performance.now() + limitMs;
  for (;;) {
    try {
      if (await check()) return;
    } catch (error) {
      if (!(error instanceof CommandFailed)) throw error;
    }
    if (performance.now() >= end) throw new Failed(otherwise);
    await Bun.sleep(500);
  }
};

const isPortFree = (port: number): Promise<boolean> =>
  Bun.connect({ hostname: "127.0.0.1", port, socket: { data: () => {} } }).then(
    (socket) => {
      socket.end();
      return false;
    },
    () => true,
  );

/** Things to undo when the check ends, latest first. */
type Closers = (() => unknown)[];

const sdkTools = () => {
  const sdk = process.env["ANDROID_HOME"];
  if (!sdk || !existsSync(sdk))
    throw new Refused("ANDROID_HOME must name the Android SDK");
  const build = join(sdk, "build-tools/35.0.0");
  const tools = {
    aapt2: join(build, "aapt2"),
    apksigner: join(build, "apksigner"),
    zipalign: join(build, "zipalign"),
    emulator: join(sdk, "emulator/emulator"),
    adb: join(sdk, "platform-tools/adb"),
  };
  for (const [path, from] of [
    [tools.aapt2, "build-tools;35.0.0"],
    [tools.apksigner, "build-tools;35.0.0"],
    [tools.zipalign, "build-tools;35.0.0"],
    [tools.emulator, "emulator"],
    [tools.adb, "platform-tools"],
  ])
    if (!existsSync(path!))
      throw new Refused(`${path} is missing: install ${from}`);
  const abi = process.arch === "x64" ? "x86_64" : "arm64-v8a";
  const image = `system-images/android-35/google_apis/${abi}/`;
  if (!existsSync(join(sdk, image, "system.img")))
    throw new Refused(`install system-images;android-35;google_apis;${abi}`);
  if (process.platform === "linux")
    try {
      accessSync("/dev/kvm", constants.R_OK | constants.W_OK);
    } catch {
      throw new Refused("the emulator needs read and write access to /dev/kvm");
    }
  return { sdk, ...tools, abi, image };
};
type Sdk = ReturnType<typeof sdkTools>;

const apkAt = async (sdk: Sdk, path: string): Promise<Apk> => {
  const badging = await $`${sdk.aapt2} dump badging ${path}`.nothrow().quiet();
  if (badging.exitCode !== 0)
    throw new Refused(`${path} is not an APK aapt2 can read`);
  const signed = await $`${sdk.apksigner} verify --print-certs ${path}`
    .nothrow()
    .quiet();
  return {
    badging: badging.stdout.toString(),
    certificates:
      signed.exitCode === 0
        ? [
            ...signed.stdout
              .toString()
              .matchAll(/^Signer #\d+ certificate SHA-256 digest: (.+)$/gm),
          ]
            .map(([, digest]) => digest!)
            .sort()
        : [],
  };
};

const startEmulator = async (sdk: Sdk, scratch: string, closers: Closers) => {
  const env: Record<string, string | undefined> = {
    ...process.env,
    ANDROID_SERIAL: undefined,
    ANDROID_SDK_ROOT: sdk.sdk,
    ANDROID_AVD_HOME: join(scratch, "avd"),
    ANDROID_USER_HOME: join(scratch, "user"),
    ANDROID_EMULATOR_HOME: join(scratch, "user"),
  };
  const firstFree = async (
    from: number,
    to: number,
    step: number,
    wide = 1,
  ) => {
    for (let port = from; port <= to; port += step) {
      const free = await Promise.all(
        Array.from({ length: wide }, (_, at) => isPortFree(port + at)),
      );
      if (free.every(Boolean)) return port;
    }
    throw new Failed(`no free port between ${from} and ${to + wide - 1}`);
  };
  env["ANDROID_ADB_SERVER_PORT"] = String(await firstFree(20000, 29999, 37));
  const port = await firstFree(5554, 5584, 2, 2);
  const serial = `emulator-${port}`;
  const avd = `tend-upgrade-${crypto.randomUUID().slice(0, 12)}`;
  const home = join(scratch, "avd", `${avd}.avd`);
  mkdirSync(home, { recursive: true });
  mkdirSync(join(scratch, "user"));
  writeFileSync(
    join(scratch, "avd", `${avd}.ini`),
    `avd.ini.encoding=UTF-8\npath=${home}\ntarget=android-35\n`,
  );
  writeFileSync(
    join(home, "config.ini"),
    `AvdId=${avd}
avd.ini.displayname=${avd}
abi.type=${sdk.abi}
hw.cpu.arch=${sdk.abi === "x86_64" ? "x86_64" : "arm64"}
image.sysdir.1=${sdk.image}
tag.id=google_apis
target=android-35
hw.ramSize=3072
disk.dataPartition.size=6G
hw.lcd.width=1080
hw.lcd.height=2400
hw.lcd.density=420
hw.keyboard=yes
hw.gpu.enabled=yes
hw.gpu.mode=swiftshader_indirect
hw.camera.back=none
hw.camera.front=none
hw.audioInput=no
hw.audioOutput=no
fastboot.forceColdBoot=yes
PlayStore.enabled=false
`,
  );

  /** Its errors never quote the whole command or its output: one of them carries the pairing link. */
  const adb = async (...words: readonly string[]): Promise<string> => {
    const child = Bun.spawn([sdk.adb, "-s", serial, ...words], {
      env,
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 120_000,
    });
    const [said, code] = await Promise.all([
      new Response(child.stdout).text(),
      child.exited,
    ]);
    if (code !== 0)
      throw new CommandFailed(
        `adb ${words[0]} ${words[0] === "shell" ? words[1]!.split(" ")[0] : ""} failed on ${serial}`,
      );
    return said.replaceAll("\r", "").trimEnd();
  };
  const shell = (command: string) => adb("shell", command);

  say(`starting ${avd} as ${serial} (Android 35, ${sdk.abi})`);
  const log = join(scratch, "emulator.log");
  closers.push(() => $`${sdk.adb} kill-server`.env(env).nothrow().quiet());
  const child = Bun.spawn(
    [
      ...[sdk.emulator, "-avd", avd, "-port", String(port)],
      ...["-no-window", "-no-audio", "-no-boot-anim", "-no-snapshot"],
      ...["-wipe-data", "-gpu", "swiftshader_indirect", "-accel", "on"],
    ],
    { env, stdio: ["ignore", Bun.file(log), Bun.file(log)] },
  );
  // The launcher hands over to another process, which only the emulator's own name finds.
  closers.push(async () => {
    child.kill();
    await $`pkill -TERM -f -- ${`-avd ${avd}`}`.nothrow().quiet();
    for (let waited = 0; waited < 60; waited++) {
      const left = await $`pgrep -f -- ${`-avd ${avd}`}`.nothrow().quiet();
      if (left.exitCode !== 0) return;
      await Bun.sleep(500);
    }
    await $`pkill -KILL -f -- ${`-avd ${avd}`}`.nothrow().quiet();
  });
  const alive = () => {
    if (child.exitCode !== null || child.signalCode !== null)
      throw new Failed(
        `the emulator exited: ${readFileSync(log, "utf8").trimEnd().split("\n").slice(-5).join(" ")}`,
      );
  };
  /** Never act on an emulator someone else started on this port. */
  const owned = async () => {
    alive();
    if ((await shell("getprop ro.boot.qemu.avd_name")) !== avd)
      throw new Failed(`${serial} is not the emulator this run started`);
  };
  const booted = async () => {
    alive();
    return (
      (await shell("getprop sys.boot_completed")) === "1" &&
      (await shell("pm path android")) !== ""
    );
  };
  await until(420_000, "the emulator did not boot within 7 minutes", booted);
  await owned();
  await adb("root").catch(() => {});
  await until(
    60_000,
    "the emulator refused root: use a google_apis image",
    async () => {
      alive();
      return (await shell("id -u")) === "0";
    },
  );
  await until(120_000, "the emulator did not come back after root", booted);
  await owned();
  await shell("svc power stayon true");
  await shell("input keyevent KEYCODE_WAKEUP");
  await shell("wm dismiss-keyguard");
  for (const scale of [
    "window_animation",
    "transition_animation",
    "animator_duration",
  ])
    await shell(`settings put global ${scale}_scale 0`);
  const screen = async () => {
    await shell("uiautomator dump /data/local/tmp/tend-upgrade.xml");
    return adb("exec-out", "cat", "/data/local/tmp/tend-upgrade.xml");
  };
  return { adb, shell, owned, screen };
};
type Emulator = Awaited<ReturnType<typeof startEmulator>>;

/** A certificate only the test app will trust, since release APKs reject cleartext. */
const trustedCertificate = async (
  { adb, shell, owned }: Emulator,
  scratch: string,
): Promise<string> => {
  const tls = join(scratch, "tls");
  mkdirSync(tls);
  writeFileSync(
    join(tls, "leaf.cnf"),
    `[req]
distinguished_name = dn
prompt = no
[dn]
CN = 127.0.0.1
[server]
basicConstraints = critical,CA:FALSE
keyUsage = critical,digitalSignature,keyEncipherment
extendedKeyUsage = serverAuth
subjectAltName = IP:127.0.0.1
`,
  );
  await $`openssl req -x509 -newkey rsa:2048 -nodes -keyout key.pem -out leaf.pem -days 1 -sha256 -config leaf.cnf -extensions server`
    .cwd(tls)
    .quiet();
  const hash = (
    await $`openssl x509 -subject_hash_old -in leaf.pem -noout`.cwd(tls).text()
  ).trim();
  if (!/^[a-f0-9]{8}$/.test(hash))
    throw new Failed("the certificate made for this check has no hash");
  const folder = "/data/local/tmp/tend-local";
  await owned();
  await shell(`mkdir -p ${folder} && chmod 755 ${folder}`);
  await adb("push", join(tls, "leaf.pem"), `${folder}/${hash}.0`);
  await shell(
    `chmod 644 ${folder}/${hash}.0 && chcon -R u:object_r:system_file:s0 ${folder}`,
  );
  return tls;
};

/** The old app pairs with the old release's Home, and the upgraded one finds the current one. */
const homes = (
  oldSource: string,
  scratch: string,
  tls: string,
  closers: Closers,
) => {
  const folder = join(scratch, "peer");
  const log = join(scratch, "peer.log");
  const read = (name: string) => readFileSync(join(folder, name), "utf8");
  const start = async (step: "old" | "new") => {
    const from =
      step === "old" ? join(oldSource, "tooling/release") : import.meta.dir;
    const child = Bun.spawn(
      ["bun", join(from, "mobile-peer.ts"), folder, step, tls],
      { stdio: ["ignore", Bun.file(log), Bun.file(log)] },
    );
    const stop = async () => {
      child.kill();
      await child.exited;
    };
    closers.push(stop);
    const wrote = (name: string) => () => {
      if (child.exitCode !== null)
        throw new Failed("the pairing fixture stopped before the check ended");
      return isFull(join(folder, `${step}.${name}`));
    };
    await until(
      45_000,
      `the ${step} pairing fixture did not become ready`,
      wrote("ready"),
    );
    const connected = async () => {
      await until(
        75_000,
        `the ${step} app did not authenticate and open the board stream`,
        wrote("connected"),
      );
      if (step === "new" && read("old.connected") !== read("new.connected"))
        throw new Failed("the device identity changed");
      say(`the ${step} app authenticated and opened its board stream`);
    };
    return { stop, connected };
  };
  /** The fixture's own reports. A line with a link in it could hold the pairing code. */
  const reports = () =>
    existsSync(log)
      ? readFileSync(log, "utf8")
          .split("\n")
          .filter(
            (line) =>
              /^[0-9TZ:.-]+ (relay|phone): /.test(line) &&
              !line.includes("://"),
          )
          .slice(-30)
          .map((line) => line.slice(0, 300))
      : [];
  return { start, read, reports };
};

const upgrade = async (
  sdk: Sdk,
  asked: Asked,
  oldSource: string,
  { old, next }: { readonly old: string; readonly next: string },
  scratch: string,
  closers: Closers,
): Promise<void> => {
  const why = refusedApks(await apkAt(sdk, old), await apkAt(sdk, next), asked);
  if (why !== null) throw new Refused(why);
  const emulator = await startEmulator(sdk, scratch, closers);
  const { adb, shell, owned, screen } = emulator;
  const home = homes(
    oldSource,
    scratch,
    await trustedCertificate(emulator, scratch),
    closers,
  );

  const install = async (
    apk: string,
    release: Release,
    ...how: readonly string[]
  ): Promise<Installed> => {
    await owned();
    const answer = await adb("install", ...how, "--no-streaming", apk);
    if (!answer.includes("Success"))
      throw new Failed(`${release.version} did not install: ${answer}`);
    const now = await installed();
    if (now.version !== release.version || now.number !== release.number)
      throw new Failed(
        `the emulator holds ${now.version} (${now.number}), not ${release.version} (${release.number})`,
      );
    if (now.bytes !== hashOf(apk))
      throw new Failed(`the installed APK's bytes are not ${apk}`);
    return now;
  };
  const installed = async (): Promise<Installed> => {
    const dump = await shell(`dumpsys package ${PACKAGE}`);
    const field = (name: string) =>
      new RegExp(`^ *${name}=(.*)$`, "m").exec(dump)?.[1] ?? "";
    const user = await shell(`stat -c %u ${DATA}`);
    if (!/^\d+$/.test(user) || Number(user) < 10_000)
      throw new Failed(`${PACKAGE} has no data folder owned by its app user`);
    const at = await shell(`pm path ${PACKAGE}`);
    const apk = /^package:(\/data\/app\/[~\w./=+-]+\/base\.apk)$/.exec(at)?.[1];
    if (!apk)
      throw new Failed(`${PACKAGE} is not installed as one base APK: ${at}`);
    return {
      version: field("versionName"),
      number: field("versionCode").split(" ")[0]!,
      firstInstalled: field("firstInstallTime"),
      lastUpdated: field("lastUpdateTime"),
      user,
      dataFolder: await shell(`stat -c %i ${DATA}`),
      entries: (await shell(`ls -1 ${DATA}`))
        .split("\n")
        .filter((name) => !["", "cache", "code_cache"].includes(name)),
      bytes: (await shell(`sha256sum ${apk}`)).split(" ")[0]!,
    };
  };
  /** Open the app, let `shown` judge it, and require the same process in front throughout. */
  const launch = async (side: "old" | "new", shown: () => Promise<void>) => {
    await owned();
    const started = await shell(`am start -W -n ${PACKAGE}/${ACTIVITY}`);
    if (!started.includes("Status: ok"))
      throw new Failed(`the ${side} app did not start: ${started}`);
    const pid = await shell(`pidof ${PACKAGE}`);
    if (!/^\d+$/.test(pid)) throw new Failed(`the ${side} app is not running`);
    await owned();
    if (!(await shell(`cat /proc/${pid}/comm`)).endsWith("tend.window"))
      throw new Failed("the test app process changed");
    const mounts = (of: string) => shell(`readlink /proc/${of}/ns/mnt`);
    if ((await mounts(pid)) === (await mounts("1")))
      throw new Failed("expected a private mount namespace");
    await shell(
      `toybox nsenter -t ${pid} -m -- mount -o bind /data/local/tmp/tend-local /apex/com.android.conscrypt/cacerts`,
    );
    await shown();
    if (
      !/mCurrentFocus=.*dev\.tend\.window/.test(await shell("dumpsys window"))
    )
      throw new Failed(`the ${side} app is not the focused window`);
    if ((await shell(`pidof ${PACKAGE}`)) !== pid)
      throw new Failed(`the ${side} app restarted while its page showed`);
    say(`the ${side} app is in the foreground in process ${pid}`);
  };

  try {
    await install(old, asked.old);
    await launch("old", () =>
      until(120_000, "the old app never showed its pairing page", async () =>
        showsPairing(await screen()),
      ),
    );
    const oldHome = await home.start("old");
    const port = home.read("port").trim();
    await owned();
    await adb("reverse", `tcp:${port}`, `tcp:${port}`);
    await shell(
      `am start -W -a android.intent.action.VIEW -d '${home.read("link").trim()}' -n '${PACKAGE}/${ACTIVITY}'`,
    );
    let button: readonly [number, number] | null = null;
    await until(45_000, "the old app did not offer to pair", async () => {
      button = pairButton(await screen());
      return button !== null;
    });
    await shell(`input tap ${button![0]} ${button![1]}`);
    await oldHome.connected();
    // Let the app write down its pairing before it is stopped.
    await Bun.sleep(2000);

    const was = await installed();
    await shell(`am force-stop ${PACKAGE}`);
    await until(
      30_000,
      "the old app did not stop",
      async () => (await shell(`pidof ${PACKAGE} || true`)) === "",
    );
    await oldHome.stop();
    const now = await install(next, asked.next, "-r");
    const lost = lostIn(was, now);
    if (lost !== null) throw new Failed(lost);
    await launch("new", async () => {
      await (await home.start("new")).connected();
      const board = async () => {
        await owned();
        return showsBoard(await screen());
      };
      await until(60_000, `the upgraded app never displayed ${BOARD}`, board);
      await Bun.sleep(1000);
      if (!(await board()))
        throw new Failed(`${BOARD} disappeared after the first frame`);
      say(`the upgraded app kept ${BOARD} on screen`);
    });
  } catch (error) {
    for (const line of home.reports())
      console.error(`android-upgrade evidence: ${line}`);
    throw error;
  }
  say(
    `passed: ${asked.old.version} (${asked.old.number}) updated in place to ${asked.next.version} (${asked.next.number}) with its data, user and signature kept`,
  );
};

const hashOf = (path: string): string =>
  new Bun.CryptoHasher("sha256").update(readFileSync(path)).digest("hex");

/** One side's unsigned APK, with its checksum, in RUNNER_TEMP. */
const build = async (side: "old" | "new", asked: Asked): Promise<void> => {
  const here = process.cwd();
  const from = side === "old" ? needed("BASE_DIR") : here;
  const temp = needed("RUNNER_TEMP");
  if (side === "old") {
    const shared = join(here, ".cache/cargo");
    const cargo = join(from, ".cache/cargo");
    mkdirSync(shared, { recursive: true });
    mkdirSync(join(from, ".cache"), { recursive: true });
    if (!lstatSync(cargo, { throwIfNoEntry: false }))
      symlinkSync(shared, cargo);
  }
  await $`bun run build:page`.cwd(from);
  const builder = join(here, "tooling/release/build-apk.sh");
  await $`bash ${builder} ${side === "old" ? asked.old.number : asked.next.number}`.cwd(
    from,
  );
  const built = join(from, ".cache/tend/phone/android/unsigned.apk");
  if (!isFull(built)) throw new Failed(`the ${side} build left no APK`);
  const name = `android-${side}.apk`;
  cpSync(built, join(temp, name));
  writeFileSync(
    join(temp, `${name}.sha256`),
    `${hashOf(join(temp, name))}  ${name}\n`,
  );
};

/** Sign both with one key made for this check and thrown away with it. */
const signedAlike = async (
  sdk: Sdk,
  scratch: string,
  unsigned: { readonly old: string; readonly next: string },
) => {
  const key = join(scratch, "key.jks");
  await $`keytool -genkeypair -keystore ${key} -storepass disposable -keypass disposable -keyalg RSA -alias ci -dname ${"CN=Tend upgrade test"} -validity 1`.quiet();
  const sign = async (side: string, apk: string) => {
    const aligned = join(scratch, `${side}-aligned.apk`);
    const signed = join(scratch, `${side}.apk`);
    await $`${sdk.zipalign} -P 16 4 ${apk} ${aligned}`.quiet();
    await $`${sdk.apksigner} sign --ks ${key} --ks-pass pass:disposable --out ${signed} ${aligned}`.quiet();
    rmSync(aligned);
    return signed;
  };
  const [old, next] = await Promise.all([
    sign("old", unsigned.old),
    sign("new", unsigned.next),
  ]);
  return { old, next };
};

/** The published old APK, or the one signed for a first release, beside the release candidate. */
const releaseSigned = async (scratch: string, asked: Asked) => {
  const old = join(scratch, "old.apk");
  const name = `Tend-${asked.old.number}.apk`;
  if (needed("PUBLISHED") === "true")
    await $`curl --proto =https --proto-redir =https -fsSL --retry 3 ${`https://github.com/${needed("DISTRIBUTION")}/releases/download/v${asked.old.version}/${name}`} -o ${old}`;
  else cpSync(join(".cache/tend/phone/android", name), old);
  const next = join(
    needed("RUNNER_TEMP"),
    "phone-android",
    `Tend-${asked.next.number}.apk`,
  );
  for (const [apk, { version, number }] of [
    [old, asked.old],
    [next, asked.next],
  ] as const)
    await $`bash tooling/release/verify-apk.sh ${apk} ${version} ${number}`;
  return { old, next };
};

const USAGE =
  "usage: bun tooling/release/android-upgrade.ts build old|new, rehearse-apks <old apk> <new apk>, or signed";

const main = async (words: readonly string[], closers: Closers) => {
  const asked: Asked = {
    old: { version: needed("CURRENT"), number: needed("OLD_NUMBER") },
    next: { version: needed("VERSION"), number: needed("BUILD_NUMBER") },
  };
  const why = refusedRequest(asked);
  if (why !== null) throw new Refused(why);
  const [verb, first, second] = words;
  if (verb === "build" && words.length === 2)
    if (first === "old" || first === "new") return build(first, asked);
  const isSigned = verb === "signed" && words.length === 1;
  if (!isSigned && !(verb === "rehearse-apks" && words.length === 3))
    throw new Refused(USAGE);
  if (!isSigned)
    for (const apk of [first!, second!])
      if (!isFull(apk)) throw new Refused(`${apk} is not an APK file`);
  const oldSource = needed("BASE_DIR");
  if (
    !isAbsolute(oldSource) ||
    !existsSync(join(oldSource, "tooling/release/mobile-peer.ts"))
  )
    throw new Refused(
      `BASE_DIR must name the absolute source folder of ${asked.old.version}, whose Home the old app pairs with`,
    );
  const sdk = sdkTools();
  const scratch = await mkdtemp(
    join(needed("RUNNER_TEMP"), "tend-android-upgrade-"),
  );
  closers.push(() => rm(scratch, { recursive: true, force: true }));
  const apks = isSigned
    ? await releaseSigned(scratch, asked)
    : await signedAlike(sdk, scratch, { old: first!, next: second! });
  await upgrade(sdk, asked, oldSource, apks, scratch, closers);
};

if (import.meta.main) {
  process.umask(0o077);
  const closers: Closers = [];
  const stopped = Promise.withResolvers<never>();
  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.once(signal, () =>
      stopped.reject(new Failed(`stopped by ${signal}`)),
    );
  let code = 0;
  try {
    await Promise.race([main(process.argv.slice(2), closers), stopped.promise]);
  } catch (error) {
    code = error instanceof Refused ? 2 : 1;
    console.error(
      `android-upgrade ${code === 2 ? "refused" : "failed"}: ${wordsIn(error)}`,
    );
  }
  for (const close of closers.reverse())
    try {
      await close();
    } catch (error) {
      console.error(`android-upgrade: clean-up: ${wordsIn(error)}`);
      code ||= 1;
    }
  process.exit(code);
}
