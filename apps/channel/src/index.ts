import {
  BuildId,
  manifestOf,
  notesOf,
  POKE_PATH,
  POKE_SOCKET,
  pokeHeard,
  versionOfBuild,
  type PokeHeard,
  type UpdateManifest,
} from "../../../packages/protocol/src/index";
import {
  folderOf,
  nameOf,
  nowAt,
  outputWords,
  sleep,
  succeeded,
  thrownWords,
  type Clock,
  type CommitId,
  type Files,
  type Http,
  type Output,
  type Processes,
} from "../../../packages/world/src/index";
import {
  appName,
  confOf,
  packAppFor,
  SHELL,
  startWindowBuild,
  type Updates,
} from "../../pack/src/app";
import { sourceDigest } from "../../pack/src/digest";
import {
  built,
  builtRelease,
  planOf,
  type PackWorld,
} from "../../pack/src/index";
import { daemonPlace } from "../../../packages/world/src/install";
import { place, type Machine, type Say } from "../../install/src/index";
import { minisignPublicKey, verifyMinisign } from "./minisign";
import {
  PINS,
  pinnedIn,
  releaseSubject,
  releaseTag,
  releaseVersion,
  repinned,
} from "./pins";
import {
  landedFor,
  landedPath,
  receiptOf,
  receiptPath,
  selectedGroups,
  TEST_GROUPS,
  type Receipt,
  type TestMode,
} from "./tests";

export type Pairs = readonly (readonly [string, string])[];

export type ChannelWorld = {
  readonly files: Files;
  readonly processes: Processes;
  readonly http: Http;
  readonly clock: Clock;
};

export type ChannelTools = {
  readonly launchctl: string;
  readonly pgrep: string;
  readonly ditto: string;
  readonly osascript: string;
  readonly tauri: string;
  readonly tar: string;
  readonly tarFlags: readonly string[];
};

export type Channel = {
  readonly repo: string;
  readonly applications: string;
  readonly machine: Machine;
  readonly tools: ChannelTools;
  readonly bun: string;
  readonly bunVersion: string;
  readonly env: Pairs;
};

export type Built =
  | { readonly kind: "built"; readonly build: BuildId; readonly app: string }
  | { readonly kind: "refused"; readonly why: string };

export type Build = () => Promise<Built>;

export type Made =
  | {
      readonly kind: "made";
      readonly build: BuildId;
      readonly commit: CommitId;
      readonly app: string;
      readonly failed: readonly string[];
    }
  | { readonly kind: "refused"; readonly why: string };

export type Making = {
  readonly repo: string;
  readonly bun: string;
  readonly env: Pairs;
  readonly cargo: string | null;
  readonly codesign: string;
};

export const madeApp = async (
  world: PackWorld,
  making: Making,
  updates: Updates,
): Promise<Made> => {
  const page = await world.processes.run(
    {
      program: making.bun,
      args: ["run", "build:page"],
      cwd: making.repo,
      env: making.env,
      stdin: new Uint8Array(),
    },
    null,
  );
  if (!succeeded(page))
    return {
      kind: "refused",
      why: `the page did not build: ${outputWords(page).split("\n").slice(-12).join("\n")}`,
    };
  const planned = await planOf(world, {
    repo: making.repo,
    out: `${making.repo}/${BUILDS}`,
    bun: making.bun,
    dirty: false,
  });
  if (planned.kind === "refused") return planned;
  const [packed, windowBuilt] = await Promise.all([
    (updates.kind === "release" ? builtRelease : built)(world, planned.plan),
    startWindowBuild(world, making.repo, making.cargo, updates),
  ]);
  if (packed.kind === "refused") return packed;
  const app = await packAppFor(world, packed, {
    repo: making.repo,
    target: "macos-arm64",
    cargo: making.cargo,
    codesign: making.codesign,
    updates,
    windowBuilt,
  });
  if (app.kind === "refused") return app;
  return {
    kind: "made",
    build: app.manifest.build,
    commit: planned.plan.commit,
    app: app.app,
    failed: packed.failed.map((failed) => failed.folder),
  };
};

export type Started =
  | { readonly kind: "started"; readonly version: string; readonly log: string }
  | { readonly kind: "refused"; readonly why: string };

export type Published = { readonly installed: boolean; readonly line: string };

export const MINIMUM_BUN_VERSION = "1.5.0";

export const LOCAL_UPDATES_LABEL = "dev.tend.local-updates";

export const LOCAL_UPDATES_HOSTNAME = "127.0.0.1";

export const LOCAL_UPDATES_PORT = 5197;

export const LOCAL_UPDATES_ORIGIN = `http://${LOCAL_UPDATES_HOSTNAME}:${LOCAL_UPDATES_PORT}`;

export const MANIFEST_NAME = "latest.json";

export const UPDATES = ".cache/tend/updates";

export const INSTALL_LOGS = ".cache/tend/install";

export const SERVER_LOG = ".cache/tend/local-updates.log";

export const STAGE = ".cache/tend/publish";

export const BUILDS = ".cache/tend/build";

export const CHANNEL_MAIN = "apps/channel/src/main.ts";

export const SIGNING_VARIABLES = [
  "TAURI_SIGNING_PRIVATE_KEY",
  "TAURI_SIGNING_PRIVATE_KEY_PASSWORD",
] as const;

const PUSH_ATTEMPTS = 5;

const REFUSED_AS_BEHIND =
  /\[rejected\][^\n]*\((non-fast-forward|fetch first)\)/;

const BOOTOUT_POLLS = 50;

const BOOTOUT_POLL_MS = 100;

const decoder = new TextDecoder();

const encoded = (text: string): Uint8Array => new TextEncoder().encode(text);

const textOf = (bytes: Uint8Array): string => decoder.decode(bytes).trim();

const lines = (text: string): string[] =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");

export const updaterAsset = (version: string): string =>
  `Tend-${version}-macos-arm64.app.tar.gz`;

export const CHECK_SENTENCES: Record<PokeHeard, string> = {
  checking: "Tend is checking for it now.",
  "already-checking":
    "Tend was already checking; it sees this build on its next check, within ten minutes.",
  "not-running":
    "Tend is not running; it checks when it starts and every ten minutes after.",
  "not-asked":
    "Tend did not take the request to check; it sees this build on its next check, within ten minutes.",
};

const releaseOf = (version: string): string => version.split(/[-+]/)[0]!;

type Context = { readonly world: ChannelWorld; readonly channel: Channel };

const ran = (
  context: Context,
  program: string,
  args: readonly string[],
  env: Pairs,
): Promise<Output> =>
  context.world.processes.run(
    { program, args, cwd: context.channel.repo, env, stdin: new Uint8Array() },
    null,
  );

const git = (context: Context, args: readonly string[]): Promise<Output> =>
  ran(context, "git", args, context.channel.env);

export class Refusal extends Error {}

export const gitText = async (
  context: Context,
  args: readonly string[],
): Promise<string> => {
  const output = await git(context, args);
  if (!succeeded(output))
    throw new Refusal(
      `git ${args.join(" ")} failed in ${context.channel.repo}: ${outputWords(output)}`,
    );
  return textOf(output.stdout);
};

export const testMode = (args: readonly string[]): TestMode | string => {
  const unknown = args.filter(
    (arg) => arg !== "--full" && arg !== "--untested",
  );
  if (
    unknown.length > 0 ||
    (args.includes("--full") && args.includes("--untested"))
  )
    return "usage: bun run install:local [--full | --untested], or bun run install:local remove";
  if (args.includes("--full")) return "full";
  return args.includes("--untested") ? "untested" : "changed";
};

export const mainCheckout = async (context: Context): Promise<string> => {
  const common = await gitText(context, [
    "rev-parse",
    "--path-format=absolute",
    "--git-common-dir",
  ]);
  return folderOf(common);
};

type Tracked = {
  readonly branch: string;
  readonly upstream: string;
  readonly remoteBranch: string;
};

const tracked = async (context: Context): Promise<Tracked> => {
  const branch = await gitText(context, ["rev-parse", "--abbrev-ref", "HEAD"]);
  const upstream = await git(context, [
    "rev-parse",
    "--abbrev-ref",
    "--symbolic-full-name",
    "@{upstream}",
  ]);
  const name = textOf(upstream.stdout);
  if (!succeeded(upstream) || !name.startsWith("origin/"))
    throw new Refusal(
      `install:local publishes a branch that tracks one on origin, and ${branch} tracks none; push it with git push -u origin ${branch} first`,
    );
  return { branch, upstream: name, remoteBranch: name.slice("origin/".length) };
};

export const guards = async (context: Context): Promise<Tracked> => {
  const { channel, world } = context;
  const machine = `${channel.machine.platform}-${channel.machine.arch}`;
  if (machine !== "darwin-arm64")
    throw new Refusal(
      `install:local publishes darwin-aarch64 only, and this is ${machine}`,
    );
  if (Bun.semver.order(releaseOf(channel.bunVersion), MINIMUM_BUN_VERSION) < 0)
    throw new Refusal(
      `${channel.bun} is bun ${channel.bunVersion}, older than ${MINIMUM_BUN_VERSION}; put a newer bun first on PATH, e.g. PATH="/opt/homebrew/bin:$PATH"`,
    );
  const modules = `${channel.repo}/node_modules`;
  if (await world.files.isSymlink(modules))
    throw new Refusal(
      `${modules} is a link into another checkout, and bun install would change that checkout's dependencies; run bun install in ${channel.repo} first`,
    );
  if (
    (await gitText(context, [
      "status",
      "--porcelain",
      "--untracked-files=no",
    ])) !== ""
  )
    throw new Refusal(
      `${channel.repo} has uncommitted changes to tracked files; commit or stash them first`,
    );
  const branch = await tracked(context);
  await gitText(context, ["fetch", "--quiet", "origin"]);
  const behind = Number(
    await gitText(context, ["rev-list", "--count", `HEAD..${branch.upstream}`]),
  );
  if (behind > 0)
    throw new Refusal(
      `${branch.branch} is ${behind} commits behind ${branch.upstream}; pull first`,
    );
  return branch;
};

const readText = async (files: Files, path: string): Promise<string | null> =>
  files.read(path).then(
    (bytes) => decoder.decode(bytes),
    () => null,
  );

export const isSigning = (name: string): boolean =>
  SIGNING_VARIABLES.some((one) => one === name);

export const signingIn = (env: Pairs): Pairs | null => {
  const named = new Map(env);
  const key = named.get(SIGNING_VARIABLES[0]);
  const password = named.get(SIGNING_VARIABLES[1]);
  if (
    key === undefined ||
    key === "" ||
    password === undefined ||
    password === ""
  )
    return null;
  return [
    [SIGNING_VARIABLES[0], key],
    [SIGNING_VARIABLES[1], password],
  ];
};

const signingKey = (home: string): string => `${home}/.tauri/tend.key`;

export const holdsSigningKey = async (
  files: Files,
  home: string,
  env: Pairs,
): Promise<boolean> =>
  signingIn(env) !== null ||
  (await files.kind(signingKey(home))).kind !== "missing";

export const signingOf = async (
  files: Files,
  home: string,
  env: Pairs,
): Promise<Pairs> => {
  const given = signingIn(env);
  if (given !== null) return given;
  const read = async (path: string): Promise<string> => {
    const text = await readText(files, path);
    if (text === null)
      throw new Refusal(
        `${path} is missing; install:local signs the update with it`,
      );
    return text;
  };
  return [
    [SIGNING_VARIABLES[0], await read(signingKey(home))],
    [
      SIGNING_VARIABLES[1],
      (await read(`${signingKey(home)}.password`)).replace(/\r?\n$/, ""),
    ],
  ];
};

const publishedManifest = (
  files: Files,
  folder: string,
): Promise<UpdateManifest | null> =>
  files.read(`${folder}/${MANIFEST_NAME}`).then(manifestOf, () => null);

export const bumpVersion = async (
  context: Context,
  version: string,
): Promise<void> => {
  const { files } = context.world;
  const bumped: { readonly path: string; readonly text: string }[] = [];
  for (const pin of PINS) {
    const path = `${context.channel.repo}/${pin.path}`;
    const text = await readText(files, path);
    const next = text === null ? null : repinned(pin, text, version);
    if (next === null)
      throw new Refusal(
        `${pin.path} has no version pin to bump; nothing was changed`,
      );
    bumped.push({ path, text: next });
  }
  for (const { path, text } of bumped)
    await files.writeAtomic(path, encoded(text));
  await gitText(context, [
    "commit",
    "--quiet",
    "-m",
    releaseSubject(version),
    "--",
    ...PINS.map((pin) => pin.path),
  ]);
};

const modeArguments: Record<TestMode, readonly string[]> = {
  changed: [],
  full: ["--full"],
  untested: ["--untested"],
};

export const startInstall = async (
  world: ChannelWorld,
  channel: Channel,
  mode: TestMode,
): Promise<Started> => {
  const context: Context = { world, channel };
  try {
    await guards(context);
    const signing = await signingOf(
      world.files,
      channel.machine.home,
      channel.env,
    );
    const current = pinnedIn(
      PINS[0]!,
      (await readText(world.files, `${channel.repo}/${PINS[0]!.path}`)) ?? "",
    );
    if (current === null)
      return {
        kind: "refused",
        why: `${PINS[0]!.path} has no version pin; nothing was changed`,
      };
    const published = await publishedManifest(
      world.files,
      `${await mainCheckout(context)}/${UPDATES}`,
    );
    const chosen = releaseVersion(
      current,
      published?.version ?? null,
      await gitText(context, ["log", "-1", "--format=%s"]),
    );
    if (chosen.kind === "refused") return chosen;
    if (chosen.bump) await bumpVersion(context, chosen.version);
    const log = `${channel.repo}/${INSTALL_LOGS}/${chosen.version}.log`;
    await world.files.createDirAll(`${channel.repo}/${INSTALL_LOGS}`);
    const detached = await world.processes.group({
      program: "/bin/sh",
      args: [
        "-c",
        'exec "$@" >>"$TEND_INSTALL_LOG" 2>&1',
        "sh",
        channel.bun,
        `${channel.repo}/${CHANNEL_MAIN}`,
        "publish",
        chosen.version,
        ...modeArguments[mode],
      ],
      cwd: channel.repo,
      env: [
        ...channel.env.filter(([name]) => !isSigning(name)),
        ...signing,
        ["TEND_INSTALL_LOG", log],
      ],
      stdin: new Uint8Array(),
    });
    if (detached.kind !== "started")
      return {
        kind: "refused",
        why: `the publish of ${chosen.version} did not start: ${detached.kind === "other" ? detached.why : detached.kind}`,
      };
    return { kind: "started", version: chosen.version, log };
  } catch (error) {
    if (error instanceof Refusal)
      return { kind: "refused", why: error.message };
    throw error;
  }
};

const xml = (text: string): string =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export const serverDocument = (
  program: readonly string[],
  log: string,
): string => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LOCAL_UPDATES_LABEL}</string>
  <key>ProgramArguments</key>
  <array>
${program.map((value) => `    <string>${xml(value)}</string>`).join("\n")}
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${xml(log)}</string>
  <key>StandardErrorPath</key>
  <string>${xml(log)}</string>
</dict>
</plist>
`;

export type ServerPlace = {
  readonly world: ChannelWorld;
  readonly launchctl: string;
  readonly uid: number;
  readonly home: string;
  readonly env: Pairs;
};

const serverAgent = (place: ServerPlace): string =>
  `${place.home}/Library/LaunchAgents/${LOCAL_UPDATES_LABEL}.plist`;

const service = (place: ServerPlace): string =>
  `gui/${place.uid}/${LOCAL_UPDATES_LABEL}`;

const launchctl = (
  place: ServerPlace,
  args: readonly string[],
): Promise<Output> =>
  place.world.processes.run(
    {
      program: place.launchctl,
      args,
      cwd: "/",
      env: place.env,
      stdin: new Uint8Array(),
    },
    null,
  );

const loaded = async (place: ServerPlace): Promise<boolean> =>
  succeeded(await launchctl(place, ["print", service(place)]));

const bootout = async (place: ServerPlace): Promise<void> => {
  await launchctl(place, ["bootout", service(place)]);
  for (let attempt = 0; attempt < BOOTOUT_POLLS; attempt += 1) {
    if (!(await loaded(place))) return;
    await sleep(place.world.clock, BOOTOUT_POLL_MS, null);
  }
  throw new Refusal(
    `launchd still holds ${service(place)} five seconds after bootout`,
  );
};

export const installServer = async (
  place: ServerPlace,
  bun: string,
  repo: string,
  main: string,
): Promise<string> => {
  const folder = `${main}/${UPDATES}`;
  const document = serverDocument(
    [bun, `${repo}/${CHANNEL_MAIN}`, "serve", "--directory", folder],
    `${main}/${SERVER_LOG}`,
  );
  const path = serverAgent(place);
  const url = `${LOCAL_UPDATES_ORIGIN}/${MANIFEST_NAME}`;
  if (
    (await readText(place.world.files, path)) === document &&
    (await loaded(place))
  )
    return `Already serving ${folder} at ${url}`;
  if (await loaded(place)) await bootout(place);
  await place.world.files.createDirAll(folder);
  await place.world.files.writeAtomic(path, encoded(document));
  const booted = await launchctl(place, [
    "bootstrap",
    `gui/${place.uid}`,
    path,
  ]);
  if (!succeeded(booted))
    throw new Refusal(
      `launchd did not start ${LOCAL_UPDATES_LABEL}: ${outputWords(booted)}`,
    );
  return `Serving ${folder} at ${url}`;
};

export const uninstallServer = async (place: ServerPlace): Promise<string> => {
  if (await loaded(place)) await bootout(place);
  await place.world.files.remove(serverAgent(place));
  return `Stopped serving local updates; removed ${serverAgent(place)}`;
};

const testsRan = async (
  context: Context,
  digest: string,
  mode: TestMode,
  main: string,
  say: Say,
): Promise<void> => {
  const { world, channel } = context;
  const git = (args: readonly string[]): Promise<string> =>
    gitText(context, args);
  const landed =
    mode === "changed"
      ? await landedFor(world.files, git, channel.repo, main)
      : null;
  if (landed !== null)
    say(
      `Tests: ${landed.commit.slice(0, 12)} passed the whole suite at ${landed.at}, so no group runs again`,
    );
  const groups =
    mode === "untested" || landed !== null
      ? []
      : await selectedGroups(world.files, git, channel.repo, mode);
  for (const group of groups) {
    say(`Testing ${group.name}: bun ${group.args.join(" ")}`);
    const output = await ran(context, channel.bun, group.args, channel.env);
    if (!succeeded(output))
      throw new Refusal(
        `the tests of ${group.name} failed: ${outputWords(output).split("\n").slice(-12).join("\n")}; nothing was published`,
      );
  }
  const receipt: Receipt = {
    digest,
    commit: await gitText(context, ["rev-parse", "HEAD"]),
    at: nowAt(world.clock),
    untested: mode === "untested",
    groups: landed?.groups ?? groups.map((group) => group.name),
  };
  await world.files.writeAtomic(
    receiptPath(channel.repo, digest),
    encoded(`${JSON.stringify(receipt, null, 2)}\n`),
  );
};

export const LANDED_SUITE: readonly (readonly string[])[] = [
  ["run", "check-types"],
  ["run", "check-deps"],
  ["run", "check-words"],
  ["run", "test"],
];

export const recordLanded = async (
  world: ChannelWorld,
  channel: Channel,
  say: Say,
): Promise<boolean> => {
  const context: Context = { world, channel };
  const digestNow = async (): Promise<string> => {
    const digested = await sourceDigest(
      { files: world.files, processes: world.processes },
      channel.env,
      channel.repo,
      channel.bun,
      `${channel.repo}/${STAGE}/.landed-index`,
    );
    if (digested.kind === "refused") throw new Refusal(digested.why);
    return digested.digest;
  };
  try {
    if ((await gitText(context, ["status", "--porcelain"])) !== "")
      throw new Refusal(
        `${channel.repo} has changes or untracked files, and a receipt names a commit; commit them or move them out first`,
      );
    const commit = await gitText(context, ["rev-parse", "HEAD"]);
    const digest = await digestNow();
    for (const args of LANDED_SUITE) {
      say(`Running bun ${args.join(" ")}`);
      const output = await ran(context, channel.bun, args, channel.env);
      if (!succeeded(output))
        throw new Refusal(
          `bun ${args.join(" ")} failed: ${outputWords(output).split("\n").slice(-60).join("\n")}`,
        );
    }
    if (
      (await gitText(context, ["rev-parse", "HEAD"])) !== commit ||
      (await digestNow()) !== digest
    )
      throw new Refusal(`${channel.repo} changed while the suite ran`);
    const receipt: Receipt = {
      digest,
      commit,
      at: nowAt(world.clock),
      untested: false,
      groups: TEST_GROUPS.map((group) => group.name),
    };
    const path = landedPath(await mainCheckout(context), commit);
    await world.files.writeAtomic(
      path,
      encoded(`${JSON.stringify(receipt, null, 2)}\n`),
    );
    say(
      `${commit.slice(0, 12)} passed ${LANDED_SUITE.map((args) => `bun ${args.join(" ")}`).join(", ")}; a build of it runs no tests again: ${path}`,
    );
    return true;
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    say(`No receipt was written: ${error.message}`);
    return false;
  }
};

const receiptFor = (
  files: Files,
  repo: string,
  digest: string,
): Promise<Receipt | null> =>
  files.read(receiptPath(repo, digest)).then(receiptOf, () => null);

const updaterKey = async (files: Files, repo: string): Promise<string> => {
  const path = `${repo}/${SHELL}/tauri.conf.json`;
  const text = (await readText(files, path)) ?? "";
  try {
    const conf = JSON.parse(text) as {
      readonly plugins?: { readonly updater?: { readonly pubkey?: unknown } };
    };
    const pubkey = conf.plugins?.updater?.pubkey;
    if (typeof pubkey === "string" && pubkey !== "") return pubkey;
  } catch {
    throw new Refusal(`${path} is not JSON; nothing was published`);
  }
  throw new Refusal(
    `${path} names no updater public key, so the update could not be checked; nothing was published`,
  );
};

export type Artifact = { readonly tarball: string; readonly signature: string };

export const productionKey = async (
  files: Files,
  repo: string,
  encoded: string,
): Promise<string> => {
  const local = minisignPublicKey(await updaterKey(files, repo));
  const production = minisignPublicKey(encoded);
  if (
    !production ||
    !local ||
    production.key.equals(local.key) ||
    production.id.equals(local.id)
  ) {
    throw new Refusal(
      "Set TEND_UPDATER_PUBLIC_KEY to a valid production verification key distinct from the local updater key.",
    );
  }
  return encoded.trim();
};

export const artifactOf = async (
  context: Context,
  app: string,
  version: string,
  signing: Pairs,
  channelKey: "local" | { readonly publicKey: string },
): Promise<Artifact> => {
  const { world, channel } = context;
  const stage = `${channel.repo}/${STAGE}/${version}`;
  await world.files.remove(stage);
  await world.files.createDirAll(stage);
  const name = nameOf(app);
  const tarball = `${stage}/${updaterAsset(version)}`;
  const packed = await ran(
    context,
    channel.tools.tar,
    ["-czf", tarball, ...channel.tools.tarFlags, "-C", folderOf(app), name],
    channel.env,
  );
  if (!succeeded(packed))
    throw new Refusal(
      `${name} could not be packed: ${outputWords(packed)}; nothing was published`,
    );
  const signed = await ran(
    context,
    channel.bun,
    [channel.tools.tauri, "signer", "sign", tarball],
    [...channel.env, ...signing],
  );
  if (!succeeded(signed))
    throw new Refusal(
      `${tarball} was not signed: ${outputWords(signed)}; nothing was published`,
    );
  const tarballs = (await world.files.list(stage)).filter((path) =>
    path.endsWith(".app.tar.gz"),
  );
  if (tarballs.length !== 1)
    throw new Refusal(
      `Expected one .app.tar.gz in ${stage}; found ${tarballs.length}`,
    );
  const signature = (await readText(world.files, `${tarball}.sig`))?.trim();
  if (signature === undefined || signature === "")
    throw new Refusal(
      `${tarball}.sig is missing; the build signed no update artifact`,
    );
  const key = minisignPublicKey(
    channelKey === "local"
      ? await updaterKey(world.files, channel.repo)
      : channelKey.publicKey,
  );
  if (key === null)
    throw new Refusal(
      `the updater public key in ${channel.repo}/${SHELL}/tauri.conf.json is not a minisign key; nothing was published`,
    );
  if (!verifyMinisign(await world.files.read(tarball), signature, key))
    throw new Refusal(
      channelKey !== "local"
        ? "The archive does not verify against the production updater key."
        : `${tarball} does not verify against the updater key committed in tauri.conf.json; TAURI_SIGNING_PRIVATE_KEY is another key`,
    );
  return { tarball, signature };
};

export const placed = async (
  files: Files,
  folder: string,
  artifact: Artifact,
  manifest: UpdateManifest,
): Promise<void> => {
  const asset = nameOf(artifact.tarball);
  await files.createDirAll(folder);
  await files.writeAtomic(
    `${folder}/${asset}`,
    await files.read(artifact.tarball),
  );
  await files.writeAtomic(
    `${folder}/${asset}.sig`,
    encoded(`${artifact.signature}\n`),
  );
  await files.writeAtomic(
    `${folder}/${MANIFEST_NAME}`,
    encoded(`${JSON.stringify(manifest, null, 2)}\n`),
  );
};

const poke = async (world: ChannelWorld, home: string): Promise<PokeHeard> => {
  const socket = `${home}/${daemonPlace("macos").data}/${POKE_SOCKET}`;
  const answer = await world.http
    .send(
      {
        method: "POST",
        url: `http://tend.local${POKE_PATH}`,
        socket,
        redirects: "follow",
        headers: [],
        body: new Uint8Array(),
      },
      null,
    )
    .then(
      (heard) => heard,
      () => null,
    );
  return pokeHeard(
    answer !== null && answer.kind === "response" ? answer.status : null,
  );
};

export type Pushed =
  | {
      readonly kind: "pushed";
      readonly built: string;
      readonly missed: readonly string[];
    }
  | { readonly kind: "conflicts"; readonly conflicts: readonly string[] };

export const pushBranch = async (
  context: Context,
  branch: Tracked,
): Promise<Pushed> => {
  const built = await gitText(context, ["rev-parse", "HEAD"]);
  let rebased = false;
  for (let attempt = 1; ; attempt += 1) {
    const pushed = await git(context, [
      "push",
      "--quiet",
      "origin",
      `HEAD:refs/heads/${branch.remoteBranch}`,
    ]);
    if (succeeded(pushed))
      return {
        kind: "pushed",
        built,
        missed: rebased
          ? lines(
              await gitText(context, [
                "log",
                "--format=%s",
                `${built}..HEAD~1`,
              ]),
            )
          : [],
      };
    if (
      attempt === PUSH_ATTEMPTS ||
      !REFUSED_AS_BEHIND.test(outputWords(pushed))
    )
      throw new Refusal(outputWords(pushed));
    await gitText(context, ["fetch", "--quiet", "origin"]);
    const rebasing = await git(context, ["rebase", "--quiet", branch.upstream]);
    if (!succeeded(rebasing)) {
      const conflicts = lines(
        await gitText(context, ["diff", "--name-only", "--diff-filter=U"]),
      );
      if (conflicts.length === 0) throw new Refusal(outputWords(rebasing));
      await gitText(context, ["rebase", "--abort"]);
      return { kind: "conflicts", conflicts };
    }
    await gitText(context, [
      "-c",
      "trailer.ifExists=replace",
      "commit",
      "--amend",
      "--quiet",
      "--no-edit",
      "--trailer",
      `Built-From: ${built}`,
    ]);
    rebased = true;
  }
};

const missedSentence = (built: string, missed: readonly string[]): string => {
  if (missed.length === 0) return "";
  const landed =
    missed.length === 1
      ? "1 commit that landed meanwhile is"
      : `${missed.length} commits that landed meanwhile are`;
  return ` Built from ${built.slice(0, 12)}; ${landed} not in this build: ${missed.join("; ")}.`;
};

const finish = async (
  world: ChannelWorld,
  channel: Channel,
  version: string,
  mode: TestMode,
  build: Build,
  say: Say,
): Promise<Published> => {
  const context: Context = { world, channel };
  const subject = releaseSubject(version);
  try {
    const branch = await tracked(context);
    const main = await mainCheckout(context);
    const server: ServerPlace = {
      world,
      launchctl: channel.tools.launchctl,
      uid: channel.machine.uid,
      home: channel.machine.home,
      env: channel.env,
    };
    say(await installServer(server, channel.bun, channel.repo, main));
    const conf = await confOf(world.files, channel.repo);
    if (typeof conf === "string") throw new Refusal(conf);
    const signing = await signingOf(
      world.files,
      channel.machine.home,
      channel.env,
    );
    const before = await sourceDigest(
      { files: world.files, processes: world.processes },
      channel.env,
      channel.repo,
      channel.bun,
      `${channel.repo}/${STAGE}/.source-index`,
    );
    if (before.kind === "refused") throw new Refusal(before.why);
    await testsRan(context, before.digest, mode, main, say);
    const built = await build();
    if (built.kind === "refused")
      throw new Refusal(`${built.why}; nothing was published`);
    if (built.build.endsWith("-dirty"))
      throw new Refusal(
        `${built.build} was built from a tree with changes, and a dirty build is never published`,
      );
    const carried = built.build.slice(built.build.indexOf("+") + 1);
    if (carried !== before.digest)
      throw new Refusal(
        `The build carries ${carried} but the tests ran on ${before.digest}; the tree changed while install:local ran, so nothing was published`,
      );
    if (versionOfBuild(built.build) !== version)
      throw new Refusal(
        `The build is ${built.build}, not version ${version}; nothing was published`,
      );
    const receipt = await receiptFor(world.files, channel.repo, before.digest);
    if (
      receipt === null ||
      receipt.digest !== before.digest ||
      receipt.untested !== (mode === "untested")
    )
      throw new Refusal(
        `${receiptPath(channel.repo, before.digest)} is not the receipt this run wrote for ${before.digest}; nothing was published`,
      );
    const artifact = await artifactOf(
      context,
      built.app,
      version,
      signing,
      "local",
    );
    const folder = `${main}/${UPDATES}`;
    const manifest: UpdateManifest = {
      version,
      notes: notesOf(built.build, mode === "untested" ? "untested" : "tested"),
      pub_date: nowAt(world.clock),
      commit: await gitText(context, ["rev-parse", "HEAD"]),
      platforms: {
        "darwin-aarch64": {
          url: `${LOCAL_UPDATES_ORIGIN}/${updaterAsset(version)}`,
          signature: artifact.signature,
        },
      },
    };
    await placed(world.files, folder, artifact, manifest);
    say(`Published ${built.build} to ${folder}`);
    const dest = `${channel.applications}/${appName(conf)}`;
    const there = (await world.files.kind(dest)).kind !== "missing";
    const after = there
      ? CHECK_SENTENCES[await poke(world, channel.machine.home)]
      : await place(
          world,
          {
            repo: channel.repo,
            applications: channel.applications,
            machine: channel.machine,
            tools: channel.tools,
            env: channel.env,
          },
          say,
          { app: built.app, build: built.build },
        ).then((done) => {
          if (done.kind === "failed")
            throw new Refusal(
              `${built.build} was published, and putting it in ${channel.applications} failed: ${done.why}`,
            );
          return `${conf.name} ${built.build} is in ${channel.applications}, and its daemon answers.`;
        });
    const tag = `local/${releaseTag(version)}`;
    await gitText(context, ["tag", tag]);
    await gitText(context, ["push", "--quiet", "origin", `refs/tags/${tag}`]);
    const pushed = await pushBranch(context, branch).catch((error: unknown) =>
      thrownWords(error),
    );
    if (typeof pushed === "string")
      return {
        installed: true,
        line: `Published ${built.build}. ${after} Pushing ${subject} to ${branch.upstream} failed, so push it by hand; the build is tag ${tag}: ${pushed}`,
      };
    if (pushed.kind === "conflicts")
      return {
        installed: true,
        line: `Published ${built.build}. ${after} ${subject} conflicts with ${branch.upstream} in ${pushed.conflicts.join(", ")}, so it stays local, as it was; the build is tag ${tag}.`,
      };
    return {
      installed: true,
      line: `Published ${built.build} and pushed ${subject} to ${branch.upstream}. ${after}${missedSentence(pushed.built, pushed.missed)}`,
    };
  } catch (error) {
    return {
      installed: false,
      line: `${version} was not published: ${thrownWords(error)}. The commit ${subject} stays local; bun run install:local tries it again.`,
    };
  }
};

export const publish = async (
  world: ChannelWorld,
  channel: Channel,
  version: string,
  mode: TestMode,
  build: Build,
  say: Say,
): Promise<boolean> => {
  const { installed, line } = await finish(
    world,
    channel,
    version,
    mode,
    build,
    say,
  );
  say(line);
  await world.processes.run(
    {
      program: channel.tools.osascript,
      args: [
        "-e",
        `display notification "${line.replaceAll("\\", "/").replaceAll('"', "'")}" with title "Tend install"`,
      ],
      cwd: "/",
      env: channel.env,
      stdin: new Uint8Array(),
    },
    null,
  );
  return installed;
};
