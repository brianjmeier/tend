import {
  BuildId,
  notesOf,
  type UpdateManifest,
} from "../../../packages/protocol/src/index";
import {
  nowAt,
  outputWords,
  parseCommitId,
  succeeded,
  type CommitId,
  type Files,
  type Output,
  type Processes,
} from "../../../packages/world/src/index";
import {
  appName,
  appPlistValue,
  BUILD_KEY,
  confOf,
  VERIFY,
  WINDOW,
} from "../../pack/src/app";
import { DIGEST_LENGTH, isDigest } from "../../pack/src/digest";
import { PROGRAM } from "../../pack/src/index";
import {
  productionKey,
  artifactOf,
  BUILDS,
  gitText,
  isSigning,
  LOCAL_UPDATES_ORIGIN,
  MANIFEST_NAME,
  placed,
  Refusal,
  signingIn,
  updaterAsset,
  type Channel,
  type ChannelWorld,
  type Made,
  type Pairs,
} from "./index";
import { isReleaseVersion, PINS, pinnedIn, releaseTag } from "./pins";
import type { Say } from "../../install/src/index";

export const RELEASE_MAIN = "apps/channel/src/release-main.ts";

export const RELEASES = ".cache/tend/release";

export type Repository = { readonly owner: string; readonly name: string };

export type ReleaseAsked = {
  readonly repository: Repository;
  readonly commit: CommitId;
  readonly version: string;
};

type SigningStage = "sign" | "sign-adhoc";

export type Stage = "build" | SigningStage;

export type ReleaseCommand =
  | {
      readonly kind: "asked";
      readonly stage: Stage;
      readonly asked: ReleaseAsked;
    }
  | { readonly kind: "refused"; readonly why: string };

export type Make = (feed: string, publicKey: string) => Promise<Made>;

export type ReleaseTools = {
  readonly codesign: string;
  readonly xcrun: string;
};

const RECORD_KEYS = ["repository", "commit", "version", "build"] as const;

type BuiltRecord = Readonly<Record<(typeof RECORD_KEYS)[number], string>>;

const BUILT_RECORD = `${RELEASES}/built.json`;

const STAGES: readonly Stage[] = ["build", "sign", "sign-adhoc"];

const USAGE = `usage: bun run ${RELEASE_MAIN} build|sign|sign-adhoc <owner>/<repository> <commit> <version>`;

const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;

const NAME = /^[A-Za-z0-9._-]{1,100}$/;

const LOCAL_FEED = `${LOCAL_UPDATES_ORIGIN}/${MANIFEST_NAME}`;

const DISPLAY = ["--display", "--verbose=2"] as const;

const STAPLER = ["stapler", "validate"] as const;

const DEVELOPER_ID = "Developer ID Application: ";

const DEVELOPER_ID_CHAIN = [
  "Developer ID Certification Authority",
  "Apple Root CA",
] as const;

const decoder = new TextDecoder();

const encoded = (value: unknown): Uint8Array =>
  new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`);

const refused = (why: string): ReleaseCommand => ({ kind: "refused", why });

const repositoryOf = (written: string): Repository | null => {
  const [owner, name, ...rest] = written.split("/");
  if (
    owner === undefined ||
    name === undefined ||
    rest.length > 0 ||
    !OWNER.test(owner) ||
    !NAME.test(name) ||
    name === "." ||
    name === ".."
  )
    return null;
  return { owner, name };
};

const repositoryText = (repository: Repository): string =>
  `${repository.owner}/${repository.name}`;

const releasesOf = (repository: Repository): string =>
  `https://github.com/${repositoryText(repository)}/releases`;

export const feedOf = (repository: Repository): string =>
  `${releasesOf(repository)}/latest/download/${MANIFEST_NAME}`;

export const assetUrlOf = (repository: Repository, version: string): string =>
  `${releasesOf(repository)}/download/${releaseTag(version)}/${updaterAsset(version)}`;

export const releaseAskedOf = (args: readonly string[]): ReleaseCommand => {
  if (args.includes("--untested"))
    return refused(
      "a release is never untested: the workflow runs the gates on this commit before it builds",
    );
  const [stage, written, commit, version, ...rest] = args;
  const chosen = STAGES.find((one) => one === stage);
  if (
    chosen === undefined ||
    written === undefined ||
    commit === undefined ||
    version === undefined ||
    rest.length > 0
  )
    return refused(USAGE);
  const repository = repositoryOf(written);
  if (repository === null)
    return refused(`${written} is not a GitHub repository written owner/name`);
  const parsed = parseCommitId(commit);
  if (typeof parsed !== "string")
    return refused(`${commit} is not a full commit id`);
  if (!isReleaseVersion(version))
    return refused(`${version} is not a release version, major.minor.patch`);
  return {
    kind: "asked",
    stage: chosen,
    asked: { repository, commit: parsed, version },
  };
};

type Context = { readonly world: ChannelWorld; readonly channel: Channel };

const atCommit = async (
  context: Context,
  asked: ReleaseAsked,
): Promise<void> => {
  const { channel, world } = context;
  const machine = `${channel.machine.platform}-${channel.machine.arch}`;
  if (machine !== "darwin-arm64")
    throw new Refusal(
      `a release is built on darwin-arm64, and this is ${machine}`,
    );
  if ((await gitText(context, ["status", "--porcelain"])) !== "")
    throw new Refusal(
      `${channel.repo} has changes or untracked files, and a release is built from its commit alone`,
    );
  const head = await gitText(context, ["rev-parse", "HEAD"]);
  if (head !== asked.commit)
    throw new Refusal(`${channel.repo} is at ${head}, not ${asked.commit}`);
  for (const pin of PINS) {
    const pinned = pinnedIn(
      pin,
      await world.files.read(`${channel.repo}/${pin.path}`).then(
        (bytes) => decoder.decode(bytes),
        () => "",
      ),
    );
    if (pinned !== asked.version)
      throw new Refusal(
        `${pin.path} pins ${pinned ?? "no version"}, not ${asked.version}`,
      );
  }
};

const buildOfVersion = (build: string, version: string): BuildId => {
  const parsed = BuildId.parse(build);
  if (
    !build.startsWith(`${version}+`) ||
    !isDigest(build.slice(version.length + 1)) ||
    parsed.kind === "refused"
  )
    throw new Refusal(
      `${build} is not a build of ${version}, written ${version}+ and its ${DIGEST_LENGTH}-letter source digest`,
    );
  return parsed.id;
};

const appPlace = async (
  files: Files,
  repo: string,
  build: BuildId,
): Promise<string> => {
  const conf = await confOf(files, repo);
  if (typeof conf === "string") throw new Refusal(conf);
  return `${BUILDS}/${build}/${appName(conf)}`;
};

const bytesOf = (files: Files, path: string): Promise<Buffer> =>
  files.read(path).then(
    (bytes) => Buffer.from(bytes),
    () => Buffer.alloc(0),
  );

const releaseKey = ({ world, channel }: Context) =>
  productionKey(
    world.files,
    channel.repo,
    channel.env.find(([name]) => name === "TEND_UPDATER_PUBLIC_KEY")?.[1] ?? "",
  );

const isBound = async (
  files: Files,
  repo: string,
  place: string,
  asked: ReleaseAsked,
  build: BuildId,
  publicKey: string,
): Promise<void> => {
  const app = `${repo}/${place}`;
  const named = await appPlistValue(files, app, BUILD_KEY);
  if (named !== build)
    throw new Refusal(
      named === null
        ? `${place} names no build`
        : `${place} names build ${named}, not ${build}`,
    );
  for (const key of ["CFBundleShortVersionString", "CFBundleVersion"]) {
    const version = await appPlistValue(files, app, key);
    if (version !== asked.version)
      throw new Refusal(
        `${place} is version ${version ?? "none"}, not ${asked.version}`,
      );
  }
  const daemon = await bytesOf(files, `${app}/Contents/MacOS/${PROGRAM}`);
  if (!daemon.includes(build) || !daemon.includes(asked.commit))
    throw new Refusal(
      `${place}/Contents/MacOS/${PROGRAM} does not say it is ${build} from ${asked.commit}`,
    );
  const feed = feedOf(asked.repository);
  const window = await bytesOf(files, `${app}/Contents/MacOS/${WINDOW}`);
  if (!window.includes(feed))
    throw new Refusal(
      `${place}/Contents/MacOS/${WINDOW} does not check for updates at ${feed}`,
    );
  if (!window.includes(publicKey))
    throw new Refusal(
      "The Mac window does not trust the production updater key.",
    );
  if (window.includes(LOCAL_FEED))
    throw new Refusal(
      `${place}/Contents/MacOS/${WINDOW} still names the local update channel ${LOCAL_FEED}`,
    );
};

const attempted = async (
  say: Say,
  work: () => Promise<void>,
): Promise<boolean> => {
  try {
    await work();
    return true;
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    say(`Nothing was released: ${error.message}`);
    return false;
  }
};

export const releaseBuild = (
  world: ChannelWorld,
  channel: Channel,
  asked: ReleaseAsked,
  make: Make,
  say: Say,
): Promise<boolean> =>
  attempted(say, async () => {
    const context: Context = { world, channel };
    const held = channel.env
      .filter(([name, value]) => isSigning(name) && value !== "")
      .map(([name]) => name);
    if (held.length > 0)
      throw new Refusal(
        `the build stage holds ${held.join(" and ")}; give the signing key to the sign stage only`,
      );
    await atCommit(context, asked);
    const record = `${channel.repo}/${BUILT_RECORD}`;
    await world.files.remove(record);
    const feed = feedOf(asked.repository);
    const publicKey = await releaseKey(context);
    const made = await make(feed, publicKey);
    if (made.kind === "refused") throw new Refusal(made.why);
    if (made.failed.length > 0)
      throw new Refusal(
        `${made.failed.join(" and ")} did not build, and a release ships every target`,
      );
    if (made.commit !== asked.commit)
      throw new Refusal(
        `the daemon says it was built from ${made.commit}, not ${asked.commit}`,
      );
    const build = buildOfVersion(made.build, asked.version);
    const place = await appPlace(world.files, channel.repo, build);
    if (made.app !== `${channel.repo}/${place}`)
      throw new Refusal(`the build put its app at ${made.app}, not ${place}`);
    await isBound(world.files, channel.repo, place, asked, build, publicKey);
    await atCommit(context, asked);
    const built: BuiltRecord = {
      repository: repositoryText(asked.repository),
      commit: asked.commit,
      version: asked.version,
      build,
    };
    await world.files.writeAtomic(record, encoded(built));
    say(
      `Built ${build} from ${asked.commit}; it checks for updates at ${feed}`,
    );
    say(`App: ${place}`);
    say(`Record: ${BUILT_RECORD}`);
  });

const recordIn = async (files: Files, repo: string): Promise<BuiltRecord> => {
  const read = await files.read(`${repo}/${BUILT_RECORD}`).then(
    (bytes): unknown => {
      try {
        return JSON.parse(decoder.decode(bytes));
      } catch {
        return null;
      }
    },
    () => null,
  );
  if (typeof read !== "object" || read === null || Array.isArray(read))
    throw new Refusal(
      `${BUILT_RECORD} is missing or not JSON; run the build stage first`,
    );
  const fields = read as Readonly<Record<string, unknown>>;
  const extra = Object.keys(fields).filter(
    (key) => !RECORD_KEYS.some((one) => one === key),
  );
  if (extra.length > 0)
    throw new Refusal(
      `${BUILT_RECORD} holds ${extra.join(", ")}, and a build record holds only repository, commit, version and build; the app's place comes from the build's name`,
    );
  const absent = RECORD_KEYS.filter((key) => typeof fields[key] !== "string");
  if (absent.length > 0)
    throw new Refusal(
      `${BUILT_RECORD} holds no ${absent.join(", ")}; a build record holds repository, commit, version and build as text`,
    );
  return fields as BuiltRecord;
};

const isReachedDirectly = async (
  files: Files,
  repo: string,
  place: string,
): Promise<void> => {
  const steps = place.split("/");
  for (let at = 1; at <= steps.length; at += 1) {
    const step = steps.slice(0, at).join("/");
    if (await files.isSymlink(`${repo}/${step}`))
      throw new Refusal(
        `${step} is a link, and the app is signed only where the build stage put it`,
      );
  }
  if ((await files.kind(`${repo}/${place}`)).kind !== "folder")
    throw new Refusal(
      `${place} is not there; carry the app the build stage made`,
    );
};

const developerIdIn = (said: string): string | null => {
  const [signer, ...chain] = said
    .split("\n")
    .filter((line) => line.startsWith("Authority="))
    .map((line) => line.slice("Authority=".length).trim());
  const isDeveloperId =
    signer !== undefined &&
    signer.startsWith(DEVELOPER_ID) &&
    chain.join("\n") === DEVELOPER_ID_CHAIN.join("\n");
  return isDeveloperId ? signer : null;
};

const macSigner = async (
  stage: SigningStage,
  processes: Processes,
  tools: ReleaseTools,
  env: Pairs,
  repo: string,
  place: string,
): Promise<string> => {
  const app = `${repo}/${place}`;
  const run = (program: string, args: readonly string[]): Promise<Output> =>
    processes.run(
      { program, args: [...args, app], cwd: "/", env, stdin: new Uint8Array() },
      null,
    );
  const verified = await run(tools.codesign, VERIFY);
  if (!succeeded(verified))
    throw new Refusal(
      `${place} does not verify its signature: ${outputWords(verified)}`,
    );
  const shown = await run(tools.codesign, DISPLAY);
  if (stage === "sign-adhoc") {
    const lines = outputWords(shown).split("\n");
    if (
      !succeeded(shown) ||
      !lines.includes("Signature=adhoc") ||
      lines.some((line) => line.startsWith("Authority="))
    )
      throw new Refusal(`${place} needs an ad hoc signature for this stage`);
    return "adhoc";
  }
  const signer = succeeded(shown) ? developerIdIn(outputWords(shown)) : null;
  if (signer === null)
    throw new Refusal(
      `${place} is not signed with a Developer ID: ${outputWords(shown)}`,
    );
  const stapled = await run(tools.xcrun, STAPLER);
  if (!succeeded(stapled))
    throw new Refusal(
      `${place} carries no valid notarization ticket: ${outputWords(stapled)}`,
    );
  return signer;
};

export const releaseSign = (
  world: ChannelWorld,
  channel: Channel,
  asked: ReleaseAsked,
  tools: ReleaseTools,
  stage: SigningStage,
  say: Say,
): Promise<boolean> =>
  attempted(say, async () => {
    const signing = signingIn(channel.env);
    if (signing === null)
      throw new Refusal(
        "the sign stage signs with TAURI_SIGNING_PRIVATE_KEY and TAURI_SIGNING_PRIVATE_KEY_PASSWORD from its environment, and they are not both set; no key file is read",
      );
    const env = channel.env.filter(([name]) => !isSigning(name));
    const context: Context = { world, channel: { ...channel, env } };
    const folder = `${channel.repo}/${RELEASES}/${releaseTag(asked.version)}`;
    const signed = `${channel.repo}/${RELEASES}/signed.json`;
    await world.files.remove(folder);
    await world.files.remove(signed);
    await atCommit(context, asked);
    const record = await recordIn(world.files, channel.repo);
    const wanted = `${repositoryText(asked.repository)} ${asked.commit} ${asked.version}`;
    if (`${record.repository} ${record.commit} ${record.version}` !== wanted)
      throw new Refusal(
        `${BUILT_RECORD} records ${record.repository} ${record.commit} ${record.version}, not ${wanted}`,
      );
    const build = buildOfVersion(record.build, asked.version);
    const place = await appPlace(world.files, channel.repo, build);
    const publicKey = await releaseKey(context);
    await isReachedDirectly(world.files, channel.repo, place);
    await isBound(world.files, channel.repo, place, asked, build, publicKey);
    const signer = await macSigner(
      stage,
      world.processes,
      tools,
      env,
      channel.repo,
      place,
    );
    const artifact = await artifactOf(
      context,
      `${channel.repo}/${place}`,
      asked.version,
      signing,
      { publicKey },
    );
    const manifest: UpdateManifest = {
      version: asked.version,
      notes: notesOf(build, "tested"),
      pub_date: nowAt(world.clock),
      commit: asked.commit,
      platforms: {
        "darwin-aarch64": {
          url: assetUrlOf(asked.repository, asked.version),
          signature: artifact.signature,
        },
      },
    };
    await placed(world.files, folder, artifact, manifest);
    const asset = `${folder}/${updaterAsset(asked.version)}`;
    await world.files.writeAtomic(
      signed,
      encoded({
        ...record,
        feed: feedOf(asked.repository),
        signedBy: signer,
        assets: [asset, `${asset}.sig`, `${folder}/${MANIFEST_NAME}`],
      }),
    );
    if (stage === "sign-adhoc")
      say(
        `Signed the update archive for ${build}. This Mac build has an ad hoc signature and no Apple notarization.`,
      );
    else
      say(
        `Signed ${build} for ${releaseTag(asked.version)}; the app inside is notarized and signed by ${signer}`,
      );
    say(`Assets: ${folder}`);
    say(`Record: ${signed}`);
  });
