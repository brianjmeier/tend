import { macDriver } from "./mac-driver";
import {
  candidateTag,
  candidateIdOf,
} from "../../../packages/protocol/src/index";
import { daemonPlace, VERSION_PIN } from "../../../packages/world/src/install";
import {
  handedOn,
  outputWords,
  succeeded,
  type Command,
  type Files,
  type Output,
} from "../../../packages/world/src/index";
import {
  archiveName,
  filesUnder,
  MANIFEST,
  PROGRAM,
  RUNTIME,
  shippedOf,
  type Archive,
  type Manifest,
  type PackWorld,
  type TargetFolder,
} from "./index";

export const BUILT_PAGE = ".cache/tend/page";

export const SHELL = "native/shell";

export const WINDOW = "tend-window";

export const PLACE = "place.json";

export const BUILD_FILE = "build.json";

export const SHIPS = "ships";

export type Updates =
  | { readonly kind: "local" }
  | {
      readonly kind: "release";
      readonly feed: string;
      readonly publicKey: string;
    };

const CARGO_OUT = ".cache/cargo";

const MAC_ICON = "native/shell/icons/icon.icns";

/** The sheet each palette wears over the desktop, as apps/app/src/face/sprite.tsx has it. */
export const FACES = {
  "role-1": "sage",
  "role-2": "lavender",
  "role-3": "ochre",
  "role-4": "rose",
  "role-5": "teal",
  "role-6": "indigo",
  home: "blue",
} as const;

const LINUX_ICON = "native/shell/icons/icon.png";

const MAC: TargetFolder = "macos-arm64";
const MAC_MINIMUM = "14.0";

const LINUX: TargetFolder = "linux-x64";

const MAC_SHIPS: readonly TargetFolder[] = [MAC, LINUX];

const HANDED_ON = [
  "PATH",
  "HOME",
  "TMPDIR",
  "CARGO_HOME",
  "CARGO_BUILD_JOBS",
  "CARGO_INCREMENTAL",
  "CARGO_PROFILE_RELEASE_DEBUG",
  "RUSTUP_HOME",
  "PKG_CONFIG_PATH",
  "LD_LIBRARY_PATH",
  "CC",
  "CXX",
  "AR",
  "NIX_CFLAGS_COMPILE",
  "NIX_LDFLAGS",
  "NIX_CC",
  "NIX_SSL_CERT_FILE",
  "SSL_CERT_FILE",
  "OPENSSL_DIR",
  "OPENSSL_LIB_DIR",
  "OPENSSL_INCLUDE_DIR",
] as const;

export type Conf = { readonly name: string; readonly identifier: string };

export type AppAsked = {
  readonly repo: string;
  readonly target: TargetFolder;
  readonly cargo: string | null;
  readonly codesign: string;
  readonly windowBuilt?: Output;
};

export type Packing = AppAsked & {
  readonly updates: Updates;
};

export type Built = {
  readonly at: string;
  readonly manifest: Manifest;
  readonly failed: readonly { readonly folder: string }[];
};

export type AppPacked =
  | {
      readonly kind: "packed";
      readonly app: string;
      readonly manifest: Manifest;
    }
  | { readonly kind: "refused"; readonly why: string };

type EnvPairs = readonly (readonly [string, string])[];

export type AppBundle = {
  readonly bundleName: (conf: Conf) => string;
  readonly missingReason: (built: Built, conf: Conf) => string | null;
  readonly populate: (
    world: PackWorld,
    built: Built,
    asked: Packing,
    conf: Conf,
    app: string,
    env: EnvPairs,
  ) => Promise<string | null>;
};

export const appName = (conf: Conf): string => `${conf.name}.app`;

export const appBundleName = (conf: Conf, target: TargetFolder): string =>
  bundleFor(target).bundleName(conf);

const decoder = new TextDecoder();

const encoded = (text: string): Uint8Array => new TextEncoder().encode(text);

const wordsOf = (output: Output): string =>
  outputWords(output).split("\n").slice(-12).join("\n");

const textOf = (value: unknown): string | null =>
  typeof value === "string" && value !== "" ? value : null;

export const confOf = async (
  files: Pick<Files, "read">,
  repo: string,
): Promise<Conf | string> => {
  const path = `${repo}/${SHELL}/tauri.conf.json`;
  const read = await files.read(path).then(
    (bytes) => decoder.decode(bytes),
    (error: unknown) => `${path} could not be read: ${String(error)}`,
  );
  try {
    const conf = JSON.parse(read) as {
      readonly productName?: unknown;
      readonly identifier?: unknown;
    };
    const name = textOf(conf.productName);
    const identifier = textOf(conf.identifier);
    if (name === null || identifier === null)
      return `${path} names no productName and identifier`;
    return { name, identifier };
  } catch {
    return read.startsWith(path) ? read : `${path} is not JSON`;
  }
};

const escaped = (text: string): string =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

export const BUILD_KEY = "TendBuild";

export const infoPlist = (conf: Conf, build: string): string => {
  const version = VERSION_PIN;
  const keys: readonly (readonly [string, string])[] = [
    ["CFBundleDevelopmentRegion", "en"],
    ["CFBundleDisplayName", conf.name],
    ["CFBundleExecutable", WINDOW],
    ["CFBundleIconFile", "icon.icns"],
    ["CFBundleIdentifier", conf.identifier],
    ["CFBundleInfoDictionaryVersion", "6.0"],
    ["CFBundleName", conf.name],
    ["CFBundlePackageType", "APPL"],
    ["CFBundleShortVersionString", version],
    ["CFBundleVersion", version],
    ["LSApplicationCategoryType", "public.app-category.developer-tools"],
    ["LSMinimumSystemVersion", MAC_MINIMUM],
    [
      "NSMicrophoneUsageDescription",
      'Tend listens on this Mac for "hey Tendy" and for what you say to Home.',
    ],
    [
      "NSSpeechRecognitionUsageDescription",
      "Tend turns what you say to Home into text on this Mac, without sending the audio anywhere.",
    ],
    [BUILD_KEY, build],
  ];
  const lines = keys.map(
    ([key, value]) =>
      `  <key>${key}</key>\n  <string>${escaped(value)}</string>`,
  );
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${lines.join("\n")}
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
`;
};

export const buildDocument = (conf: Conf, build: string): string =>
  `${JSON.stringify({ name: conf.name, identifier: conf.identifier, version: VERSION_PIN, build }, null, 2)}\n`;

export const plistValue = (plist: string, key: string): string | null => {
  const found = new RegExp(
    `<key>${key}</key>\\s*<string>([^<]*)</string>`,
  ).exec(plist);
  return found === null
    ? null
    : found[1]!
        .replaceAll("&quot;", '"')
        .replaceAll("&gt;", ">")
        .replaceAll("&lt;", "<")
        .replaceAll("&amp;", "&");
};

export const appPlistValue = async (
  files: Pick<Files, "read">,
  app: string,
  key: string,
): Promise<string | null> => {
  const plist = await files.read(`${app}/Contents/Info.plist`).then(
    (bytes) => decoder.decode(bytes),
    () => null,
  );
  return plist === null ? null : plistValue(plist, key);
};

export type BuildMetadata = {
  readonly name: string;
  readonly identifier: string;
  readonly version: string;
  readonly build: string;
};

export const appBuildMetadata = async (
  files: Pick<Files, "read">,
  app: string,
): Promise<BuildMetadata | null> => {
  const raw = await files.read(`${app}/share/tend/${BUILD_FILE}`).then(
    (bytes) => decoder.decode(bytes),
    () => null,
  );
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const name = textOf(parsed.name);
    const identifier = textOf(parsed.identifier);
    const version = textOf(parsed.version);
    const build = textOf(parsed.build);
    if (
      name === null ||
      identifier === null ||
      version === null ||
      build === null
    )
      return null;
    return { name, identifier, version, build };
  } catch {
    return null;
  }
};

export const releaseOverlay = (feed: string, publicKey: string): string =>
  JSON.stringify({
    plugins: {
      updater: {
        pubkey: publicKey,
        endpoints: [feed],
        dangerousInsecureTransportProtocol: false,
      },
    },
  });

const overlaid = (updates: Updates): EnvPairs =>
  updates.kind === "release"
    ? [["TAURI_CONFIG", releaseOverlay(updates.feed, updates.publicKey)]]
    : [];

export const windowBuild = (
  repo: string,
  cargo: string,
  env: EnvPairs,
  updates: Updates,
): Command => ({
  program: cargo,
  args: [
    "build",
    "--release",
    "--locked",
    "--manifest-path",
    `${repo}/${SHELL}/Cargo.toml`,
    "--target-dir",
    `${repo}/${CARGO_OUT}`,
  ],
  cwd: repo,
  env: [...env, ...overlaid(updates)],
  stdin: new Uint8Array(),
});

/** macOS has it since 14.4, so the helper has to start without it. */
const NEWER_FRAMEWORK = "LightweightCodeRequirements";

const computerAt = (contents: string): string =>
  `${contents}/MacOS/tend-computer`;

const computerBuild = (
  repo: string,
  contents: string,
  env: EnvPairs,
): Command => ({
  program: "/usr/bin/swiftc",
  args: [
    "-parse-as-library",
    "-target",
    `arm64-apple-macosx${MAC_MINIMUM}`,
    "-O",
    `${repo}/native/computer/Computer.swift`,
    `${repo}/native/computer/Panels.swift`,
    `${repo}/native/computer/Acting.swift`,
    `${repo}/native/computer/Bar.swift`,
    `${repo}/native/computer/Main.swift`,
    "-Xlinker",
    "-weak_framework",
    "-Xlinker",
    NEWER_FRAMEWORK,
    "-o",
    computerAt(contents),
  ],
  cwd: repo,
  env,
  stdin: new Uint8Array(),
});

/** Why a built helper would not start on the oldest macOS Tend runs on, or null. */
const helperStopped = (read: Output): string | null => {
  if (!succeeded(read)) return wordsOf(read);
  const loads = new TextDecoder().decode(read.stdout).split("Load command ");
  const oldest = loads
    .find((one) => one.includes("cmd LC_BUILD_VERSION"))
    ?.match(/minos (\S+)/)?.[1];
  if (oldest === undefined) return "it does not say which macOS it needs";
  if (oldest !== MAC_MINIMUM) return `it was built for macOS ${oldest}`;
  return loads.some(
    (one) =>
      one.includes(`/${NEWER_FRAMEWORK}.framework/`) &&
      one.includes("cmd LC_LOAD_WEAK_DYLIB"),
  )
    ? null
    : `it cannot start without ${NEWER_FRAMEWORK}`;
};

const builtWindow = (asked: Packing): string =>
  `${asked.repo}/${CARGO_OUT}/release/${WINDOW}`;

const signing = (
  codesign: string,
  app: string,
  args: readonly string[],
  env: readonly (readonly [string, string])[],
): Command => ({
  program: codesign,
  args: [...args, app],
  cwd: "/",
  env,
  stdin: new Uint8Array(),
});

export const SIGN = ["--force", "--deep", "--sign", "-"] as const;

export const VERIFY = ["--verify", "--deep", "--strict"] as const;

const refused = (why: string): AppPacked => ({ kind: "refused", why });

export const shipsFrom = (updates: Updates, build: string): string | null => {
  const cut = candidateIdOf(build);
  if (updates.kind === "local" || cut === null) return null;
  const latest = "/latest/download/latest.json";
  if (updates.feed.endsWith(latest))
    return `${updates.feed.slice(0, -latest.length)}/download/${candidateTag(cut.commit)}`;
  const slash = updates.feed.lastIndexOf("/");
  return slash > 0 ? updates.feed.slice(0, slash) : null;
};

const shipArchives = async (
  files: Files,
  at: string,
  dest: string,
  build: Manifest["build"],
  archives: readonly Archive[],
  from: string | null,
): Promise<void> => {
  const listed: Archive[] = archives.map((archive) => ({
    ...archive,
    path: archiveName(archive.system),
  }));
  if (from === null)
    for (const archive of archives)
      await files.writeAtomic(
        `${dest}/${archiveName(archive.system)}`,
        await files.read(`${at}/${archive.path}`),
      );
  const ships: Manifest = {
    build,
    files: [],
    from,
    archives: listed,
    ...(from === null ? {} : { nativePeers: true }),
  };
  await files.writeAtomic(
    `${dest}/${MANIFEST}`,
    encoded(`${JSON.stringify(ships, null, 2)}\n`),
  );
};

const FILES_AT_ONCE = 16;

const inBatches = async <T, R>(
  items: readonly T[],
  run: (item: T) => Promise<R>,
): Promise<R[]> => {
  const results: R[] = [];
  for (let start = 0; start < items.length; start += FILES_AT_ONCE) {
    const batch = items.slice(start, start + FILES_AT_ONCE);
    results.push(...(await Promise.all(batch.map(run))));
  }
  return results;
};

const copyCode = async (
  files: Files,
  at: string,
  dest: string,
  manifest: Manifest,
): Promise<void> => {
  await inBatches(
    manifest.files.filter((file) => file.path.startsWith("code/")),
    async ({ path }) =>
      files.writeAtomic(`${dest}/${path}`, await files.read(`${at}/${path}`)),
  );
};

export const installDaemon = async (
  files: Files,
  at: string,
  bin: string,
  target: TargetFolder,
  kind: Updates["kind"],
) => {
  const portable = await files.read(`${at}/${target}/${PROGRAM}`);
  if (kind === "release")
    await files.writeProgram(`${bin}/${RUNTIME}`, portable);
  await files.writeProgram(
    `${bin}/${PROGRAM}`,
    kind === "release" ? await files.read(`${at}/native/${PROGRAM}`) : portable,
  );
};

const macBundle: AppBundle = {
  bundleName: appName,
  missingReason: (built, conf) => {
    const isBuilt = (system: TargetFolder): boolean =>
      !built.failed.some((failed) => failed.folder === system) &&
      built.manifest.archives.some((archive) => archive.system === system);
    const missing = MAC_SHIPS.filter((system) => !isBuilt(system));
    if (missing.length === 0) return null;
    return `${appName(conf)} holds the Mac's ${PROGRAM} and the archives for ${MAC_SHIPS.join(" and ")}, and ${missing.join(" and ")} was not built.`;
  },
  populate: async (
    { files, processes },
    { at, manifest },
    asked,
    conf,
    app,
    env,
  ) => {
    const contents = `${app}/Contents`;
    await files.writeProgram(
      `${contents}/MacOS/${WINDOW}`,
      await files.read(builtWindow(asked)),
    );
    const [computer, driver] = await Promise.all([
      processes.run(computerBuild(asked.repo, contents, env), null),
      macDriver({ files, processes }, asked.repo, contents, env),
      files.writeAtomic(
        `${contents}/Info.plist`,
        encoded(infoPlist(conf, manifest.build)),
      ),
      installDaemon(files, at, `${contents}/MacOS`, MAC, asked.updates.kind),
      files
        .read(`${asked.repo}/${MAC_ICON}`)
        .then((bytes) =>
          files.writeAtomic(`${contents}/Resources/icon.icns`, bytes),
        ),
      ...Object.entries(FACES).map(async ([palette, colour]) =>
        files.writeAtomic(
          `${contents}/Resources/faces/${palette}.webp`,
          await files.read(
            `${asked.repo}/native/computer/acting/tendy-${colour}.webp`,
          ),
        ),
      ),
      files.writeAtomic(
        `${contents}/Resources/${PLACE}`,
        encoded(`${JSON.stringify(daemonPlace("macos"), null, 2)}\n`),
      ),
      copyCode(files, at, `${contents}/Resources`, manifest),
      shipArchives(
        files,
        at,
        `${contents}/Resources/${SHIPS}`,
        manifest.build,
        manifest.archives,
        shipsFrom(asked.updates, manifest.build),
      ),
    ]);
    if (!succeeded(computer))
      return `The Mac computer use helper did not build: ${wordsOf(computer)}`;
    const stopped = helperStopped(
      await processes.run(
        {
          program: "/usr/bin/otool",
          args: ["-l", computerAt(contents)],
          cwd: "/",
          env,
          stdin: new Uint8Array(),
        },
        null,
      ),
    );
    if (stopped !== null)
      return `The Mac computer use helper would not start on macOS ${MAC_MINIMUM}: ${stopped}`;
    if (driver !== null) return driver;
    const signed = await processes.run(
      signing(asked.codesign, app, SIGN, env),
      null,
    );
    if (!succeeded(signed))
      return `${appName(conf)} was not signed: ${wordsOf(signed)}`;
    const verified = await processes.run(
      signing(asked.codesign, app, VERIFY, env),
      null,
    );
    if (!succeeded(verified))
      return `${appName(conf)} was signed, and codesign --verify --deep --strict refused it: ${wordsOf(verified)}`;
    return null;
  },
};

const linuxBundle = (
  target: Exclude<TargetFolder, "macos-arm64">,
): AppBundle => ({
  bundleName: (conf) => conf.name,
  missingReason: (built, conf) => {
    const failed = built.failed.some((entry) => entry.folder === target);
    const hasDaemon = built.manifest.files.some(
      (file) => file.path === `${target}/${PROGRAM}`,
    );
    if (!failed && hasDaemon) return null;
    return `${conf.name} holds ${target}'s ${PROGRAM}, and ${target} was not built.`;
  },
  populate: async ({ files }, { at, manifest }, asked, conf, app) => {
    const share = `${app}/share/tend`;
    await files.writeProgram(
      `${app}/bin/${WINDOW}`,
      await files.read(builtWindow(asked)),
    );
    await installDaemon(files, at, `${app}/bin`, target, asked.updates.kind);
    await files.writeAtomic(
      `${share}/${BUILD_FILE}`,
      encoded(buildDocument(conf, manifest.build)),
    );
    await files.writeAtomic(
      `${share}/${PLACE}`,
      encoded(`${JSON.stringify(daemonPlace("other"), null, 2)}\n`),
    );
    await files.writeAtomic(
      `${share}/icon.png`,
      await files.read(`${asked.repo}/${LINUX_ICON}`),
    );
    await copyCode(files, at, share, manifest);
    if (manifest.archives.length > 0)
      await shipArchives(
        files,
        at,
        `${share}/${SHIPS}`,
        manifest.build,
        manifest.archives,
        shipsFrom(asked.updates, manifest.build),
      );
    return null;
  },
});

const BUNDLES: Readonly<Record<TargetFolder, AppBundle>> = {
  "macos-arm64": macBundle,
  "linux-x64": linuxBundle("linux-x64"),
  "linux-arm64": linuxBundle("linux-arm64"),
};

export const bundleFor = (target: TargetFolder): AppBundle => BUNDLES[target];

export const packAppWith = async (
  world: PackWorld,
  built: Built,
  asked: Packing,
  bundle: AppBundle,
): Promise<AppPacked> => {
  const conf = await confOf(world.files, asked.repo);
  if (typeof conf === "string") return refused(conf);
  if (
    (await world.files.kind(`${asked.repo}/${BUILT_PAGE}/index.html`)).kind !==
    "file"
  )
    return refused(
      `The page is not built at ${asked.repo}/${BUILT_PAGE}: run bun run build:page, or bun run build, which runs it first.`,
    );
  if (asked.cargo === null)
    return refused(
      `No Rust toolchain: cargo is not on the PATH, and the window of ${conf.name} is built with it.`,
    );
  if (
    asked.updates.kind === "release" &&
    !asked.updates.feed.startsWith("https://")
  )
    return refused(
      `A released ${conf.name} checks for updates over HTTPS, and ${asked.updates.feed} is not.`,
    );
  const missing = bundle.missingReason(built, conf);
  if (missing !== null) return refused(missing);
  const env = handedOn(world.env, HANDED_ON);
  const window =
    asked.windowBuilt ??
    (await world.processes.run(
      windowBuild(asked.repo, asked.cargo, env, asked.updates),
      null,
    ));
  if (!succeeded(window))
    return refused(
      `The window of ${conf.name} did not build: ${wordsOf(window)}`,
    );
  const { at, manifest } = built;
  const app = `${at}/${bundle.bundleName(conf)}`;
  await world.files.remove(app);
  const populated = await bundle.populate(world, built, asked, conf, app, env);
  if (populated !== null) return refused(populated);
  const held = await inBatches(
    await filesUnder(world.files, app, () => true),
    (path) => shippedOf(world.files, at, path),
  );
  const listed: Manifest = {
    ...manifest,
    files: [...manifest.files, ...held].sort((one, other) =>
      one.path.localeCompare(other.path),
    ),
  };
  await world.files.writeAtomic(
    `${at}/${MANIFEST}`,
    encoded(`${JSON.stringify(listed, null, 2)}\n`),
  );
  return { kind: "packed", app, manifest: listed };
};

export const startWindowBuild = async (
  world: PackWorld,
  repo: string,
  cargo: string | null,
  updates: Updates,
): Promise<Output | undefined> => {
  if (cargo === null) return undefined;
  if (updates.kind === "release" && !updates.feed.startsWith("https://"))
    return undefined;
  if (
    (await world.files.kind(`${repo}/${BUILT_PAGE}/index.html`)).kind !== "file"
  )
    return undefined;
  const env = handedOn(world.env, HANDED_ON);
  return world.processes.run(windowBuild(repo, cargo, env, updates), null);
};

export const packAppFor = (
  world: PackWorld,
  built: Built,
  asked: Packing,
): Promise<AppPacked> =>
  packAppWith(world, built, asked, bundleFor(asked.target));

export const packApp = (
  world: PackWorld,
  built: Built,
  asked: AppAsked,
): Promise<AppPacked> =>
  packAppFor(world, built, { ...asked, updates: { kind: "local" } });
