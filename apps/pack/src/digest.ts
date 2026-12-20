import {
  outputWords,
  succeeded,
  type Files,
  type Processes,
} from "../../../packages/world/src/index";

export type DigestWorld = {
  readonly files: Files;
  readonly processes: Processes;
};

export type Pairs = readonly (readonly [string, string])[];

export type Digested =
  | { readonly kind: "digest"; readonly digest: string }
  | { readonly kind: "refused"; readonly why: string };

export const DIGEST_LENGTH = 12;

export const SMOKE_MARKER = ".build-id-smoke";

export const BUILD_REPORT = "Tend build metadata ";

const BUILD_OUTPUTS = [".cache", "dist", "binaries", ".scratch"] as const;

const textOf = (bytes: Uint8Array): string =>
  new TextDecoder().decode(bytes).trim();

export const isDigest = (text: string): boolean =>
  new RegExp(`^[0-9a-f]{${DIGEST_LENGTH}}$`).test(text);

export const reportedDigest = (output: string): string | null =>
  output
    .split("\n")
    .filter((line) => line.startsWith(BUILD_REPORT))
    .map((line) => line.slice(BUILD_REPORT.length))
    .filter(isDigest)
    .at(-1) ?? null;

export const sourceDigest = async (
  world: DigestWorld,
  env: Pairs,
  repo: string,
  bun: string,
  scratch: string,
): Promise<Digested> => {
  const marker = `${repo}/${SMOKE_MARKER}`;
  if ((await world.files.kind(marker)).kind !== "missing")
    return {
      kind: "refused",
      why: `${marker} is left from a smoke build that was killed; delete it, then build again`,
    };
  const run = async (
    program: string,
    args: readonly string[],
    extra: readonly (readonly [string, string])[],
  ): Promise<string | { readonly why: string }> => {
    const output = await world.processes.run(
      {
        program,
        args,
        cwd: repo,
        env: [...env, ...extra],
        stdin: new Uint8Array(),
      },
      null,
    );
    return succeeded(output)
      ? textOf(output.stdout)
      : {
          why: `${[program, ...args].join(" ")} failed in ${repo}: ${outputWords(output)}`,
        };
  };
  const common = await run(
    "git",
    ["rev-parse", "--path-format=absolute", "--git-common-dir"],
    [],
  );
  if (typeof common !== "string") return { kind: "refused", why: common.why };
  await world.files.remove(scratch);
  await world.files.createDirAll(`${scratch}/objects`);
  try {
    const privately = [
      ["GIT_INDEX_FILE", `${scratch}/index`],
      ["GIT_OBJECT_DIRECTORY", `${scratch}/objects`],
      ["GIT_ALTERNATE_OBJECT_DIRECTORIES", `${common}/objects`],
    ] as const;
    const added = await run(
      "git",
      [
        "add",
        "--all",
        "--",
        ".",
        ...BUILD_OUTPUTS.map((output) => `:(exclude,glob)**/${output}/**`),
      ],
      privately,
    );
    if (typeof added !== "string") return { kind: "refused", why: added.why };
    const tree = await run("git", ["write-tree"], privately);
    if (typeof tree !== "string") return { kind: "refused", why: tree.why };
    const bunVersion = await run(bun, ["--version"], []);
    if (typeof bunVersion !== "string")
      return { kind: "refused", why: bunVersion.why };
    const rustc = await run("rustc", ["--version"], []);
    if (typeof rustc !== "string") return { kind: "refused", why: rustc.why };
    const lockfile = await world.files.read(`${repo}/bun.lock`);
    const digest = new Bun.CryptoHasher("sha256")
      .update(`tree ${tree}\n`)
      .update(lockfile)
      .update(`\nbun ${bunVersion}\n${rustc}\n`)
      .digest("hex")
      .slice(0, DIGEST_LENGTH);
    return { kind: "digest", digest };
  } finally {
    await world.files.remove(scratch);
  }
};

export type Smoked =
  | { readonly kind: "moved"; readonly first: string; readonly second: string }
  | { readonly kind: "refused"; readonly why: string };

export const smokeDigest = async (
  world: DigestWorld,
  env: Pairs,
  repo: string,
  bun: string,
  scratch: string,
): Promise<Smoked> => {
  const first = await sourceDigest(world, env, repo, bun, scratch);
  if (first.kind === "refused") return first;
  const marker = `${repo}/${SMOKE_MARKER}`;
  await world.files.writeAtomic(marker, new TextEncoder().encode("1"));
  try {
    const markedScratch = `${scratch}-smoke`;
    const second = await sourceDigest(
      {
        ...world,
        files: {
          ...world.files,
          kind: async (path) =>
            path === marker ? { kind: "missing" } : world.files.kind(path),
        },
      },
      env,
      repo,
      bun,
      markedScratch,
    );
    if (second.kind === "refused") return second;
    if (second.digest === first.digest)
      return {
        kind: "refused",
        why: `A one-byte source change left the source digest at ${first.digest}.`,
      };
    return { kind: "moved", first: first.digest, second: second.digest };
  } finally {
    await world.files.remove(marker);
  }
};
