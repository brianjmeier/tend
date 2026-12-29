import { join, dirname } from "node:path";
import {
  BuildId,
  BUILD_GRAMMAR,
  buildOf,
  candidateDigest,
  type CandidateId,
} from "../../../packages/protocol/src/index";
import { VERSION_PIN } from "../../../packages/world/src/install";
import {
  handedOn,
  outputWords,
  parseCommitId,
  succeeded,
  thrownWords,
  type CommitId,
  type Command,
  type Env,
  type Files,
  type Output,
  type Processes,
} from "../../../packages/world/src/index";
import { daemonArchive } from "./archive";
import { sourceDigest } from "./digest";
import { relayFilesIn } from "./relay";

export { daemonArchive, folderArchive, localDaemonArchive } from "./archive";

export type PackWorld = {
  readonly files: Files;
  readonly processes: Processes;
  readonly env: Env;
};

export type Asked = {
  readonly repo: string;
  readonly out: string;
  readonly bun: string;
  readonly dirty: boolean;
  readonly named: "by-source" | "by-cut";
};

export type Compile = { readonly folder: string; readonly command: Command };

export type Copy = { readonly from: string; readonly to: string };

export type Plan = {
  readonly build: BuildId;
  readonly commit: CommitId;
  readonly at: string;
  readonly native: Command;
  readonly compiles: readonly Compile[];
  readonly copies: readonly Copy[];
};

export type Planned =
  | { readonly kind: "planned"; readonly plan: Plan }
  | { readonly kind: "refused"; readonly why: string };

export type Shipped = {
  readonly path: string;
  readonly bytes: number;
  readonly sha256: string;
};

export type Archive = Shipped & { readonly system: string };

export type Manifest = {
  readonly nativePeers?: boolean;
  readonly build: BuildId;
  readonly files: readonly Shipped[];
  readonly archives: readonly Archive[];
  readonly from: string | null;
};

export type Failed = { readonly folder: string; readonly why: string };

export type Packed =
  | {
      readonly kind: "packed";
      readonly at: string;
      readonly manifest: Manifest;
      readonly failed: readonly Failed[];
    }
  | { readonly kind: "refused"; readonly why: string };

export const PROGRAM = "tend-daemon";
export const RUNTIME = "tend-runtime";

export const runtimeBeside = (file: string): string =>
  join(dirname(file), RUNTIME);

declare const TEND_AOT: boolean | undefined;
export const runtimeOf = (file: string): string =>
  typeof TEND_AOT !== "undefined" && TEND_AOT ? runtimeBeside(file) : file;

export const MANIFEST = "manifest.json";

const ENTRY = "apps/daemon/src/tend-daemon.ts";

export const ARCHIVE = ".tar.gz";

export const archiveName = (system: string): string => `${system}${ARCHIVE}`;

export const TARGETS = [
  { folder: "macos-arm64", target: "bun-darwin-arm64" },
  { folder: "linux-x64", target: "bun-linux-x64" },
  { folder: "linux-arm64", target: "bun-linux-arm64" },
] as const;

export type Target = (typeof TARGETS)[number];

export type TargetFolder = Target["folder"];

export const hostTarget = (platform: string, arch: string): Target | null => {
  if (platform === "darwin" && arch === "arm64") return TARGETS[0];
  if (platform === "linux" && arch === "x64") return TARGETS[1];
  if (platform === "linux" && arch === "arm64") return TARGETS[2];
  return null;
};

const CODE_FOLDERS = ["roles", "toolkits"] as const;

export const SOURCE_FOLDERS = [
  "apps",
  "packages",
  "native",
  "roles",
  "toolkits",
  "tests",
] as const;

const HANDED_ON = [
  "PATH",
  "HOME",
  "TMPDIR",
  "CARGO_HOME",
  "RUSTUP_HOME",
  "BUN_INSTALL_CACHE_DIR",
] as const;

const TEST = /\.test\.ts$/;

const DIRTY = "-dirty";

export const SDK_CONFIG = "tsconfig.json";

type Needed = { readonly found: RegExp; readonly named: string };

type Part = {
  readonly folder: string;
  readonly keep: RegExp;
  readonly needs: readonly Needed[];
};

const SOURCE: Needed = { found: /\.ts$/, named: "TypeScript source" };

const MANIFESTED: Needed = { found: /^package\.json$/, named: "package.json" };

const DECLARATIONS: Needed = { found: /\.d\.ts$/, named: ".d.ts" };

const DECLARED = /^(package\.json|LICENSE|.*\.d\.ts)$/;

const declared = (folder: string): Part => ({
  folder,
  keep: DECLARED,
  needs: [MANIFESTED, DECLARATIONS],
});

const SCRIPTED = /^(package\.json|LICENSE|(?!src\/).*\.(js|d\.ts))$/;

const scripted = (folder: string): Part => ({
  folder,
  keep: SCRIPTED,
  needs: [MANIFESTED, DECLARATIONS, { found: /\.js$/, named: ".js" }],
});

export const SDK_SOURCES: readonly string[] = [
  "packages/tend/src",
  "packages/protocol/src",
  "packages/world/src",
];

export const SDK_PARTS: readonly Part[] = [
  ...SDK_SOURCES.map((folder) => ({
    folder,
    keep: /^(?!.*\.test\.ts$)/,
    needs: [SOURCE],
  })),
  ...[
    "node_modules/@types/bun",
    "node_modules/bun-types",
    "node_modules/@types/node",
    "node_modules/undici-types",
  ].map(declared),
  ...[
    "node_modules/@noble/post-quantum",
    "node_modules/@noble/curves",
    "node_modules/@noble/hashes",
  ].map(scripted),
  {
    folder: "node_modules/typescript",
    keep: /^(package\.json|LICENSE\.txt|ThirdPartyNoticeText\.txt|lib\/_?tsc\.js|lib\/lib(\.[^/]+)?\.d\.ts)$/,
    needs: [
      MANIFESTED,
      DECLARATIONS,
      { found: /^lib\/tsc\.js$/, named: "lib/tsc.js" },
      { found: /^lib\/_tsc\.js$/, named: "lib/_tsc.js" },
      { found: /^LICENSE\.txt$/, named: "LICENSE.txt" },
    ],
  },
  {
    folder: "tests/own",
    keep: /^(?![^/]+\.test\.ts$|toolkits\/approval\/index\.test\.ts$)/,
    needs: [
      SOURCE,
      { found: /^README\.md$/, named: "README.md" },
      { found: /^tsconfig\.json$/, named: "tsconfig.json" },
    ],
  },
];

export const TSC = "node_modules/typescript/lib/tsc.js";

export type Carried =
  | { readonly kind: "carried"; readonly paths: readonly string[] }
  | { readonly kind: "refused"; readonly why: string };

export type SdkDigest =
  | { readonly kind: "digest"; readonly digest: string }
  | { readonly kind: "refused"; readonly why: string };

export const filesUnder = async (
  files: Pick<Files, "list" | "kind">,
  folder: string,
  keep: (path: string) => boolean,
): Promise<readonly string[]> => {
  const nested = await Promise.all(
    (await files.list(folder)).map(async (path): Promise<readonly string[]> => {
      const kind = (await files.kind(path)).kind;
      if (kind === "folder") return filesUnder(files, path, keep);
      return kind === "file" && keep(path) ? [path] : [];
    }),
  );
  return nested.flat();
};

const filesIn = async (
  files: Files,
  folder: string,
  keep: (path: string) => boolean,
): Promise<readonly string[]> =>
  (await files.kind(folder)).kind === "folder"
    ? filesUnder(files, folder, keep)
    : [];

const partIn = async (
  files: Files,
  root: string,
  part: Part,
): Promise<Carried> => {
  const folder = `${root}/${part.folder}`;
  const paths = (
    await filesIn(files, folder, (path) =>
      part.keep.test(path.slice(folder.length + 1)),
    )
  ).map((path) => path.slice(folder.length + 1));
  const missing = part.needs
    .filter((need) => !paths.some((path) => need.found.test(path)))
    .map((need) => need.named);
  if (missing.length > 0)
    return {
      kind: "refused",
      why: `${folder} holds no ${missing.join(" and no ")} as a plain file, so the SDK cannot be carried whole`,
    };
  return {
    kind: "carried",
    paths: paths.map((path) => `${part.folder}/${path}`),
  };
};

export const sdkFilesIn = async (
  files: Files,
  root: string,
): Promise<Carried> => {
  if ((await files.kind(`${root}/${SDK_CONFIG}`)).kind !== "file")
    return {
      kind: "refused",
      why: `${root}/${SDK_CONFIG} is not a plain file, so the SDK cannot be carried whole`,
    };
  const found = [SDK_CONFIG];
  for (const part of SDK_PARTS) {
    const carried = await partIn(files, root, part);
    if (carried.kind === "refused") return carried;
    found.push(...carried.paths);
  }
  return { kind: "carried", paths: found.sort() };
};

const digestOf = async (
  files: Files,
  root: string,
  paths: readonly string[],
): Promise<string> => {
  const read = await Promise.all(
    paths.map((path) => files.read(`${root}/${path}`)),
  );
  const hasher = new Bun.CryptoHasher("sha256");
  for (let at = 0; at < paths.length; at += 1) {
    const bytes = read[at]!;
    hasher.update(`${paths[at]!}\n${bytes.length}\n`).update(bytes);
  }
  return hasher.digest("hex");
};

export const sdkDigest = async (
  files: Files,
  root: string,
): Promise<SdkDigest> => {
  const carried = await sdkFilesIn(files, root);
  if (carried.kind === "refused") return carried;
  return { kind: "digest", digest: await digestOf(files, root, carried.paths) };
};

export const SYSTEMS: readonly string[] = TARGETS.map(({ folder }) => folder);

const sha256Of = (bytes: Uint8Array): string =>
  new Bun.CryptoHasher("sha256").update(bytes).digest("hex");

type Read<T> =
  | { readonly kind: "read"; readonly value: T }
  | { readonly kind: "refused"; readonly why: string };

const gitIn =
  (
    processes: Processes,
    env: readonly (readonly [string, string])[],
    repo: string,
  ) =>
  (args: readonly string[]): Promise<Output> =>
    processes.run(
      { program: "git", args, cwd: repo, env, stdin: new Uint8Array() },
      null,
    );

export const changedOf = async (
  processes: Processes,
  env: readonly (readonly [string, string])[],
  repo: string,
): Promise<Read<readonly string[]>> => {
  const status = await gitIn(
    processes,
    env,
    repo,
  )([
    "status",
    "--porcelain",
    "--untracked-files=all",
    "--",
    ...SOURCE_FOLDERS,
  ]);
  if (!succeeded(status))
    return {
      kind: "refused",
      why: `git status failed in ${repo}: ${outputWords(status)}`,
    };
  const changed = new TextDecoder()
    .decode(status.stdout)
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => line.slice(3));
  return { kind: "read", value: changed };
};

const HEAD = ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"] as const;

export const headOf = async (
  processes: Processes,
  env: readonly (readonly [string, string])[],
  repo: string,
): Promise<Read<CommitId>> => {
  const asked = await gitIn(processes, env, repo)(HEAD);
  const said = new TextDecoder().decode(asked.stdout).trim();
  const commit = parseCommitId(said);
  if (!succeeded(asked) || typeof commit !== "string")
    return {
      kind: "refused",
      why: `git ${HEAD.join(" ")} failed in ${repo}: ${outputWords(asked)}`,
    };
  return { kind: "read", value: commit };
};

const SHALLOW = ["rev-parse", "--is-shallow-repository"] as const;
const COMMITS = ["rev-list", "--count", "HEAD"] as const;

const cutHere = async (
  processes: Processes,
  env: readonly (readonly [string, string])[],
  repo: string,
  commit: CommitId,
): Promise<Read<CandidateId>> => {
  const git = gitIn(processes, env, repo);
  const [shallow, counted] = await Promise.all([git(SHALLOW), git(COMMITS)]);
  const text = (output: Output) =>
    new TextDecoder().decode(output.stdout).trim();
  if (!succeeded(shallow) || text(shallow) !== "false")
    return {
      kind: "refused",
      why: `${repo} does not hold all of its history, so its commits cannot be counted`,
    };
  if (!succeeded(counted) || !/^[1-9]\d*$/.test(text(counted)))
    return {
      kind: "refused",
      why: `git ${COMMITS.join(" ")} failed in ${repo}: ${outputWords(counted)}`,
    };
  return {
    kind: "read",
    value: { commits: text(counted), commit: commit.slice(0, 8) },
  };
};

export const daemonCompile = (
  repo: string,
  bun: string,
  env: readonly (readonly [string, string])[],
  build: string,
  sdk: string,
  commit: CommitId,
  target: Target["target"] | "native",
  outfile: string,
  shipped?: string,
): Command => ({
  program: bun,
  args: [
    ...(target === "native"
      ? [
          "compile",
          "--no-script",
          "--aot-allow-code-from-disk",
          "--define",
          "TEND_AOT=true",
        ]
      : ["build", "--compile", "--minify", `--target=${target}`]),
    "--define",
    `TEND_SHIPPED_AS=${JSON.stringify(shipped ?? null)}`,
    "--define",
    `TEND_BUILT_AS=${JSON.stringify(build)}`,
    "--define",
    `TEND_SDK_AS=${JSON.stringify(sdk)}`,
    "--define",
    `TEND_FROM_AS=${JSON.stringify(commit)}`,
    "--outfile",
    outfile,
    `${repo}/${target === "native" ? "apps/pack/src/native.ts" : ENTRY}`,
  ],
  cwd: repo,
  env,
  stdin: new Uint8Array(),
});

export const DIGEST_SCRATCH = ".source-index";

export const buildNamed = (
  version: string,
  digest: string,
  dirty: boolean,
):
  | { readonly kind: "named"; readonly build: BuildId }
  | { readonly kind: "refused"; readonly why: string } => {
  const named = BuildId.parse(
    `${buildOf(version, digest)}${dirty ? DIRTY : ""}`,
  );
  if (named.kind === "refused")
    return {
      kind: "refused",
      why: `${named.refusal.text} is not a build's name: ${BUILD_GRAMMAR}`,
    };
  return { kind: "named", build: named.id };
};

export const shippedFilesIn = async (
  files: Files,
  repo: string,
): Promise<readonly string[]> =>
  (
    await Promise.all(
      CODE_FOLDERS.map((folder) =>
        filesUnder(files, `${repo}/${folder}`, (path) => !TEST.test(path)),
      ),
    )
  )
    .flat()
    .map((path) => path.slice(repo.length + 1));

export const shippedDigest = async (
  files: Files,
  root: string,
): Promise<string> =>
  digestOf(files, root, [...(await shippedFilesIn(files, root))].sort());

export type Code =
  | {
      readonly kind: "code";
      readonly sdk: readonly string[];
      readonly paths: readonly string[];
    }
  | { readonly kind: "refused"; readonly why: string };

// The app carries the Node MCP executable and its drivers separately from the toolkit SDK.
export const LEASE_WORKER = [
  "THIRD_PARTY.md",
  "bin/run.mjs",
  "package.json",
  "src/contracts/leases.ts",
  "src/core/chrome.ts",
  "src/core/policy.ts",
  "src/drivers/index.ts",
  "src/drivers/supabase/blocks.ts",
  "src/drivers/supabase/checkout.ts",
  "src/drivers/supabase/commands.ts",
  "src/drivers/supabase/connect.ts",
  "src/drivers/supabase/files.ts",
  "src/drivers/supabase/index.ts",
  "src/drivers/supabase/project.ts",
  "src/drivers/vendor/LICENSE.smol-toml",
  "src/drivers/vendor/smol-toml.cjs",
  "src/mcp/options.ts",
  "src/mcp/server.ts",
  "src/mcp/tools.ts",
  "src/standalone/config.ts",
  "src/standalone/engine/index.ts",
  "src/standalone/guard.ts",
  "src/standalone/engine/engine.ts",
  "src/standalone/engine/events.ts",
  "src/standalone/engine/model.ts",
  "src/standalone/engine/placement.ts",
  "src/standalone/engine/sweep.ts",
  "src/standalone/engine/views.ts",
  "src/standalone/runner.ts",
  "src/standalone/runtime.ts",
  "src/supervised/commands.ts",
  "src/supervised/worker.ts",
  "src/system/env.ts",
  "src/system/memory.ts",
  "src/system/ports.ts",
  "src/system/process.ts",
  "src/system/room.ts",
  "src/version.ts",
]
  .map((file) => "node_modules/leasehold/" + file)
  .sort();

export const codeFilesIn = async (
  files: Files,
  repo: string,
): Promise<Code> => {
  const sdk = await sdkFilesIn(files, repo);
  if (sdk.kind === "refused") return sdk;
  const relay = await relayFilesIn(files, repo);
  if (relay.kind === "refused") return relay;
  for (const path of LEASE_WORKER) {
    if ((await files.kind(repo + "/" + path)).kind !== "file")
      return {
        kind: "refused",
        why:
          repo +
          "/" +
          path +
          " is missing or not a plain file, so the Leasehold MCP worker cannot be carried",
      };
  }
  const paths = [
    ...(await shippedFilesIn(files, repo)),
    ...sdk.paths,
    ...LEASE_WORKER,
  ];
  return {
    kind: "code",
    sdk: sdk.paths,
    paths: [...paths, ...relay.paths.filter((path) => !paths.includes(path))],
  };
};

export const planOf = async (
  world: PackWorld,
  asked: Asked,
): Promise<Planned> => {
  const env = handedOn(world.env, HANDED_ON);
  const changed = await changedOf(world.processes, env, asked.repo);
  if (changed.kind === "refused") return changed;
  if (changed.value.length > 0 && !asked.dirty)
    return {
      kind: "refused",
      why: `The source has changes not committed (${changed.value.join(", ")}): commit them, or build with --dirty`,
    };
  const head = await headOf(world.processes, env, asked.repo);
  if (head.kind === "refused") return head;
  const digested = await sourceDigest(
    world,
    env,
    asked.repo,
    asked.bun,
    `${asked.out}/${DIGEST_SCRATCH}`,
  );
  if (digested.kind === "refused") return digested;
  let digest = digested.digest;
  if (asked.named === "by-cut") {
    const cut = await cutHere(world.processes, env, asked.repo, head.value);
    if (cut.kind === "refused") return cut;
    digest = candidateDigest(cut.value, digest);
  }
  const named = buildNamed(VERSION_PIN, digest, asked.dirty);
  if (named.kind === "refused") return named;
  const build = named.build;
  const at = `${asked.out}/${build}`;
  const code = await codeFilesIn(world.files, asked.repo);
  if (code.kind === "refused") return code;
  const sdk = await digestOf(world.files, asked.repo, code.sdk);
  const native = daemonCompile(
    asked.repo,
    asked.bun,
    env,
    build,
    sdk,
    head.value,
    "native",
    `${at}/native/${PROGRAM}`,
    await shippedDigest(world.files, asked.repo),
  );
  const compiles = TARGETS.map(({ folder, target }) => ({
    folder,
    command: daemonCompile(
      asked.repo,
      asked.bun,
      env,
      build,
      sdk,
      head.value,
      target,
      `${at}/${folder}/${PROGRAM}`,
    ),
  }));
  const copies = code.paths.map((path): Copy => ({
    from: `${asked.repo}/${path}`,
    to: `${at}/code/${path}`,
  }));
  return {
    kind: "planned",
    plan: { build, commit: head.value, at, native, compiles, copies },
  };
};

export const planHere = async (
  world: PackWorld,
  asked: Omit<Asked, "dirty">,
): Promise<Planned> => {
  const changed = await changedOf(
    world.processes,
    handedOn(world.env, HANDED_ON),
    asked.repo,
  );
  return changed.kind === "refused"
    ? changed
    : planOf(world, { ...asked, dirty: changed.value.length > 0 });
};

export const shippedOf = async (
  files: Files,
  at: string,
  path: string,
): Promise<Shipped> => {
  const bytes = await files.read(path);
  return {
    path: path.slice(at.length + 1),
    bytes: bytes.length,
    sha256: sha256Of(bytes),
  };
};

const buildWith = async (
  world: PackWorld,
  plan: Plan,
  withNative: boolean,
): Promise<{
  readonly packed: Packed;
  readonly native: Output | null;
}> => {
  const { build, at, compiles, copies } = plan;
  await world.files.remove(at);
  await world.files.createDirAll(at);
  const [compileResults, , native] = await Promise.all([
    Promise.all(
      compiles.map(async ({ folder, command }) => ({
        folder,
        output: await world.processes.run(command, null),
      })),
    ),
    Promise.all(
      copies.map(async (copy) =>
        world.files.writeAtomic(copy.to, await world.files.read(copy.from)),
      ),
    ),
    withNative ? world.processes.run(plan.native, null) : Promise.resolve(null),
  ]);
  const written: string[] = [];
  const compiled: string[] = [];
  const failed: Failed[] = [];
  for (const { folder, output } of compileResults) {
    if (succeeded(output)) {
      written.push(`${at}/${folder}/${PROGRAM}`);
      compiled.push(folder);
    } else failed.push({ folder, why: outputWords(output) });
  }
  for (const copy of copies) written.push(copy.to);
  const code = copies.map((copy) => copy.to.slice(at.length + 1));
  const archiveResults = await Promise.all(
    compiled.map(
      async (
        system,
      ): Promise<
        | { readonly kind: "ok"; readonly archive: Archive }
        | { readonly kind: "failed"; readonly entry: Failed }
      > => {
        try {
          const bytes = await daemonArchive(
            world.files,
            at,
            system,
            PROGRAM,
            code,
          );
          const path = `${at}/${archiveName(system)}`;
          await world.files.writeAtomic(path, bytes);
          return {
            kind: "ok",
            archive: { system, ...(await shippedOf(world.files, at, path)) },
          };
        } catch (error) {
          return {
            kind: "failed",
            entry: {
              folder: system,
              why: `its archive was not made: ${thrownWords(error)}`,
            },
          };
        }
      },
    ),
  );
  const archives: Archive[] = [];
  for (const result of archiveResults) {
    if (result.kind === "ok") archives.push(result.archive);
    else failed.push(result.entry);
  }
  const shipped = await Promise.all(
    written.map((path) => shippedOf(world.files, at, path)),
  );
  const manifest: Manifest = {
    build,
    files: shipped.sort((a, b) => a.path.localeCompare(b.path)),
    archives: archives.sort((a, b) => a.system.localeCompare(b.system)),
    from: null,
  };
  await world.files.writeAtomic(
    `${at}/${MANIFEST}`,
    new TextEncoder().encode(`${JSON.stringify(manifest, null, 2)}\n`),
  );
  return { packed: { kind: "packed", at, manifest, failed }, native };
};

export const built = async (world: PackWorld, plan: Plan): Promise<Packed> =>
  (await buildWith(world, plan, false)).packed;

export const builtRelease = async (
  world: PackWorld,
  plan: Plan,
): Promise<Packed> => {
  const { packed, native } = await buildWith(world, plan, true);
  if (packed.kind === "refused") return packed;
  return native !== null && succeeded(native)
    ? packed
    : {
        kind: "refused",
        why: `Native daemon compilation failed: ${native === null ? "no output" : outputWords(native)}`,
      };
};

export const pack = async (
  world: PackWorld,
  asked: Omit<Asked, "dirty">,
): Promise<Packed> => {
  const planned = await planHere(world, asked);
  return planned.kind === "refused" ? planned : built(world, planned.plan);
};
