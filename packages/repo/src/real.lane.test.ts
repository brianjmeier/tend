import { afterAll, describe, expect, test } from "bun:test";
import {
  appendFile,
  cp,
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";

import {
  parseBranch,
  parseCommitId,
  parseRefName,
  TIP,
  type Branch,
  type Command,
  type CommitId,
  type Files,
  type Processes,
  type RefName,
} from "../../world/src/index";
import { realWorld } from "../../world/src/real";
import { repoContract, type Bench } from "./contract";
import { GITHUB } from "../../world/src/github";
import {
  checkoutWords,
  parseRemote,
  type Remote,
  type Repo,
  type RepoDir,
  type Underway,
  strangeWords,
  NOT_LEFT,
} from "./index";
import { ISOLATED } from "./isolation";
import { gitRepo } from "./real";

const world = realWorld();
const decoder = new TextDecoder();
const encoder = new TextEncoder();
const ROOT = await realpath(await mkdtemp(join(tmpdir(), "tend-repo-")));
let made = 0;

afterAll(async () => {
  await rm(ROOT, { recursive: true, force: true });
});

const BENCH_ENV: readonly (readonly [string, string])[] = [
  [
    "PATH",
    process.env.PATH ?? "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin",
  ],
  ["GIT_CONFIG_NOSYSTEM", "1"],
  ["GIT_CONFIG_GLOBAL", "/dev/null"],
  ["GIT_AUTHOR_NAME", "Bench"],
  ["GIT_AUTHOR_EMAIL", "bench@example.invalid"],
  ["GIT_COMMITTER_NAME", "Bench"],
  ["GIT_COMMITTER_EMAIL", "bench@example.invalid"],
];

const QUIET = ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false"];

const GIT = await (async (): Promise<string> => {
  const found = await world.processes.run(
    {
      program: "git",
      args: ["--exec-path"],
      cwd: "/",
      env: BENCH_ENV,
      stdin: new Uint8Array(),
    },
    null,
  );
  return join(decoder.decode(found.stdout).trim(), "git");
})();

const REACH = [
  [
    "PATH",
    `${dirname(GIT)}:${process.env.PATH ?? "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin"}`,
  ],
] as const;

const sh = async (
  args: readonly string[],
  cwd: string,
  stdin: string,
): Promise<string> => {
  const cmd: Command = {
    program: GIT,
    args: [...QUIET, ...args],
    cwd,
    env: BENCH_ENV,
    stdin: encoder.encode(stdin),
  };
  const output = await world.processes.run(cmd, null);
  if (output.exit.kind !== "code" || output.exit.code !== 0)
    throw new Error(
      `git ${args.join(" ")} failed: ${decoder.decode(output.stderr)}`,
    );
  return decoder.decode(output.stdout).trim();
};

const benchGit = (args: readonly string[], cwd: string): Promise<string> =>
  sh(args, cwd, "");

const madeIn = async (
  at: string,
  dir: string,
  name: string,
): Promise<string> => {
  await mkdir(join(at, dir), { recursive: true });
  return join(at, dir, name);
};

const excluded = async (at: string, line: string): Promise<void> => {
  const exclude = await benchGit(
    ["rev-parse", "--path-format=absolute", "--git-path", "info/exclude"],
    at,
  );
  await mkdir(dirname(exclude), { recursive: true });
  await appendFile(exclude, `${line}\n`);
};

const committed = (said: string): CommitId => {
  const id = /^\[[^\]]* ([0-9a-f]{40,64})\]/.exec(said)?.[1];
  if (id === undefined) throw new Error(`git commit said no commit: ${said}`);
  return id as CommitId;
};

const stopped = async (
  args: readonly string[],
  cwd: string,
  env: readonly (readonly [string, string])[],
): Promise<void> => {
  await world.processes.run(
    {
      program: GIT,
      args: [...QUIET, ...args],
      cwd,
      env: [...BENCH_ENV, ...env],
      stdin: new Uint8Array(),
    },
    null,
  );
};

const picked = async (at: string): Promise<string> => {
  const blob = await sh(["hash-object", "-w", "--stdin"], at, "picked\n");
  const tree = await sh(["mktree"], at, `100644 blob ${blob}\tPICKED\n`);
  return benchGit(["commit-tree", tree, "-p", "HEAD", "-m", "picked"], at);
};

const UNDERWAY: Readonly<Record<Underway, (at: string) => Promise<void>>> = {
  rebase: (at) =>
    stopped(["rebase", "--quiet", "--interactive", "--root"], at, [
      ["GIT_SEQUENCE_EDITOR", "sed -i.was 1s/^pick/edit/"],
    ]),
  merge: async (at) =>
    stopped(["merge", "--quiet", "--no-ff", "--edit", await picked(at)], at, [
      ["GIT_EDITOR", "false"],
    ]),
  "cherry-pick": async (at) =>
    stopped(["cherry-pick", "--edit", await picked(at)], at, [
      ["GIT_EDITOR", "false"],
    ]),
};

const branch = (text: string): Branch => parseBranch(text) as Branch;
const ref = (text: string): RefName => parseRefName(text) as RefName;
const CHANGES = ref("refs/tend/changes/t-bench/topic");
const SAVED = ref(`${CHANGES}/1`);
const LIMITS = { bytes: 100_000_000, entries: 1_000_000 } as const;

const keptIn = (dir: RepoDir, object: string): Promise<string> =>
  benchGit(["--git-dir", dir.path, "show", object], ROOT);

type Served = {
  readonly folder: string;
  readonly remote: Remote;
  readonly bare: string;
  readonly under: string;
  readonly bench: Bench;
};

const TEMPLATE_BARE = join(ROOT, "template.git");
await benchGit(
  ["init", "--quiet", "--bare", "--initial-branch=main", "--", TEMPLATE_BARE],
  ROOT,
);
const templateBlob = await sh(
  ["--git-dir", TEMPLATE_BARE, "hash-object", "-w", "--stdin"],
  ROOT,
  "hours\n",
);
const templateTree = await sh(
  ["--git-dir", TEMPLATE_BARE, "mktree"],
  ROOT,
  `100644 blob ${templateBlob}\tREADME\n`,
);
const templateFirst = await benchGit(
  ["--git-dir", TEMPLATE_BARE, "commit-tree", templateTree, "-m", "first"],
  ROOT,
);
await benchGit(
  ["--git-dir", TEMPLATE_BARE, "update-ref", "refs/heads/main", templateFirst],
  ROOT,
);

type SubTemplate = {
  readonly files: string;
  readonly gitdir: string;
  readonly config: string;
};

const buildSubTemplate = async (
  key: string,
  prepare?: (wt: string) => Promise<void>,
): Promise<SubTemplate> => {
  const dir = join(ROOT, `template-sub-${key}`);
  const wt = join(dir, "wt");
  await mkdir(dir, { recursive: true });
  await benchGit(["clone", "--quiet", `file://${TEMPLATE_BARE}`, wt], ROOT);
  if (prepare !== undefined) await prepare(wt);
  const gitdir = join(dir, "gitdir");
  await rename(join(wt, ".git"), gitdir);
  const config = await readFile(join(gitdir, "config"), "utf8");
  return { files: wt, gitdir, config };
};

const [PLAIN_SUB, COMMITTED_SUB, DEEP_SUB] = await Promise.all([
  buildSubTemplate("plain"),
  buildSubTemplate("committed", async (wt) => {
    await writeFile(join(wt, "README"), "committed in the submodule\n");
    await benchGit(["commit", "--quiet", "-am", "inner"], wt);
  }),
  buildSubTemplate("deep", async (wt) => {
    await mkdir(join(wt, "lib"));
    await writeFile(join(wt, "lib", "kept"), "tracked\n");
    await benchGit(["add", "lib"], wt);
    await benchGit(["commit", "--quiet", "-m", "lib"], wt);
    await benchGit(
      ["init", "--quiet", "--initial-branch=main"],
      join(wt, "lib"),
    );
  }),
]);

const configLocks = new Map<string, Promise<void>>();

const withConfigLock = async <T>(
  common: string,
  work: () => Promise<T>,
): Promise<T> => {
  const prior = configLocks.get(common) ?? Promise.resolve();
  let release: () => void = () => {};
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  configLocks.set(common, next);
  await prior;
  try {
    return await work();
  } finally {
    release();
    if (configLocks.get(common) === next) configLocks.delete(common);
  }
};

const dotGitOf = async (
  at: string,
): Promise<{ readonly gitdir: string; readonly common: string }> => {
  const dot = join(at, ".git");
  const gitdir = (await stat(dot)).isDirectory()
    ? dot
    : resolve(
        at,
        (await readFile(dot, "utf8")).replace(/^gitdir:\s*/, "").trim(),
      );
  const common = await readFile(join(gitdir, "commondir"), "utf8")
    .then((text) => resolve(gitdir, text.trim()))
    .catch(() => gitdir);
  return { gitdir, common };
};

const placeSubmodule = async (
  at: string,
  name: string,
  template: SubTemplate,
  url: string,
): Promise<void> => {
  const { gitdir, common } = await dotGitOf(at);
  const subAt = join(at, name);
  const modulesDir = join(gitdir, "modules", name);
  await mkdir(dirname(modulesDir), { recursive: true });
  await Promise.all([
    cp(template.files, subAt, { recursive: true }),
    cp(template.gitdir, modulesDir, { recursive: true }),
  ]);
  const worktree = relative(modulesDir, subAt);
  const config = template.config
    .replace("\tbare = false\n", `\tbare = false\n\tworktree = ${worktree}\n`)
    .replace(/^\turl = .+$/m, () => `\turl = ${url}`);
  await Promise.all([
    writeFile(join(subAt, ".git"), `gitdir: ${relative(subAt, modulesDir)}\n`),
    writeFile(join(modulesDir, "config"), config),
    appendFile(
      join(at, ".gitmodules"),
      `[submodule "${name}"]\n\tpath = ${name}\n\turl = ${url}\n`,
    ),
    withConfigLock(common, () =>
      appendFile(
        join(common, "config"),
        `[submodule "${name}"]\n\turl = ${url}\n\tactive = true\n`,
      ),
    ),
  ]);
  await benchGit(["add", "--", ".gitmodules", name], at);
  await benchGit(["commit", "--quiet", "-m", `add ${name}`], at);
};

const serve = async (): Promise<Served> => {
  made += 1;
  const folder = join(ROOT, `${made}`);
  const bare = join(folder, "remote.git");
  const away = join(folder, "remote.away");
  await mkdir(folder, { recursive: true });
  await cp(TEMPLATE_BARE, bare, { recursive: true });
  let counter = 0;
  const next = (): number => {
    counter += 1;
    return counter;
  };
  const addSubmodule = (at: string, name: string): Promise<string> =>
    benchGit(
      [
        "-c",
        "protocol.file.allow=always",
        "submodule",
        "add",
        "--quiet",
        `file://${bare}`,
        name,
      ],
      at,
    );
  const bench: Bench = {
    remote: parseRemote(`file://${bare}`) as Remote,
    base: join(folder, "work"),
    touch: async (at) => {
      await writeFile(join(at, "README"), `touched ${next()}\n`);
      return "README";
    },
    create: async (at) => {
      const file = `new-${next()}`;
      await writeFile(join(at, file), "new\n");
      return file;
    },
    large: async (at, bytes) => {
      const file = `large-${next()}`;
      await writeFile(join(at, file), "x".repeat(bytes));
      return file;
    },
    nestedClone: async (at) => {
      const name = `vendor/lib-${next()}`;
      await mkdir(join(at, name), { recursive: true });
      await benchGit(
        ["init", "--quiet", "--initial-branch=main"],
        join(at, name),
      );
      await writeFile(join(at, name, "work"), "mine\n");
      return name;
    },
    submodule: async (at) => {
      const name = `sub-${next()}`;
      await placeSubmodule(at, name, PLAIN_SUB, `file://${bare}`);
      await writeFile(join(at, name, "README"), "edited in the submodule\n");
      return name;
    },
    submoduleCommitted: async (at) => {
      const name = `sub-${next()}`;
      await placeSubmodule(at, name, COMMITTED_SUB, `file://${bare}`);
      return name;
    },
    nestedSubmoduleTagged: async (at) => {
      const [outer, inner] = [`outer-${next()}`, `inner-${next()}`];
      await placeSubmodule(at, outer, PLAIN_SUB, `file://${bare}`);
      await placeSubmodule(join(at, outer), inner, PLAIN_SUB, `file://${bare}`);
      await benchGit(
        ["push", "--quiet", "origin", `HEAD:refs/heads/${outer}`],
        join(at, outer),
      );
      await benchGit(["add", "--", outer], at);
      await benchGit(["commit", "--quiet", "-m", `point ${outer}`], at);
      const deep = join(at, outer, inner);
      await writeFile(join(deep, "README"), "only a tag holds this\n");
      await benchGit(["commit", "--quiet", "-am", "tagged"], deep);
      await benchGit(["tag", "kept"], deep);
      await benchGit(["reset", "--quiet", "--hard", "HEAD~1"], deep);
      return `${outer}/${inner}`;
    },
    submoduleGitRm: async (at) => {
      const name = `sub-${next()}`;
      await placeSubmodule(at, name, PLAIN_SUB, `file://${bare}`);
      await benchGit(["rm", "--quiet", name], at);
      await benchGit(["commit", "--quiet", "-m", `remove ${name}`], at);
      return name;
    },
    ownGitSubmodule: async (at) => {
      const name = `own-${next()}`;
      await benchGit(
        ["clone", "--quiet", `file://${bare}`, join(at, name)],
        at,
      );
      await placeSubmodule(
        join(at, name),
        "inner",
        PLAIN_SUB,
        `file://${bare}`,
      );
      await addSubmodule(at, name);
      await benchGit(["commit", "--quiet", "-m", `add ${name}`], at);
      return name;
    },
    filesInUninitialisedSubmodule: async (at) => {
      const name = `blank-${next()}`;
      const tip = await benchGit(
        ["--git-dir", bare, "rev-parse", "refs/heads/main"],
        folder,
      );
      await benchGit(
        ["update-index", "--add", "--cacheinfo", `160000,${tip},${name}`],
        at,
      );
      await benchGit(["commit", "--quiet", "-m", `point ${name}`], at);
      await mkdir(join(at, name));
      await writeFile(join(at, name, "work"), "written by hand\n");
      return name;
    },
    gitBelowTrackedInSubmodule: async (at) => {
      const name = `deep-${next()}`;
      await placeSubmodule(at, name, DEEP_SUB, `file://${bare}`);
      return name;
    },
    bareRepository: async (at) => {
      const name = `vendor/store-${next()}.git`;
      await mkdir(join(at, name), { recursive: true });
      await benchGit(["init", "--quiet", "--bare"], join(at, name));
      return name;
    },
    otherCaseGitFolder: async (at) => {
      const name = `cased-${next()}`;
      await mkdir(join(at, name));
      await benchGit(
        ["init", "--quiet", "--initial-branch=main"],
        join(at, name),
      );
      await rename(join(at, name, ".git"), join(at, name, ".git-moving"));
      await rename(join(at, name, ".git-moving"), join(at, name, ".Git"));
      return name;
    },
    ignoredClone: async (at) => {
      await writeFile(join(at, ".gitignore"), "vendor/\n");
      await bench.commit(at);
      const name = `vendor/lib-${next()}`;
      await mkdir(join(at, name), { recursive: true });
      await benchGit(
        ["init", "--quiet", "--initial-branch=main"],
        join(at, name),
      );
      await writeFile(join(at, name, "work"), "mine\n");
      return name;
    },
    bracketedClone: async (at) => {
      await mkdir(join(at, "app", "[id]"), { recursive: true });
      await benchGit(
        ["init", "--quiet", "--initial-branch=main"],
        join(at, "app", "[id]"),
      );
      await writeFile(join(at, "app", "i"), "beside the brackets\n");
      await writeFile(join(at, "app", "d"), "beside the brackets too\n");
      return ["app/i", "app/d"];
    },
    submoduleRemoved: async (at) => {
      const name = `sub-${next()}`;
      await placeSubmodule(at, name, COMMITTED_SUB, `file://${bare}`);
      const { common } = await dotGitOf(at);
      await withConfigLock(common, () =>
        benchGit(["submodule", "deinit", "--quiet", "--force", name], at),
      );
      await benchGit(["rm", "--quiet", name], at);
      await benchGit(["commit", "--quiet", "-m", `remove ${name}`], at);
      return name;
    },
    submoduleElsewhere: async (at, elsewhere) => {
      const name = `sub-${next()}`;
      await placeSubmodule(at, name, PLAIN_SUB, `file://${bare}`);
      await benchGit(
        ["worktree", "add", "--quiet", "--detach", elsewhere],
        join(at, name),
      );
      await writeFile(join(elsewhere, "README"), "only another worktree\n");
      await benchGit(["commit", "--quiet", "-am", "elsewhere"], elsewhere);
      return name;
    },
    cloneInSubmodule: async (at) => {
      const name = `sub-${next()}`;
      await placeSubmodule(at, name, PLAIN_SUB, `file://${bare}`);
      const exclude = await benchGit(
        ["rev-parse", "--path-format=absolute", "--git-path", "info/exclude"],
        join(at, name),
      );
      await mkdir(dirname(exclude), { recursive: true });
      await writeFile(exclude, "vendor/\n");
      await mkdir(join(at, name, "vendor", "lib"), { recursive: true });
      await benchGit(
        ["init", "--quiet", "--initial-branch=main"],
        join(at, name, "vendor", "lib"),
      );
      await writeFile(join(at, name, "vendor", "lib", "work"), "mine\n");
      return `${name}/vendor/lib`;
    },
    trackedClone: async (at) => {
      const name = `src-${next()}`;
      await mkdir(join(at, name));
      await writeFile(join(at, name, "kept"), "tracked\n");
      await benchGit(["add", "--", name], at);
      await benchGit(["commit", "--quiet", "-m", `track ${name}`], at);
      await benchGit(
        ["init", "--quiet", "--initial-branch=main"],
        join(at, name),
      );
      return name;
    },
    ignoreNew: async (at) => {
      await writeFile(join(at, ".gitignore"), "*.ignored\n");
      const file = `kept-${next()}.ignored`;
      await writeFile(join(at, file), "ignored\n");
      return file;
    },
    kept: async (dir, changes) => {
      const there = await sh(
        ["--git-dir", dir.path, "rev-parse", "--verify", "--quiet", changes],
        folder,
        "",
      ).catch(() => "");
      if (there === "") return null;
      const named = await benchGit(
        ["--git-dir", dir.path, "diff", "--name-only", `${changes}^`, changes],
        folder,
      );
      return named
        .split("\n")
        .filter((one) => one !== "")
        .sort();
    },
    ignore: async (at, folder) => {
      await writeFile(await madeIn(at, folder, "built"), "built\n");
      await excluded(at, `/${folder}/`);
    },
    ignoreFile: async (at, name) => {
      await writeFile(await madeIn(at, ".", name), "secret\n");
      await excluded(at, `/${name}`);
    },
    nest: async (at, folder) => {
      const inner = dirname(await madeIn(at, `${folder}/inner`, "work"));
      await benchGit(["init", "--quiet"], inner);
      await writeFile(join(inner, "work"), "not committed\n");
      await excluded(at, `/${folder}/`);
    },
    track: async (at, folder) => {
      await writeFile(await madeIn(at, folder, "keep"), "kept\n");
      await writeFile(await madeIn(at, folder, "built"), "built\n");
      await excluded(at, `/${folder}/`);
      await benchGit(["add", "--force", `${folder}/keep`], at);
      await benchGit(["commit", "--quiet", "-m", `track ${folder}`], at);
    },
    link: async (at, name) => {
      const outside = await mkdtemp(join(folder, "outside-"));
      await mkdir(join(outside, ".git"));
      await mkdir(dirname(join(at, name)), { recursive: true });
      await symlink(outside, join(at, name));
      await excluded(at, `/${name}`);
    },
    fill: async (path) => {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, "half\n");
    },
    commit: async (at) => {
      await benchGit(["add", "-A"], at);
      return committed(
        await benchGit(
          [
            "-c",
            "core.abbrev=no",
            "commit",
            "--allow-empty",
            "-m",
            `commit ${next()}`,
          ],
          at,
        ),
      );
    },
    advance: async (on) => {
      const parent =
        (await sh(
          [
            "--git-dir",
            bare,
            "rev-parse",
            "--verify",
            "--quiet",
            `refs/heads/${on}`,
          ],
          folder,
          "",
        ).catch(() => "")) ||
        (await benchGit(
          ["--git-dir", bare, "rev-parse", "refs/heads/main"],
          folder,
        ));
      const moved = await benchGit(
        [
          "--git-dir",
          bare,
          "commit-tree",
          `${parent}^{tree}`,
          "-p",
          parent,
          "-m",
          `advance ${next()}`,
        ],
        folder,
      );
      await benchGit(
        ["--git-dir", bare, "update-ref", `refs/heads/${on}`, moved],
        folder,
      );
      return moved as CommitId;
    },
    offer: async (to, on) => {
      const parent = await benchGit(
        ["--git-dir", bare, "rev-parse", `refs/heads/${on}`],
        folder,
      );
      const offered = await benchGit(
        [
          "--git-dir",
          bare,
          "commit-tree",
          `${parent}^{tree}`,
          "-p",
          parent,
          "-m",
          `offer ${next()}`,
        ],
        folder,
      );
      await benchGit(["--git-dir", bare, "update-ref", to, offered], folder);
      return offered as CommitId;
    },
    cut: async () => {
      await rename(bare, away);
    },
    mend: async () => {
      await rename(away, bare);
    },
    head: async (at) => ({
      commit: (await benchGit(["rev-parse", "HEAD"], at)) as CommitId,
      changed: (await benchGit(["status", "--porcelain"], at)) !== "",
    }),
    byHand: async (at, on) => {
      await benchGit(["switch", "--quiet", on], at).catch(() =>
        benchGit(["switch", "--quiet", "--create", on], at),
      );
    },
    detach: async (at) => {
      await benchGit(["checkout", "--quiet", "--detach"], at);
    },
    vanish: async (at) => {
      const clone = await benchGit(
        ["rev-parse", "--path-format=absolute", "--git-common-dir"],
        at,
      );
      await rm(at, { recursive: true });
      await benchGit(["--git-dir", clone, "worktree", "prune"], folder);
    },
    begin: (at, underway) => UNDERWAY[underway](at),
    land: async (on) => {
      const main = await benchGit(
        ["--git-dir", bare, "rev-parse", "refs/heads/main"],
        folder,
      );
      const squashed = await benchGit(
        [
          "--git-dir",
          bare,
          "commit-tree",
          `refs/heads/${on}^{tree}`,
          "-p",
          main,
          "-m",
          `squashed ${on}`,
        ],
        folder,
      );
      await benchGit(
        ["--git-dir", bare, "update-ref", "refs/heads/main", squashed],
        folder,
      );
      await benchGit(
        ["--git-dir", bare, "update-ref", "-d", `refs/heads/${on}`],
        folder,
      );
    },
    tip: async (on) => {
      const read = await sh(
        [
          "--git-dir",
          bare,
          "rev-parse",
          "--verify",
          "--quiet",
          `refs/heads/${on}`,
        ],
        folder,
        "",
      ).catch(() => "");
      const id = parseCommitId(read);
      return typeof id === "string" ? id : null;
    },
  };
  return {
    folder,
    remote: bench.remote,
    bare,
    under: join(folder, "tend"),
    bench,
  };
};

const answered = <A extends { readonly kind: string }, K extends A["kind"]>(
  answer: A,
  kind: K,
): Extract<A, { readonly kind: K }> => {
  if (answer.kind !== kind)
    throw new Error(`answered ${JSON.stringify(answer)}, not ${kind}`);
  return answer as Extract<A, { readonly kind: K }>;
};

const ready = async (): Promise<Served & { readonly repo: Repo }> => {
  const served = await serve();
  return {
    ...served,
    repo: gitRepo(
      world,
      served.under,
      () => REACH,
      GITHUB,
      "the bench machine",
    ),
  };
};

const ensured = async (repo: Repo, remote: Remote): Promise<RepoDir> =>
  answered(await repo.ensure(remote, "latest", null), "ensured").dir;

const exists = async (path: string): Promise<boolean> =>
  (await world.files.kind(path)).kind !== "missing";

const olderGit = (
  said: string,
): { readonly processes: Processes; readonly commands: Command[] } => {
  const commands: Command[] = [];
  return {
    commands,
    processes: {
      ...world.processes,
      run: (cmd, signal) => {
        commands.push(cmd);
        const attr = cmd.args.find((arg) => arg.startsWith("--attr-source"));
        if (cmd.args[0] === "--version")
          return Promise.resolve({
            exit: { kind: "code", code: 0 },
            stdout: encoder.encode(`${said}\n`),
            stderr: new Uint8Array(),
          });
        return attr === undefined
          ? world.processes.run(cmd, signal)
          : Promise.resolve({
              exit: { kind: "code", code: 129 },
              stdout: new Uint8Array(),
              stderr: encoder.encode(`unknown option: ${attr}\n`),
            });
      },
    },
  };
};

repoContract("real git", async () => {
  const served = await ready();
  return { repo: served.repo, bench: served.bench };
});

repoContract("real git older than 2.41", async () => {
  const served = await serve();
  return {
    repo: gitRepo(
      {
        processes: olderGit("git version 2.39.5 (Apple Git-154)").processes,
        files: world.files,
      },
      served.under,
      () => REACH,
      GITHUB,
      "the bench machine",
    ),
    bench: served.bench,
  };
});

describe("preserving work during a rewrite", () => {
  const topic = branch("topic");
  const main = branch("main");
  const target = branch("target");

  const setup = async () => {
    const { repo, bench, bare, under, remote } = await ready();
    const dir = await ensured(repo, remote);
    const at = join(bench.base, topic);
    answered(
      await repo.addWorktree(dir, topic, at, "kept-or-default"),
      "added",
    );
    const original = (await bench.head(at)).commit;
    const incoming = parseCommitId(await picked(bare));
    if (typeof incoming !== "string")
      throw new Error("missing incoming commit");
    for (const name of [main, target])
      await benchGit(["update-ref", `refs/heads/${name}`, incoming], bare);
    const using = (processes: Processes) =>
      gitRepo(
        { processes, files: world.files },
        under,
        () => REACH,
        GITHUB,
        "the bench machine",
      );
    const during = (
      event: "fetch" | "rebase" | "remove" | "status",
      work: () => Promise<void>,
    ) => {
      let fetched = false;
      return using({
        ...world.processes,
        run: async (cmd, signal) => {
          const ran = await world.processes.run(cmd, signal);
          if (cmd.args.includes("fetch")) fetched = true;
          if (fetched && cmd.args.includes(event)) await work();
          return ran;
        },
      });
    };
    const standing = () => benchGit(["symbolic-ref", "--short", "HEAD"], at);
    return {
      repo,
      bench,
      at,
      original,
      incoming,
      during,
      standing,
      using,
      dir,
    };
  };

  test("an unchanged replay needs no writable transaction and still requires a clean checkout", async () => {
    const { repo, using, at, original, incoming, during, bench } =
      await setup();
    answered(
      await repo.rebase(at, main, { branch: topic, head: original }, null),
      "rebased",
    );
    const asked = { branch: topic, head: incoming };
    const noWriter = using({
      ...world.processes,
      pipe: async () => ({ kind: "denied", program: "git" }),
    });
    expect(await noWriter.rebase(at, main, asked, null)).toEqual({
      kind: "rebased",
      commit: incoming,
    });
    const racing = during("rebase", async () => {
      await bench.create(at);
    });
    expect(await racing.rebase(at, main, asked, null)).toEqual({
      kind: "dirty",
      path: at,
    });
    expect(await bench.head(at)).toEqual({ commit: incoming, changed: true });
  });

  test("a failed replay cannot count as an unchanged success", async () => {
    const { repo, using, at, original, incoming, bench } = await setup();
    answered(
      await repo.rebase(at, main, { branch: topic, head: original }, null),
      "rebased",
    );
    const blocked = using({
      ...world.processes,
      run: async (cmd, signal) => {
        const ran = await world.processes.run(cmd, signal);
        return cmd.args.includes("rebase")
          ? {
              ...ran,
              exit: { kind: "code", code: 1 },
              stderr: encoder.encode("replay failed"),
            }
          : ran;
      },
    });
    expect(
      (await blocked.rebase(at, main, { branch: topic, head: incoming }, null))
        .kind,
    ).toBe("refused");
    expect(await bench.head(at)).toEqual({ commit: incoming, changed: false });
  });

  for (const action of ["rebase", "move"] as const)
    for (const staged of [false, true])
      test(`${action} preserves ${staged ? "independent staging" : "a partial checkout"} when checkout cannot change HEAD`, async () => {
        const { using, bench, at, original, standing, incoming } =
          await setup();
        let locked = false;
        const blocked = using({
          ...world.processes,
          run: async (cmd, signal) => {
            if (locked || cmd.cwd !== at || !cmd.args.includes("checkout"))
              return world.processes.run(cmd, signal);
            const gitdir =
              cmd.args
                .find((arg) => arg.startsWith("--git-dir="))
                ?.slice("--git-dir=".length) ?? new Map(cmd.env).get("GIT_DIR");
            if (!gitdir) throw new Error("no checkout metadata");
            if (staged) {
              await benchGit(["rm", "README"], at);
              await writeFile(join(at, "PICKED"), "picked\n");
              await benchGit(["add", "PICKED"], at);
            }
            const lock = join(gitdir, "HEAD.lock");
            await writeFile(lock, "busy", { flag: "wx" });
            locked = true;
            try {
              return await world.processes.run(cmd, signal);
            } finally {
              await rm(lock);
            }
          },
        });
        const result =
          action === "move"
            ? await blocked.move(at, target, "refuse", "open", null)
            : await blocked.rebase(
                at,
                main,
                { branch: topic, head: original },
                null,
              );
        expect(result.kind).toBe("refused");
        expect(await standing()).toBe(topic);
        expect(await bench.head(at)).toEqual({
          commit: original,
          changed: true,
        });
        expect(await benchGit(["write-tree"], at)).toBe(
          await benchGit(["rev-parse", `${incoming}^{tree}`], at),
        );
        expect(await readFile(join(at, "PICKED"), "utf8")).toBe("picked\n");
        expect(await exists(join(at, "README"))).toBe(false);
        expect(answered(result, "refused").why).toContain("git diff --cached");
      });

  for (const failure of ["before EOF", "after EOF"] as const)
    test(`a failed commit and close ${failure} leaves no Git process or staged changes`, async () => {
      const { using, repo, bench, at, original, standing } = await setup();
      let ended = false;
      let release: (() => Promise<void>) | undefined;
      const broken = using({
        ...world.processes,
        pipe: async (cmd) => {
          const start = await world.processes.pipe(cmd);
          if (start.kind !== "started") return start;
          const { input, group } = start.piped;
          void group.wait().then(() => {
            ended = true;
          });
          release = async () => {
            await input.close();
            await group.wait();
          };
          return {
            ...start,
            piped: {
              ...start.piped,
              input: {
                write: async (bytes) => {
                  if (decoder.decode(bytes) === "commit\n")
                    throw new Error("commit write failed");
                  await input.write(bytes);
                },
                close: async () => {
                  if (failure === "after EOF") await input.close();
                  throw new Error("close failed");
                },
              },
            },
          };
        },
      });
      const asked = { branch: topic, head: original };
      try {
        const result = await broken.rebase(at, main, asked, null);
        expect(result.kind).toBe("refused");
        expect(ended).toBe(true);
        expect(await standing()).toBe(topic);
        expect(await bench.head(at)).toEqual({
          commit: original,
          changed: false,
        });
        answered(await repo.rebase(at, main, asked, null), "rebased");
      } finally {
        await release?.();
      }
    });

  test("when Git cannot write the branch log the replay leaves no staged changes", async () => {
    const { repo, bench, at, original, standing, dir } = await setup();
    const log = join(dir.path, "logs", "refs", "heads", topic);
    if (await exists(log)) await rename(log, `${log}.saved`);
    await world.files.createDirAll(log);
    await world.files.writePrivate(join(log, "held"), encoder.encode("busy"));
    const result = await repo.rebase(
      at,
      main,
      { branch: topic, head: original },
      null,
    );
    expect(result.kind).toBe("refused");
    expect(await standing()).toBe(topic);
    expect(await bench.head(at)).toEqual({ commit: original, changed: false });
    expect(await readFile(join(at, "README"), "utf8")).toBe("hours\n");
    expect(await exists(join(at, "PICKED"))).toBe(false);
  });

  for (const response of ["malformed", "held"] as const)
    test(`a ${response} prepare reply does not leave the branch locked`, async () => {
      const { using, repo, bench, at, original, standing, dir } = await setup();
      const stop = new AbortController();
      const interrupted = using({
        ...world.processes,
        pipe: async (cmd) => {
          const start = await world.processes.pipe(cmd);
          if (start.kind !== "started") return start;
          let lines = "";
          const output = start.piped.output.pipeThrough(
            new TransformStream<Uint8Array, Uint8Array>({
              transform(chunk, controller) {
                lines += decoder.decode(chunk);
                if (!lines.includes("prepare: ok\n")) return;
                if (response === "held") stop.abort("stopped");
                else
                  controller.enqueue(
                    encoder.encode("unexpected\nprepare: ok\n"),
                  );
              },
            }),
          );
          return { ...start, piped: { ...start.piped, output } };
        },
      });
      const asked = { branch: topic, head: original };
      const answer = await interrupted
        .rebase(at, main, asked, stop.signal)
        .then(
          (result) => result.kind,
          (error: unknown) => error,
        );
      expect(answer).toBe(response === "held" ? "stopped" : "refused");
      expect(await standing()).toBe(topic);
      expect(await bench.head(at)).toEqual({
        commit: original,
        changed: false,
      });
      const gitdir = await benchGit(["rev-parse", "--absolute-git-dir"], at);
      expect(await exists(join(gitdir, "HEAD.lock"))).toBe(false);
      expect(
        await exists(join(dir.path, "refs", "heads", `${topic}.lock`)),
      ).toBe(false);
      const { commit } = answered(
        await repo.rebase(at, main, asked, null),
        "rebased",
      );
      expect(await bench.head(at)).toEqual({ commit, changed: false });
    });

  test("cancellation after checkout cannot strand staged replay files", async () => {
    const { using, at, original, standing, bench } = await setup();
    const stop = new AbortController();
    const repo = using({
      ...world.processes,
      run: async (cmd, signal) => {
        const result = await world.processes.run(cmd, signal);
        if (
          cmd.cwd === at &&
          cmd.args.includes("checkout") &&
          !stop.signal.aborted
        ) {
          stop.abort("cancelled");
          throw stop.signal.reason;
        }
        return result;
      },
    });
    const stopped = await repo
      .rebase(at, main, { branch: topic, head: original }, stop.signal)
      .catch((e: unknown) => e);
    expect(stopped).toBe("cancelled");
    expect(await standing()).toBe(topic);
    expect(await bench.head(at)).toEqual({ commit: original, changed: false });
  });

  test("an independent edit to a replay path stops automatic recovery", async () => {
    const { using, at, original, standing, bench } = await setup();
    const file = join(at, "PICKED");
    const repo = using({
      ...world.processes,
      run: async (cmd, signal) => {
        const result = await world.processes.run(cmd, signal);
        if (
          cmd.cwd === at &&
          cmd.args.includes("checkout") &&
          (await exists(file))
        ) {
          await writeFile(file, "independent");
          throw new Error("no receipt");
        }
        return result;
      },
    });
    const result = await repo.rebase(
      at,
      main,
      { branch: topic, head: original },
      null,
    );
    expect(answered(result, "refused").why).toContain("index");
    expect(await standing()).toBe(topic);
    expect((await bench.head(at)).commit).toBe(original);
    expect(await readFile(file, "utf8")).toBe("independent");
  });

  test("a move with a lost reply records the branch actually checked out", async () => {
    const { using, at, standing, bench, incoming, dir } = await setup();
    const repo = using({
      ...world.processes,
      run: async (cmd, signal) => {
        const result = await world.processes.run(cmd, signal);
        if (cmd.cwd === at && cmd.args.includes("checkout"))
          throw new Error("no receipt");
        return result;
      },
    });
    expect(await repo.move(at, target, "refuse", "open", null)).toEqual({
      kind: "moved",
      from: topic,
    });
    expect(await standing()).toBe(target);
    expect(await bench.head(at)).toEqual({ commit: incoming, changed: false });
    expect(answered(await repo.worktrees(dir), "worktrees").worktrees).toEqual([
      { at, branch: target },
    ]);
  });

  for (const loss of ["checkout", "commit", "receipt"] as const)
    test(`a lost ${loss} leaves the checkout consistent with the branch`, async () => {
      const { using, bench, at, original, incoming, standing } = await setup();
      let interrupted = false;
      const repo = using({
        ...world.processes,
        run: async (cmd, signal) => {
          const ran = await world.processes.run(cmd, signal);
          if (
            loss !== "checkout" ||
            interrupted ||
            cmd.cwd !== at ||
            !cmd.args.includes("checkout")
          )
            return ran;
          interrupted = true;
          return {
            ...ran,
            exit: { kind: "code", code: 1 },
            stderr: encoder.encode("lost checkout reply"),
          };
        },
        pipe: async (cmd) => {
          const start = await world.processes.pipe(cmd);
          if (start.kind !== "started" || loss === "checkout") return start;
          const { input } = start.piped;
          return {
            ...start,
            piped: {
              ...start.piped,
              input: {
                ...input,
                write: async (bytes) => {
                  if (decoder.decode(bytes) !== "commit\n")
                    return input.write(bytes);
                  if (loss === "receipt") await input.write(bytes);
                  await input.close();
                  throw new Error("lost ref update reply");
                },
              },
            },
          };
        },
      });
      const result = await repo.rebase(
        at,
        main,
        { branch: topic, head: original },
        null,
      );
      expect(await standing()).toBe(topic);
      const head = await bench.head(at);
      expect(head.changed).toBe(false);
      if (loss === "receipt") {
        expect(head.commit).toBe(incoming);
        expect(result).toEqual({ kind: "rebased", commit: head.commit });
      } else {
        expect(head.commit).toBe(original);
        expect(result.kind).toBe("refused");
      }
    });

  for (const action of ["rebase", "move"] as const)
    for (const edit of ["untracked", "unstaged", "staged", "commit"] as const) {
      if (edit === "commit" && action === "rebase") continue;
      test(`${action} leaves a late ${edit} on the starting branch`, async () => {
        const { using, bench, at, standing } = await setup();
        const name = await bench.create(at);
        const approved = await bench.commit(at);
        const to = ref(`refs/heads/${topic}`);
        const repo = using(world.processes);
        answered(await repo.push(at, { to, lease: "absent" }, null), "pushed");
        await benchGit(["branch", "local", approved], at);
        await benchGit(["switch", "--quiet", "local"], at);
        await writeFile(join(at, "added"), "target");
        await bench.commit(at);
        await benchGit(["switch", "--quiet", topic], at);
        let expected = approved;
        let written = false;
        const path = join(at, edit === "untracked" ? "untracked" : name);
        const racing = using({
          ...world.processes,
          run: async (cmd, signal) => {
            if (!written && cmd.cwd === at && cmd.args.includes("checkout")) {
              written = true;
              await writeFile(path, "mine");
              if (edit === "staged") await benchGit(["add", name], at);
              if (edit === "commit") expected = await bench.commit(at);
            }
            return world.processes.run(cmd, signal);
          },
        });
        const result =
          action === "rebase"
            ? await racing.rebase(
                at,
                main,
                { branch: topic, head: approved },
                null,
              )
            : await racing.move(at, branch("local"), "refuse", "open", null);
        expect(await standing()).toBe(topic);
        expect((await bench.head(at)).commit).toBe(expected);
        expect(await readFile(path, "utf8")).toBe("mine");
        expect(await benchGit(["diff", "--cached", "--name-only"], at)).toBe(
          edit === "staged" ? name : "",
        );
        expect(await exists(join(at, "README"))).toBe(true);
        expect(await exists(join(at, "added"))).toBe(false);
        expect(result.kind).toBe(edit === "commit" ? "refused" : "dirty");
      });
    }

  for (const action of ["move", "refresh", "rebase"] as const)
    test(`${action} leaves an ignored file alone when the destination tracks it`, async () => {
      const { repo, bench, at, original, standing } = await setup();
      if (action === "refresh") await benchGit(["branch", target], at);
      await bench.ignoreFile(at, "PICKED");
      const answer =
        action === "rebase"
          ? await repo.rebase(at, main, { branch: topic, head: original }, null)
          : await repo.move(at, target, "refuse", "open", null);
      expect(await readFile(join(at, "PICKED"), "utf8")).toBe("secret\n");
      expect(answer.kind).toBe("refused");
      expect(await standing()).toBe(topic);
      expect(await bench.head(at)).toEqual({
        commit: original,
        changed: false,
      });
      if (action === "refresh")
        expect(await benchGit(["rev-parse", target], at)).toBe(original);
    });

  for (const change of ["edit", "switch", "commit"] as const)
    test(`a move stops when the checkout changes during fetch: ${change}`, async () => {
      const { at, bench, during, standing } = await setup();
      const racing = during("fetch", async () => {
        if (change === "edit") await bench.create(at);
        if (change === "switch") await bench.byHand(at, branch("elsewhere"));
        if (change === "commit") await bench.commit(at);
      });
      const answer = await racing.move(at, target, "refuse", "landed", null);
      expect(answer.kind).toBe(change === "edit" ? "dirty" : "refused");
      expect(await standing()).toBe(change === "switch" ? "elsewhere" : topic);
    });

  test("a failed switch leaves a branch claimed by another checkout at its new tip", async () => {
    const { at, using, bench, incoming, standing } = await setup();
    const other = join(bench.base, "second");
    await benchGit(["branch", target], at);
    const racing = using({
      ...world.processes,
      run: async (cmd, signal) => {
        if (
          cmd.cwd === at &&
          cmd.args.includes("checkout") &&
          cmd.args.at(-1) === target
        )
          await benchGit(["worktree", "add", "--quiet", other, target], at);
        return world.processes.run(cmd, signal);
      },
    });
    const result = await racing.move(at, target, "refuse", "open", null);
    expect(result.kind).toBe("refused");
    expect(await standing()).toBe(topic);
    expect(await bench.head(other)).toEqual({
      commit: incoming,
      changed: false,
    });
  });

  test("refreshing a branch cannot overwrite a new local tip", async () => {
    const { at, original, during } = await setup();
    await benchGit(["branch", target], at);
    const local = await benchGit(
      ["commit-tree", "HEAD^{tree}", "-p", original, "-m", "local"],
      at,
    );
    const racing = during("status", async () => {
      await benchGit(
        ["update-ref", `refs/heads/${target}`, local, original],
        at,
      );
    });
    await racing.move(at, target, "refuse", "open", null);
    expect(await benchGit(["rev-parse", target], at)).toBe(local);
  });

  test("switching branches at the same commit stops the replay", async () => {
    const { at, original, during, standing, bench } = await setup();
    const racing = during("rebase", () =>
      bench.byHand(at, branch("elsewhere")),
    );
    expect(
      (await racing.rebase(at, main, { branch: topic, head: original }, null))
        .kind,
    ).toBe("refused");
    expect(await standing()).toBe("elsewhere");
    expect(await bench.head(at)).toEqual({ commit: original, changed: false });
    expect(await benchGit(["rev-parse", topic], at)).toBe(original);
  });

  test("the result names only the replay even if another commit arrives before the answer", async () => {
    const { at, bench, incoming, during, repo } = await setup();
    await bench.create(at);
    const head = await bench.commit(at);
    const to = ref(`refs/heads/${topic}`);
    answered(await repo.push(at, { to, lease: "absent" }, null), "pushed");
    const racing = during("remove", async () => {
      await bench.create(at);
      await bench.commit(at);
    });
    const { commit } = answered(
      await racing.rebase(at, main, { branch: topic, head }, null),
      "rebased",
    );
    expect(await benchGit(["rev-parse", "HEAD^"], at)).toBe(commit);
    expect(await benchGit(["rev-parse", `${commit}^`], at)).toBe(incoming);
    const push = await repo.push(
      at,
      {
        to,
        lease: head,
        standing: { branch: topic, head: commit },
      },
      null,
    );
    expect(push.kind).toBe("refused");
    expect(await bench.tip(topic)).toBe(head);
  });

  for (const event of ["fetch", "rebase"] as const)
    test(`a commit made during ${event} stays on its original parent and cannot be offered for push`, async () => {
      const { at, bench, during, standing } = await setup();
      const head = await bench.commit(at);
      let later = head;
      const racing = during(event, async () => {
        await bench.create(at);
        later = await bench.commit(at);
      });
      const answer = await racing.rebase(
        at,
        main,
        { branch: topic, head },
        null,
      );
      expect(answer.kind).toBe("refused");
      expect(await standing()).toBe(topic);
      expect(await bench.head(at)).toEqual({ commit: later, changed: false });
      expect(await benchGit(["rev-parse", "HEAD^"], at)).toBe(head);
    });

  test("a rebase leaves the index alone when only the staged contents differ", async () => {
    const { at, bench, during, standing, original } = await setup();
    const racing = during("rebase", async () => {
      await writeFile(join(at, "README"), "staged");
      await benchGit(["add", "README"], at);
      await writeFile(join(at, "README"), "hours\n");
    });
    expect(
      (await racing.rebase(at, main, { branch: topic, head: original }, null))
        .kind,
    ).toBe("dirty");
    expect(await standing()).toBe(topic);
    expect(await bench.head(at)).toEqual({ commit: original, changed: true });
    expect(await benchGit(["show", ":README"], at)).toBe("staged");
    expect(await readFile(join(at, "README"), "utf8")).toBe("hours\n");
  });

  test("cancelling the replay leaves the original branch and files in place", async () => {
    const { at, bench, during, standing, original } = await setup();
    const stop = new AbortController();
    const racing = during("rebase", async () => stop.abort("cancelled"));
    const result = await racing
      .rebase(at, main, { branch: topic, head: original }, stop.signal)
      .catch((error: unknown) => error);
    expect(result).toBe("cancelled");
    expect(await standing()).toBe(topic);
    expect(await bench.head(at)).toEqual({ commit: original, changed: false });
  });

  test("a conflict names the file and leaves only the original checkout", async () => {
    const { repo, at, bench, standing } = await setup();
    await bench.touch(at);
    const head = await bench.commit(at);
    const before = await benchGit(["worktree", "list", "--porcelain"], at);
    const result = await repo.rebase(at, main, { branch: topic, head }, null);
    expect(answered(result, "refused").why).toContain("README");
    expect(await benchGit(["worktree", "list", "--porcelain"], at)).toBe(
      before,
    );
    expect(await standing()).toBe(topic);
    expect(await bench.head(at)).toEqual({ commit: head, changed: false });
  });
});

describe("the git repo", () => {
  test("of the folders git ignores, walks for a repository of its own only in those named, and stops walking when its signal ends", async () => {
    const served = await serve();
    const listed: string[] = [];
    const stop = new AbortController();
    const repo = gitRepo(
      {
        processes: world.processes,
        files: {
          ...world.files,
          list: (path) => {
            listed.push(path);
            if (path.endsWith("/stop")) stop.abort("no longer wanted");
            return world.files.list(path);
          },
        },
      },
      served.under,
      () => REACH,
      GITHUB,
      "the bench machine",
    );
    const at = join(served.bench.base, "walked");
    const dir = await ensured(repo, served.remote);
    answered(
      await repo.addWorktree(dir, branch("walked"), at, "kept-or-default"),
      "added",
    );
    await served.bench.ignore(at, ".next");
    await served.bench.ignore(at, "node_modules");
    await served.bench.ignore(at, "stop");
    await served.bench.ignore(at, "stop/deeper");
    const nextOnly = answered(
      await repo.ignored(at, (path) => path === ".next", null),
      "ignored",
    );
    const walked = listed.filter((path) => path.startsWith(at));
    const stopped = await repo
      .ignored(at, (path) => path === "stop", stop.signal)
      .then(
        () => "answered",
        (error: unknown) => error,
      );
    expect([nextOnly.folders, walked, stopped]).toEqual([
      [".next"],
      [join(at, ".next")],
      "no longer wanted",
    ]);
  });

  test("retiring a worktree preserves untracked files hidden by local status settings", async () => {
    const { repo, bench, remote } = await ready();
    const at = join(bench.base, "untracked");
    const dir = await ensured(repo, remote);
    answered(
      await repo.addWorktree(dir, branch("topic"), at, "kept-or-default"),
      "added",
    );
    await bench.detach(at);
    await benchGit(
      ["config", "--local", "status.showUntrackedFiles", "no"],
      at,
    );
    await writeFile(join(at, "notes"), "unpublished");
    expect(
      await repo.removeWorktree(
        at,
        CHANGES,
        LIMITS,
        "refuse",
        null,
        () => true,
      ),
    ).toEqual({
      kind: "removed",
      changes: SAVED,
    });
    expect(await keptIn(dir, `${SAVED}:notes`)).toBe("unpublished");
  });

  const treesOn = async (...names: readonly string[]) => {
    const { repo, bench, remote } = await ready();
    const dir = await ensured(repo, remote);
    const add = (name: string, path: string) =>
      repo.addWorktree(dir, branch(name), path, "kept-or-default");
    const at = (name: string) => join(bench.base, name);
    for (const name of names) answered(await add(name, at(name)), "added");
    const move = (from: string, to: string) =>
      repo.move(at(from), branch(to), "refuse", "open", null);
    return { repo, bench, add, at, move };
  };

  test("a worktree whose folder was deleted by hand frees its branch for the first that asks, by a move or by a new worktree", async () => {
    const { add, at, move } = await treesOn("moved", "added", "here");
    for (const name of ["moved", "added"])
      await rm(at(name), { recursive: true });
    expect([
      (await move("here", "moved")).kind,
      (await add("added", at("again"))).kind,
    ]).toEqual(["moved", "added"]);
  });

  test("a deleted worktree frees its branch too when Tend reaches its folder through a link", async () => {
    const { bench, add, at, move } = await treesOn("here");
    await mkdir(at("real"));
    await symlink(at("real"), at("link"));
    for (const name of ["topic", "beside"])
      answered(await add(name, join(bench.base, "link", name)), "added");
    await rm(at("link/topic"), { recursive: true });
    expect((await move("here", "topic")).kind).toBe("moved");
  });

  test("a worktree reached through a link, given up while its disk and another worktree's are away, keeps its branch until the disk is back, and then gives it to the first that asks", async () => {
    const { repo, bench, add, at, move } = await treesOn("other/away", "here");
    await mkdir(at("disk"));
    await symlink(at("disk"), at("link"));
    const topic = join(bench.base, "link", "topic");
    answered(await add("topic", topic), "added");
    for (const name of ["disk", "other"])
      await rename(at(name), at(`${name}.off`));
    const given = await repo.removeWorktree(
      topic,
      CHANGES,
      LIMITS,
      "refuse",
      null,
      () => true,
    );
    const asked = [
      await move("here", "topic"),
      await add("topic", at("again")),
    ];
    await rename(at("disk.off"), at("disk"));
    await rm(join(at("disk"), "topic"), { recursive: true });
    await writeFile(join(at("disk"), "beside"), "another file on the disk");
    const freed = await move("here", "topic");
    const taken = {
      kind: "taken" as const,
      branch: branch("topic"),
      at: topic,
    };
    expect([given, ...asked]).toEqual([
      { kind: "missing", path: topic },
      taken,
      taken,
    ]);
    expect(freed.kind).toBe("moved");
  });

  test("a missing worktree whose parent folder can be entered but not listed keeps its branch, and stops no other", async () => {
    const { add, at, move } = await treesOn("shut/topic", "here");
    await rm(at("shut/topic"), { recursive: true });
    await writeFile(at("shut/beside"), "another file");
    await chmod(at("shut"), 0o311);
    try {
      expect([
        (await add("other", at("other"))).kind,
        (await move("here", "shut/topic")).kind,
      ]).toEqual(["added", "taken"]);
    } finally {
      await chmod(at("shut"), 0o755);
    }
  });

  test("a worktree whose parent folder cannot be entered keeps its branch, said as taken to a move and to a new worktree", async () => {
    const { repo, add, at, move } = await treesOn("shut/topic", "here");
    await chmod(at("shut"), 0o000);
    const asked = await Promise.all([
      move("here", "shut/topic"),
      add("shut/topic", at("new")),
    ]).finally(() => chmod(at("shut"), 0o755));
    const taken = {
      kind: "taken" as const,
      branch: branch("shut/topic"),
      at: at("shut/topic"),
    };
    expect(asked).toEqual([taken, taken]);
    expect((await repo.attached(at("shut/topic"))).kind).toBe("attached");
  });

  test("a deleted worktree whose record has no HEAD stops no move", async () => {
    const { at, move } = await treesOn("topic", "here");
    const record = await benchGit(
      ["rev-parse", "--absolute-git-dir"],
      at("topic"),
    );
    await rm(join(record, "HEAD"));
    await rm(at("topic"), { recursive: true });
    expect((await move("here", "topic")).kind).toBe("moved");
  });

  test("a worktree whose disk left its empty mount folder behind keeps its branch, and works once the disk is back", async () => {
    const { repo, add, at, move } = await treesOn("mnt/topic", "here");
    await rename(at("mnt"), at("mnt.off"));
    await mkdir(at("mnt"));
    const asked = [
      (await move("here", "mnt/topic")).kind,
      (await add("other", at("other"))).kind,
      (await add("mnt/topic", at("new"))).kind,
    ];
    await rm(at("mnt"), { recursive: true });
    await rename(at("mnt.off"), at("mnt"));
    expect([...asked, (await repo.attached(at("mnt/topic"))).kind]).toEqual([
      "taken",
      "added",
      "taken",
      "attached",
    ]);
  });

  test("a move that is refused drops no record, and one that goes ahead keeps the commits of a deleted worktree that stood on no branch", async () => {
    const { bench, at, move } = await treesOn("topic", "here");
    await bench.detach(at("topic"));
    const alone = await bench.commit(at("topic"));
    await rm(at("topic"), { recursive: true });
    const unpushed = await bench.commit(at("here"));
    const refused = await move("here", "topic");
    await benchGit(["push", "--quiet", "origin", "HEAD"], at("here"));
    const moved = await move("here", "topic");
    expect([
      refused.kind,
      moved.kind,
      unpushed === alone,
      (await benchGit(["rev-list", "--all", "--reflog"], at("here")))
        .split("\n")
        .includes(alone),
    ]).toEqual(["refused", "moved", false, true]);
  });

  test("a deleted worktree on its branch keeps its record when the move that asks is refused", async () => {
    const { bench, at, move } = await treesOn("topic", "here");
    await rm(at("topic"), { recursive: true });
    await bench.commit(at("here"));
    expect((await move("here", "topic")).kind).toBe("refused");
    expect(
      await benchGit(["worktree", "list", "--porcelain"], at("here")),
    ).toContain(`worktree ${at("topic")}\n`);
  });

  test("a record written with a relative path frees its deleted worktree's branch, and keeps one in the middle of a rebase", async () => {
    const { add, at, move } = await treesOn("deleted", "busy", "here");
    await UNDERWAY.rebase(at("busy"));
    for (const name of ["deleted", "busy"]) {
      const pointer = await benchGit(
        ["rev-parse", "--path-format=absolute", "--git-path", "gitdir"],
        at(name),
      );
      await writeFile(
        pointer,
        `${relative(dirname(pointer), join(at(name), ".git"))}\n`,
      );
      await rename(at(name), at(`${name}.moved`));
    }
    expect([
      (await move("here", "deleted")).kind,
      (await add("busy", at("new"))).kind,
    ]).toEqual(["moved", "taken"]);
  });

  test("a branch switched to by hand is freed too once that worktree's folder is deleted", async () => {
    const { at, move } = await treesOn("first", "here");
    await benchGit(["switch", "--quiet", "--create", "topic"], at("first"));
    await rm(at("first"), { recursive: true });
    expect((await move("here", "topic")).kind).toBe("moved");
  });

  test("a missing worktree that is locked or in the middle of a rebase keeps its branch, and works once its folder is back", async () => {
    const { repo, add, at, move } = await treesOn("locked", "rebasing", "here");
    await benchGit(["worktree", "lock", at("locked")], at("locked"));
    await UNDERWAY.rebase(at("rebasing"));
    const names = ["locked", "rebasing"];
    for (const name of names) await rename(at(name), at(`${name}.moved`));
    answered(await add("unrelated", at("unrelated")), "added");
    const asked = [];
    for (const name of names)
      asked.push(await move("here", name), await add(name, at("new")));
    for (const name of names) await rename(at(`${name}.moved`), at(name));
    expect(asked).toEqual(
      names.flatMap((name) =>
        Array.from({ length: 2 }, () => ({
          kind: "taken" as const,
          branch: branch(name),
          at: at(name),
        })),
      ),
    );
    expect((await repo.attached(at("locked"))).kind).toBe("attached");
    expect(await benchGit(["status", "--short"], at("rebasing"))).toBeString();
  });

  test("a deleted worktree's record never takes a live one with it, though Git gave the live one the same name", async () => {
    const { repo, add, at, move } = await treesOn(
      "old/same",
      "old/beside",
      "here",
    );
    await rm(at("old/same"), { recursive: true });
    await benchGit(["worktree", "prune"], at("here"));
    answered(await add("live", at("new/same")), "added");
    const freed = await move("here", "old/same");
    answered(await add("away", at("disk/away")), "added");
    await rename(at("disk"), at("disk.off"));
    answered(await add("more", at("more")), "added");
    expect(
      (
        await repo.removeWorktree(
          at("old/same"),
          CHANGES,
          LIMITS,
          "refuse",
          null,
          () => true,
        )
      ).kind,
    ).toBe("missing");
    expect([
      freed.kind,
      (await repo.attached(at("new/same"))).kind,
      await benchGit(["status", "--porcelain"], at("new/same")),
    ]).toEqual(["moved", "attached", ""]);
  });

  for (const away of ["missing", "a link to nothing"] as const)
    test(`with the folder that holds them ${away}, worktrees keep their branches and work once it is back, whatever is added elsewhere`, async () => {
      const { repo, bench, add, at, move } = await treesOn("wt/first", "here");
      const root = at("wt");
      await rename(root, `${root}.off`);
      if (away !== "missing") await symlink(join(bench.base, "none"), root);
      const asked = [
        (await add("other", at("other"))).kind,
        (await move("here", "wt/first")).kind,
      ];
      if (away !== "missing") await rm(root);
      await rename(`${root}.off`, root);
      expect([...asked, (await repo.attached(at("wt/first"))).kind]).toEqual([
        "added",
        "taken",
        "attached",
      ]);
    });

  test("a worktree on a disk that is away keeps its branch and works once the disk is back, whatever else is added and removed meanwhile, and one deleted by hand is freed unless it is locked", async () => {
    const { repo, bench, remote } = await ready();
    const disk = join(bench.base, "disk");
    const at = join(disk, "away");
    const deleted = join(bench.base, "deleted");
    const other = join(bench.base, "other");
    const dir = await ensured(repo, remote);
    const add = (name: string, path: string) =>
      repo.addWorktree(dir, branch(name), path, "kept-or-default");
    answered(await add("topic", at), "added");
    answered(await add("dropped", deleted), "added");
    const locked = join(bench.base, "locked");
    answered(await add("pinned", locked), "added");
    await benchGit(["worktree", "lock", locked], locked);
    await rename(disk, `${disk}.off`);
    await rm(deleted, { recursive: true });
    await rm(locked, { recursive: true });
    answered(await add("other", other), "added");
    answered(
      await repo.removeWorktree(
        other,
        CHANGES,
        LIMITS,
        "refuse",
        null,
        () => true,
      ),
      "removed",
    );
    answered(await add("other", other), "added");
    const asked = [
      await add("topic", join(bench.base, "new")),
      await repo.move(other, branch("topic"), "refuse", "open", null),
      await add("pinned", join(bench.base, "new")),
    ];
    const freed = await add("dropped", join(bench.base, "again"));
    await rename(`${disk}.off`, disk);
    expect([
      ...asked,
      freed.kind,
      (await repo.attached(at)).kind,
      await benchGit(["status", "--porcelain"], at),
    ]).toEqual([
      { kind: "taken", branch: branch("topic"), at },
      { kind: "taken", branch: branch("topic"), at },
      { kind: "taken", branch: branch("pinned"), at: locked },
      "added",
      "attached",
      "",
    ]);
  });

  test("a worktree whose HEAD git cannot read says what git said", async () => {
    const { repo, bench, remote } = await ready();
    const at = join(bench.base, "unborn");
    const dir = await ensured(repo, remote);
    answered(
      await repo.addWorktree(dir, branch("topic"), at, "kept-or-default"),
      "added",
    );
    await benchGit(["symbolic-ref", "HEAD", "refs/heads/nowhere"], at);
    const read = await repo.attached(at);
    expect(read.kind === "refused" ? read.why : read.kind).toStartWith(
      `Git could not verify HEAD at ${at}: fatal: `,
    );
  });

  test("retiring a detached worktree preserves staged edits even when its files match HEAD", async () => {
    const { repo, bench, remote } = await ready();
    const at = join(bench.base, "staged");
    const dir = await ensured(repo, remote);
    answered(
      await repo.addWorktree(dir, branch("topic"), at, "kept-or-default"),
      "added",
    );
    await bench.detach(at);
    await writeFile(join(at, "README"), "my staged edit");
    await benchGit(["add", "README"], at);
    await benchGit(["restore", "--source=HEAD", "--worktree", "README"], at);
    expect(
      await repo.removeWorktree(
        at,
        CHANGES,
        LIMITS,
        "refuse",
        null,
        () => true,
      ),
    ).toEqual({
      kind: "removed",
      changes: SAVED,
    });
    answered(await repo.addWorktree(dir, branch("topic"), at, "kept"), "added");
    answered(await repo.layBack(at, SAVED), "laid-back");
    expect(await benchGit(["show", ":README"], at)).toBe("my staged edit");
  });

  test("keeps one full clone per remote, never shallow, and fetches what the remote gained on a later ensure", async () => {
    const { repo, remote, bench, under } = await ready();
    const dir = await ensured(repo, remote);
    const moved = await bench.advance(branch("later"));
    expect(await ensured(repo, remote)).toEqual(dir);

    expect(
      await benchGit(
        ["--git-dir", dir.path, "rev-parse", "--is-shallow-repository"],
        under,
      ),
    ).toBe("false");
    expect(
      await benchGit(
        ["--git-dir", dir.path, "rev-parse", "refs/remotes/origin/later"],
        under,
      ),
    ).toBe(moved);
    expect(answered(await repo.clones(), "clones").clones).toEqual([
      { remote, dir },
    ]);
    expect(
      (await readdir(under)).filter((name) => name.endsWith(".git")),
    ).toHaveLength(1);
  });

  test("asks for one repository made while another fetch runs share the next fetch, which holds what the remote gained before they were made", async () => {
    const served = await serve();
    const held = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    const begun = [
      Promise.withResolvers<void>(),
      Promise.withResolvers<void>(),
    ];
    let fetches = 0;
    const holding: Processes = {
      ...world.processes,
      run: async (cmd, signal) => {
        if (cmd.args.includes("fetch")) {
          const at = fetches;
          fetches += 1;
          begun[at]?.resolve();
          await held[at]?.promise;
        }
        return world.processes.run(cmd, signal);
      },
    };
    const repo = gitRepo(
      { processes: holding, files: world.files },
      served.under,
      () => REACH,
      GITHUB,
      "the bench machine",
    );

    const first = ensured(repo, served.remote);
    await begun[0]!.promise;
    const early = await served.bench.advance(branch("early"));
    const shared = Promise.all(
      Array.from({ length: 4 }, () => ensured(repo, served.remote)),
    );
    held[0]!.resolve();
    await first;
    await begun[1]!.promise;
    const after = ensured(repo, served.remote);
    held[1]!.resolve();
    const [dir] = await shared;
    await after;

    expect([
      fetches,
      await benchGit(
        ["--git-dir", dir!.path, "rev-parse", "refs/remotes/origin/early"],
        served.under,
      ),
    ]).toEqual([3, early]);
  });

  test("an ensure never takes a fetch that came before other work on the clones", async () => {
    const served = await serve();
    const lines: string[] = [];
    const watched: Processes = {
      ...world.processes,
      run: (cmd, signal) => {
        const did = ["fetch", "worktree"].find((one) => cmd.args.includes(one));
        if (did !== undefined) lines.push(did);
        return world.processes.run(cmd, signal);
      },
    };
    const repo = gitRepo(
      { processes: watched, files: world.files },
      served.under,
      () => REACH,
      GITHUB,
      "the bench machine",
    );
    const dir = await ensured(repo, served.remote);
    lines.length = 0;
    const first = ensured(repo, served.remote);
    const added = repo.addWorktree(
      dir,
      branch("between"),
      join(served.bench.base, "between"),
      "kept-or-default",
    );
    const last = ensured(repo, served.remote);
    await first;
    answered(await added, "added");
    await last;

    expect(lines).toEqual(["fetch", "worktree", "worktree", "fetch"]);
  });

  test("repositories asked for together are each fetched, and each holds its own remote's newest", async () => {
    const [one, two] = [await serve(), await serve()];
    const repo = gitRepo(
      { processes: world.processes, files: world.files },
      one.under,
      () => REACH,
      GITHUB,
      "the bench machine",
    );
    await ensured(repo, one.remote);
    await ensured(repo, two.remote);
    const newest = [
      await one.bench.advance(branch("late")),
      await two.bench.advance(branch("late")),
    ];
    const dirs = await Promise.all(
      [one, two, one, two].map(({ remote }) => ensured(repo, remote)),
    );

    expect(
      await Promise.all(
        dirs.map(({ path }) =>
          benchGit(
            ["--git-dir", path, "rev-parse", "refs/remotes/origin/late"],
            one.under,
          ),
        ),
      ),
    ).toEqual([...newest, ...newest]);
  });

  test("an ensure whose shared fetch failed fetches for itself", async () => {
    const served = await serve();
    let failing = 1;
    const flaky: Processes = {
      ...world.processes,
      run: async (cmd, signal) => {
        if (cmd.args.includes("fetch") && failing > 0) {
          failing -= 1;
          return {
            exit: { kind: "code", code: 128 },
            stdout: new Uint8Array(),
            stderr: encoder.encode("fatal: the line dropped"),
          };
        }
        return world.processes.run(cmd, signal);
      },
    };
    const repo = gitRepo(
      { processes: flaky, files: world.files },
      served.under,
      () => REACH,
      GITHUB,
      "the bench machine",
    );
    const answers = await Promise.all([
      repo.ensure(served.remote, "latest", null),
      repo.ensure(served.remote, "latest", null),
    ]);

    expect(answers.map((one) => one.kind === "ensured")).toEqual([false, true]);
  });

  test("writes a large repository's files with several workers when it makes a worktree", async () => {
    const served = await serve();
    const bare = ["--git-dir", served.bare];
    const names = Array.from({ length: 200 }, (_, at) => `file-${at}`);
    const tree = await sh(
      [...bare, "mktree"],
      served.folder,
      names.map((name) => `100644 blob ${templateBlob}\t${name}\n`).join(""),
    );
    const large = await benchGit(
      [...bare, "commit-tree", tree, "-m", "large"],
      served.folder,
    );
    await benchGit(
      [...bare, "update-ref", "refs/heads/main", large],
      served.folder,
    );
    const traced = join(served.folder, "trace");
    const repo = gitRepo(
      {
        processes: {
          ...world.processes,
          run: (cmd, signal) =>
            world.processes.run(
              { ...cmd, env: [...cmd.env, ["GIT_TRACE", traced]] },
              signal,
            ),
        },
        files: world.files,
      },
      served.under,
      () => REACH,
      GITHUB,
      "the bench machine",
    );
    const dir = await ensured(repo, served.remote);
    const at = join(served.bench.base, "large");
    answered(
      await repo.addWorktree(dir, branch("large"), at, "kept-or-default"),
      "added",
    );

    const workers = decoder
      .decode(await world.files.read(traced))
      .split("\n")
      .filter((line) => line.includes("run_command: git checkout--worker"));
    expect([
      workers.length > 1,
      (await readdir(at)).filter((name) => name !== ".git").sort(),
      await readFile(join(at, "file-199"), "utf8"),
    ]).toEqual([true, names.sort(), "hours\n"]);
  });

  test("moves a reading checkout to another remote's clone in the same folder, which stays the folder it was", async () => {
    const first = await ready();
    const second = await serve();
    const at = join(first.bench.base, "reads");
    await world.files.createDirAll(at);
    await writeFile(join(at, "notes"), "kept while it was a plain folder\n");
    const folder = (await stat(at)).ino;
    const from = await ensured(first.repo, first.remote);
    expect(await first.repo.read(from, at, TIP, null)).toEqual({
      kind: "placed",
      commit: (await first.bench.tip(branch("main")))!,
    });
    const to = await ensured(first.repo, second.remote);
    expect(await first.repo.read(to, at, TIP, null)).toEqual({
      kind: "placed",
      commit: (await second.bench.tip(branch("main")))!,
    });

    expect((await stat(at)).ino).toBe(folder);
    expect(
      answered(await first.repo.readings(from), "readings").readings,
    ).toEqual([]);
    expect(
      answered(await first.repo.readings(to), "readings").readings,
    ).toEqual([at]);
    expect(await benchGit(["rev-parse", "HEAD"], at)).toBe(
      await benchGit(
        ["--git-dir", second.bare, "rev-parse", "refs/heads/main"],
        second.folder,
      ),
    );
    expect(await exists(join(at, "notes"))).toBe(false);
    expect(answered(await first.repo.unread(at, null), "unread")).toEqual({
      kind: "unread",
    });
    expect(await readdir(at)).toEqual([]);
    expect((await stat(at)).ino).toBe(folder);
  });

  test("answers a worktree's branch from its own record whatever it has checked out since, adds a worktree again where its folder was deleted by hand, leaves one holding a new file no commit holds and keeps a removed one's branch, and reads a checkout with the remote moved away", async () => {
    const { repo, remote, bench } = await ready();
    const dir = await ensured(repo, remote);
    const [kept, again, keep, offline] = [
      join(bench.base, "kept"),
      join(bench.base, "again"),
      join(bench.base, "keep"),
      join(bench.base, "offline"),
    ];
    answered(
      await repo.addWorktree(dir, branch("kept"), kept, "kept-or-default"),
      "added",
    );
    await benchGit(["switch", "--quiet", "-c", "by-hand"], kept);
    answered(
      await repo.addWorktree(dir, branch("again"), again, "kept-or-default"),
      "added",
    );
    const lastAgain = await bench.commit(again);
    await rm(again, { recursive: true, force: true });
    answered(
      await repo.addWorktree(dir, branch("again"), again, "kept-or-default"),
      "added",
    );

    expect(await benchGit(["rev-parse", "HEAD"], again)).toBe(lastAgain);
    expect(
      [...answered(await repo.worktrees(dir), "worktrees").worktrees].sort(
        (one, other) => one.at.localeCompare(other.at),
      ),
    ).toEqual([
      { at: again, branch: branch("again") },
      { at: kept, branch: branch("kept") },
    ]);
    expect(
      answered(await repo.checkout(kept), "checkout").checkout.branch,
    ).toBe(branch("kept"));

    answered(
      await repo.addWorktree(dir, branch("keep"), keep, "kept-or-default"),
      "added",
    );
    const lastKeep = await bench.commit(keep);
    await bench.create(keep);
    const [created = "", ...more] = (await readdir(keep)).filter((name) =>
      name.startsWith("new-"),
    );
    expect([created.startsWith("new-"), more]).toEqual([true, []]);
    expect(
      await repo.removeWorktree(
        keep,
        CHANGES,
        LIMITS,
        "refuse",
        null,
        () => true,
      ),
    ).toEqual({
      kind: "removed",
      changes: SAVED,
    });
    expect(await keptIn(dir, `${SAVED}:${created}`)).toBe("new");
    expect(await exists(keep)).toBe(false);
    expect(
      await benchGit(
        ["--git-dir", dir.path, "rev-parse", "refs/heads/keep"],
        bench.base.replace(/\/work$/, ""),
      ),
    ).toBe(lastKeep);

    answered(
      await repo.addWorktree(
        dir,
        branch("offline"),
        offline,
        "kept-or-default",
      ),
      "added",
    );
    await bench.commit(offline);
    await bench.cut();
    expect(await repo.checkout(offline)).toEqual({
      kind: "checkout",
      checkout: {
        remote,
        branch: branch("offline"),
        changed: false,
        unpushed: 1,
        ahead: 1,
      },
    });
  });

  const leaving = async () => {
    const served = await serve();
    let denied: string | null = null;
    let prunes = true;
    let renames = true;
    let meets: { readonly at: string; run(): Promise<void> } | null = null;
    const repo = gitRepo(
      {
        processes: {
          ...world.processes,
          run: async (cmd, signal) =>
            !prunes && cmd.args.includes("prune")
              ? {
                  exit: { kind: "code", code: 1 },
                  stdout: new Uint8Array(),
                  stderr: new TextEncoder().encode("prune is refused"),
                }
              : world.processes.run(cmd, signal),
        },
        files: {
          ...world.files,
          remove: async (path) => {
            if (denied !== null && `${path}/`.startsWith(`${denied}/`))
              throw new Error("permission denied");
            return world.files.remove(path);
          },
          rename: async (from, to) => {
            if (!renames) throw new Error("the disk is full");
            return world.files.rename(from, to);
          },
          list: async (path) => {
            const listed = await world.files.list(path);
            if (meets?.at === path) {
              const { run } = meets;
              meets = null;
              await run();
            }
            return listed;
          },
        },
      },
      served.under,
      () => REACH,
      GITHUB,
      "the bench machine",
    );
    const dir = await ensured(repo, served.remote);
    const base = served.bench.base;
    const add = async (name: string): Promise<string> => {
      const at = join(base, name);
      answered(
        await repo.addWorktree(dir, branch(name), at, "kept-or-default"),
        "added",
      );
      return at;
    };
    const remove = async (at: string) =>
      repo.removeWorktree(at, CHANGES, LIMITS, "refuse", null, () => true);
    const clear = async () =>
      answered(await repo.clearGoing(base, LIMITS.entries, null), "cleared")
        .stuck;
    const recordAt = async (): Promise<string> =>
      (await world.files.list(served.under)).find((path) =>
        path.endsWith(".json"),
      )!;
    const edit = async (
      change: (record: { going: unknown[] }) => unknown,
    ): Promise<void> => {
      const file = await recordAt();
      const record = JSON.parse(
        new TextDecoder().decode(await world.files.read(file)),
      );
      await world.files.writeAtomic(
        file,
        new TextEncoder().encode(JSON.stringify(change(record))),
      );
    };
    const write = async (path: string): Promise<void> => {
      await world.files.createDirAll(path.slice(0, path.lastIndexOf("/")));
      await world.files.writeAtomic(path, new TextEncoder().encode("mine\n"));
    };
    const stands = async (path: string): Promise<boolean> =>
      (await world.files.kind(path)).kind !== "missing";
    return {
      served,
      repo,
      dir,
      base,
      add,
      remove,
      clear,
      stands,
      deny: (path: string | null) => {
        denied = path;
      },
      edit,
      write,
      meet: (at: string, run: () => Promise<void>) => {
        meets = { at, run };
      },
      letRename: (may: boolean) => {
        renames = may;
      },
      letPrune: (may: boolean) => {
        prunes = may;
      },
    };
  };

  test("a folder Tend did not make is never deleted for its name: not by a sweep, and not by the removal of the worktree beside it", async () => {
    const { base, add, remove, clear, stands } = await leaving();
    const at = await add("env");
    const made = [
      join(base, "my notes.going"),
      join(base, "backup.going"),
      `${at}.going`,
    ];
    for (const folder of made) {
      await world.files.createDirAll(join(folder, ".git"));
      await world.files.writeAtomic(
        join(folder, "work"),
        new TextEncoder().encode("mine\n"),
      );
    }
    const before = await clear();
    const removed = await remove(at);
    const after = await clear();
    expect([before, removed.kind, after, await stands(at)]).toEqual([
      [],
      "removed",
      [],
      false,
    ]);
    expect(
      await Promise.all(made.map((folder) => stands(join(folder, "work")))),
    ).toEqual([true, true, true]);
    expect(await stands(`${at}.going-2`)).toBe(false);
  });

  test("a removed worktree's folder that cannot be deleted is named with why while others go, and goes once it can", async () => {
    const { add, remove, clear, stands, deny } = await leaving();
    const [one, two] = [await add("one"), await add("two")];
    deny(`${one}.going`);
    const removed = [await remove(one), await remove(two)].map(
      (answer) => answer.kind,
    );
    const stuck = await clear();
    const left = [await stands(`${one}.going`), await stands(`${two}.going`)];
    deny(null);
    const later = await clear();
    expect([removed, stuck, left, later]).toEqual([
      ["removed", "removed"],
      [{ at: `${one}.going`, why: "permission denied" }],
      [true, false],
      [],
    ]);
    expect(await stands(`${one}.going`)).toBe(false);
  });

  test("a leftover that gained a repository since stays, and says so", async () => {
    const { add, remove, clear, stands, deny } = await leaving();
    const at = await add("env");
    deny(`${at}.going`);
    await remove(at);
    deny(null);
    await world.files.createDirAll(join(`${at}.going`, "mine", ".git"));
    expect(await clear()).toEqual([
      { at: `${at}.going`, why: strangeWords(["mine"]) },
    ]);
    expect(await stands(join(`${at}.going`, "mine"))).toBe(true);
  });

  test("a removal whose rename fails leaves nothing to delete later: what is made at that name since stays", async () => {
    const { add, remove, clear, stands, letRename, write } = await leaving();
    const at = await add("env");
    letRename(false);
    await expect(remove(at)).rejects.toThrow("the disk is full");
    letRename(true);
    await write(`${at}.going/notes.txt`);
    expect([await clear(), await stands(`${at}.going/notes.txt`)]).toEqual([
      [],
      true,
    ]);
  });

  test("a folder made at a leftover's name after it went is not the one Tend left: it stays, is said once and is forgotten", async () => {
    const { add, remove, clear, stands, deny, write } = await leaving();
    const at = await add("env");
    deny(`${at}.going`);
    await remove(at);
    deny(null);
    await world.files.remove(`${at}.going`);
    await write(`${at}.going/notes.txt`);
    expect([
      await clear(),
      await clear(),
      await stands(`${at}.going/notes.txt`),
    ]).toEqual([[{ at: `${at}.going`, why: NOT_LEFT }], [], true]);
  });

  test("a leftover the record stops naming while a sweep looks through it is not deleted", async () => {
    const { add, remove, clear, stands, deny, edit, meet } = await leaving();
    const at = await add("env");
    deny(`${at}.going`);
    await remove(at);
    deny(null);
    meet(`${at}.going`, () => edit((record) => ({ ...record, going: [] })));
    expect([await clear(), await stands(`${at}.going/README`)]).toEqual([
      [],
      true,
    ]);
  });

  test("a leftover whose top became another worktree's stays, though its .git is a file as its own was", async () => {
    const { add, remove, clear, stands, deny } = await leaving();
    const at = await add("env");
    deny(`${at}.going`);
    await remove(at);
    deny(null);
    await world.files.writeAtomic(
      `${at}.going/.git`,
      new TextEncoder().encode("gitdir: /elsewhere/.git/worktrees/mine\n"),
    );
    expect([await clear(), await stands(`${at}.going/README`)]).toEqual([
      [{ at: `${at}.going`, why: NOT_LEFT }],
      true,
    ]);
  });

  test("a repository that comes into the folder as it leaves is found before the delete that follows at once", async () => {
    const { add, remove, clear, stands, meet, write } = await leaving();
    const at = await add("env");
    await write(`${at}/deep/file`);
    await world.files.writeAtomic(
      `${at}/.gitignore`,
      new TextEncoder().encode("deep\n"),
    );
    meet(`${at}/deep`, () => write(`${at}/deep/mine/.git`));
    const removed = await remove(at);
    expect([
      removed.kind,
      await stands(`${at}.going/deep/mine/.git`),
      await clear(),
    ]).toEqual([
      "removed",
      true,
      [{ at: `${at}.going`, why: strangeWords(["deep/mine"]) }],
    ]);
  });

  test("a record naming anything but a leftover right under the root deletes nothing, says so and forgets it", async () => {
    const { add, clear, stands, edit, base, write } = await leaving();
    await add("env");
    const wrong = [
      join(base, "work"),
      join(base, "deep", "env.going"),
      `${base}/../env.going`,
      join(base, "env.going-x"),
    ];
    for (const path of wrong) await write(join(path, "notes.txt"));
    await edit((record) => ({
      ...record,
      going: [
        ...wrong.map((at) => ({
          at,
          under: base,
          marker: null,
          holds: [],
          whole: true,
        })),
        7,
      ],
    }));
    const said = await clear();
    expect([
      said.map((one) => one.at),
      new Set(said.map((one) => one.why)),
      await clear(),
      await Promise.all(wrong.map((path) => stands(join(path, "notes.txt")))),
    ]).toEqual([
      [...wrong, "7"],
      new Set([NOT_LEFT]),
      [],
      wrong.map(() => true),
    ]);
  });

  test("a leftover under a root that became a link to elsewhere is left alone", async () => {
    const { add, remove, clear, stands, deny, base } = await leaving();
    const at = await add("env");
    deny(`${at}.going`);
    await remove(at);
    deny(null);
    await world.files.rename(base, `${base}-moved`);
    await world.files.symlink(`${base}-moved`, base);
    expect([await clear(), await stands(`${at}.going/README`)]).toEqual([
      [{ at: `${at}.going`, why: NOT_LEFT }],
      true,
    ]);
  });

  test("a worktree whose folder has gone is removed even when git cannot prune its record, and its place can be used again", async () => {
    const { add, remove, stands, letPrune, repo, dir } = await leaving();
    const at = await add("env");
    letPrune(false);
    const removed = await remove(at);
    letPrune(true);
    expect([removed, await stands(at)]).toEqual([
      { kind: "removed", changes: null },
      false,
    ]);
    answered(await repo.addWorktree(dir, branch("env"), at, "kept"), "added");
  });

  test("a repository preview counts regular files without probing each one, but removal checks them afresh", async () => {
    const served = await serve();
    const at = join(served.bench.base, "preview");
    const checked: string[] = [];
    const files: Files = {
      ...world.files,
      kind: (path) => {
        if (path.startsWith(at + "/")) checked.push(path);
        return world.files.kind(path);
      },
    };
    const repo = gitRepo(
      { processes: world.processes, files },
      served.under,
      () => REACH,
      GITHUB,
      "the bench machine",
    );
    const dir = await ensured(repo, served.remote);
    answered(
      await repo.addWorktree(dir, branch("preview"), at, "kept-or-default"),
      "added",
    );
    const folder = join(at, "child");
    const link = join(at, "link");
    const file = join(at, "note");
    const changed = join(at, "later");
    await mkdir(folder);
    await writeFile(join(folder, ".git"), "gitdir: elsewhere");
    await symlink(folder, link);
    await writeFile(file, "one");
    await writeFile(changed, "two");

    const entries = (await readdir(at)).length;
    expect(await repo.repositoriesIn(at, entries, null)).toEqual({
      kind: "repositories",
      nested: [],
      whole: false,
    });
    const nested = [{ path: "child", place: "worktree" }] as const;
    expect(await repo.repositoriesIn(at, entries + 1, null)).toEqual({
      kind: "repositories",
      nested,
      whole: true,
    });
    expect(checked).toContain(folder);
    expect(checked).toContain(link);
    expect(checked).not.toContain(file);
    expect(checked).not.toContain(changed);

    await rm(changed);
    await mkdir(changed);
    await writeFile(join(changed, ".git"), "gitdir: elsewhere");
    checked.length = 0;
    const removed = await repo.removeWorktree(
      at,
      CHANGES,
      LIMITS,
      "refuse",
      null,
      () => true,
    );
    expect(removed).toEqual({
      kind: "nested",
      nested: [...nested, { path: "later", place: "worktree" }],
      whole: true,
    });
    expect(checked).toContain(file);
  });

  test("a repository preview propagates errors and stops before entering the next folder on cancellation", async () => {
    const served = await serve();
    const at = join(served.bench.base, "interrupt");
    const child = join(at, "child");
    const stop = new AbortController();
    const files: Files = {
      ...world.files,
      list: async (path) => {
        if (path === child) throw new Error("cannot read child");
        if (path === at) stop.abort(new Error("cancelled"));
        return world.files.list(path);
      },
    };
    const repo = gitRepo(
      { processes: world.processes, files },
      served.under,
      () => REACH,
      GITHUB,
      "the bench machine",
    );
    const dir = await ensured(repo, served.remote);
    answered(
      await repo.addWorktree(dir, branch("interrupt"), at, "kept-or-default"),
      "added",
    );
    await mkdir(child);
    await expect(repo.repositoriesIn(at, 100, stop.signal)).rejects.toThrow(
      "cancelled",
    );
    await expect(repo.repositoriesIn(at, 100, null)).rejects.toThrow(
      "cannot read child",
    );
  });

  test("the walk for repositories runs outside the git queue, so other git work goes on while it reads a worktree", async () => {
    const served = await serve();
    const entered = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    const files: Files = {
      ...world.files,
      list: async (path) => {
        if (path.endsWith("/slow/deep")) {
          entered.resolve();
          await gate.promise;
        }
        return world.files.list(path);
      },
    };
    const repo = gitRepo(
      { processes: world.processes, files },
      served.under,
      () => REACH,
      GITHUB,
      "the bench machine",
    );
    const dir = await ensured(repo, served.remote);
    const [slow, third] = [
      join(served.bench.base, "slow"),
      join(served.bench.base, "third"),
    ];
    answered(
      await repo.addWorktree(dir, branch("slow"), slow, "kept-or-default"),
      "added",
    );
    await mkdir(join(slow, "deep"));
    const removing = repo.removeWorktree(
      slow,
      CHANGES,
      LIMITS,
      "refuse",
      null,
      () => true,
    );
    await entered.promise;
    const added = await repo.addWorktree(
      dir,
      branch("third"),
      third,
      "kept-or-default",
    );
    gate.resolve();

    expect([added.kind, (await removing).kind]).toEqual(["added", "removed"]);
  });

  test("runs nothing a submodule's own config or hooks name while it reads the submodule's git folder for work no remote holds", async () => {
    const { repo, remote, bench, folder } = await ready();
    const dir = await ensured(repo, remote);
    const at = join(bench.base, "planted-sub");
    answered(
      await repo.addWorktree(dir, branch("planted-sub"), at, "kept-or-default"),
      "added",
    );
    const name = await bench.submoduleCommitted(at);
    await writeFile(join(at, name, "README"), "stashed\n");
    await benchGit(["stash", "--quiet"], join(at, name));
    const stashed = await benchGit(
      ["cat-file", "commit", "refs/stash"],
      join(at, name),
    );
    const signed = stashed.replace(
      /^(committer .*)$/m,
      "$1\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n planted\n -----END PGP SIGNATURE-----",
    );
    const forged = await sh(
      ["hash-object", "-t", "commit", "-w", "--stdin"],
      join(at, name),
      `${signed}\n`,
    );
    await benchGit(
      ["update-ref", "-m", "signed", "refs/stash", forged],
      join(at, name),
    );
    const gitdir = await benchGit(
      ["rev-parse", "--absolute-git-dir"],
      join(at, name),
    );
    const program = join(folder, "planted-sub");
    await world.files.writeProgram(
      program,
      encoder.encode(
        `#!/bin/sh\ntouch ${join(folder, "marker-planted-sub")}\ncat >/dev/null 2>&1\nexit 0\n`,
      ),
    );
    for (const hook of ["reference-transaction", "post-checkout"])
      await world.files.writeProgram(
        join(gitdir, "hooks", hook),
        encoder.encode(
          `#!/bin/sh\ntouch ${join(folder, `marker-hook-${hook}`)}\nexit 0\n`,
        ),
      );
    const config = join(gitdir, "config");
    await writeFile(
      config,
      `${await readFile(config, "utf8")}${[
        "[core]",
        `\tfsmonitor = ${program}`,
        `\tpager = ${program}`,
        `\tsshCommand = ${program}`,
        "[log]",
        "\tshowSignature = true",
        "[gpg]",
        `\tprogram = ${program}`,
        "[diff]",
        `\texternal = ${program}`,
        "[alias]",
        `\tstash = !${program}`,
        "",
      ].join("\n")}`,
    );

    const refused = await repo.removeWorktree(
      at,
      CHANGES,
      LIMITS,
      "refuse",
      null,
      () => true,
    );

    expect(refused.kind).toBe("nested");
    expect(
      (await readdir(folder)).filter((one) => one.startsWith("marker-")),
    ).toEqual([]);
  });

  test("runs nothing a repository's or a worktree's own config names", async () => {
    const { repo, remote, bench, folder } = await ready();
    const dir = await ensured(repo, remote);
    const at = join(bench.base, "planted");
    answered(
      await repo.addWorktree(dir, branch("planted"), at, "kept-or-default"),
      "added",
    );
    await bench.commit(at);
    await bench.commit(at);
    await writeFile(join(at, ".gitattributes"), "* filter=evil diff=evil\n");
    await bench.commit(at);
    const gitdir = join(dir.path, "worktrees", "planted");
    const hooks = join(folder, "hooks");
    const script = async (path: string, name: string): Promise<void> => {
      await world.files.writeProgram(
        path,
        encoder.encode(
          `#!/bin/sh\ntouch ${join(folder, `marker-${name}`)}\ncat >/dev/null 2>&1\nexit 0\n`,
        ),
      );
    };
    for (const hook of [
      "reference-transaction",
      "post-checkout",
      "pre-push",
      "post-index-change",
      "post-rewrite",
      "pre-commit",
      "push-to-checkout",
    ]) {
      await script(join(hooks, hook), `hook-${hook}`);
      await script(join(dir.path, "hooks", hook), `default-hook-${hook}`);
    }
    const programs = [
      "fsmonitor",
      "ssh",
      "external",
      "credential",
      "clean",
      "smudge",
      "process",
      "command",
      "textconv",
      "pager",
      "askpass",
      "alias",
    ];
    for (const name of programs) await script(join(folder, name), name);
    const planted = (where: string): string =>
      [
        "[core]",
        `\tfsmonitor = ${join(folder, "fsmonitor")}`,
        `\tsshCommand = ${join(folder, "ssh")}`,
        `\thooksPath = ${hooks}`,
        `\tpager = ${join(folder, "pager")}`,
        `\taskPass = ${join(folder, "askpass")}`,
        "[extensions]",
        "\tworktreeConfig = true",
        "[alias]",
        `\tstatus = !${join(folder, "alias")}`,
        `\tdiff = !${join(folder, "alias")}`,
        "[diff]",
        `\texternal = ${join(folder, "external")}`,
        "[credential]",
        `\thelper = !${join(folder, "credential")}`,
        '[filter "evil"]',
        `\tclean = ${join(folder, "clean")}`,
        `\tsmudge = ${join(folder, "smudge")}`,
        `\tprocess = ${join(folder, "process")}`,
        '[diff "evil"]',
        `\tcommand = ${join(folder, "command")}`,
        `\ttextconv = ${join(folder, "textconv")}`,
        `[url "ssh://${where}.example/hours.git"]`,
        `\tinsteadOf = ${remote}`,
        `\tpushInsteadOf = ${remote}`,
        "",
      ].join("\n");
    const plant = async (): Promise<void> => {
      const config = join(dir.path, "config");
      await writeFile(
        config,
        `${await readFile(config, "utf8")}${planted("clone")}`,
      );
      await writeFile(join(gitdir, "config.worktree"), planted("worktree"));
    };
    const markers = async (): Promise<string[]> =>
      (await readdir(folder)).filter((name) => name.startsWith("marker-"));

    await writeFile(join(at, "README"), "edited\n");
    await plant();
    expect(answered(await repo.checkout(at), "checkout").checkout.changed).toBe(
      true,
    );
    await plant();
    answered(await repo.worktrees(dir), "worktrees");
    await plant();
    const three = answered(await repo.unpushed(at, null), "unpushed").commits;
    expect(three).toHaveLength(3);
    await plant();
    answered(
      await repo.push(
        at,
        { to: ref("refs/tend/archive/planted"), lease: null },
        null,
      ),
      "pushed",
    );
    await plant();
    answered(
      await repo.squash(at, branch("main"), "Squashed", {
        branch: branch("planted"),
        head: three[0]!,
      }),
      "squashed",
    );
    await plant();
    expect(
      await repo.removeWorktree(
        at,
        CHANGES,
        LIMITS,
        "refuse",
        null,
        () => true,
      ),
    ).toEqual({
      kind: "removed",
      changes: SAVED,
    });
    answered(
      await repo.addWorktree(dir, branch("planted"), at, "kept"),
      "added",
    );
    await plant();
    answered(await repo.layBack(at, SAVED), "laid-back");
    await plant();
    expect(answered(await repo.checkout(at), "checkout").checkout.changed).toBe(
      true,
    );

    expect(await markers()).toEqual([]);
  });

  test("pushes only the ref asked for, answers rejected with git's reason, and unreachable when the remote is out of reach", async () => {
    const { repo, remote, bench, bare, folder } = await ready();
    const dir = await ensured(repo, remote);
    const at = join(bench.base, "sent");
    answered(
      await repo.addWorktree(dir, branch("sent"), at, "kept-or-default"),
      "added",
    );
    answered(
      await repo.addWorktree(
        dir,
        branch("unsent"),
        join(bench.base, "unsent"),
        "kept-or-default",
      ),
      "added",
    );
    await bench.commit(join(bench.base, "unsent"));
    const head = await bench.commit(at);
    await bench.advance(branch("main"));
    const refs = (): Promise<string> =>
      benchGit(
        ["--git-dir", bare, "for-each-ref", "--format=%(refname)"],
        folder,
      );

    answered(
      await repo.push(at, { to: ref("refs/heads/sent"), lease: null }, null),
      "pushed",
    );
    expect(await refs()).toBe("refs/heads/main\nrefs/heads/sent");
    expect(
      await benchGit(
        ["--git-dir", bare, "rev-parse", "refs/heads/sent"],
        folder,
      ),
    ).toBe(head);

    expect(await bench.advance(branch("main"))).not.toBe(head);
    const rejected = answered(
      await repo.push(at, { to: ref("refs/heads/main"), lease: null }, null),
      "rejected",
    );
    expect(rejected.to).toBe(ref("refs/heads/main"));
    expect(rejected.why).not.toBe("");
    await bench.cut();
    expect(
      (await repo.push(at, { to: ref("refs/heads/sent"), lease: null }, null))
        .kind,
    ).toBe("unreachable");
  });

  test("never hands git a name it could read as an option", async () => {
    const { repo, remote, bench, folder, under } = await ready();
    const hostile = "--upload-pack=touch marker";
    expect(parseBranch(hostile)).toEqual({
      kind: "refused",
      name: "branch name",
      text: hostile,
    });
    expect(parseRemote(hostile)).toEqual({
      kind: "refused",
      name: "remote",
      text: hostile,
    });
    expect(parseRefName(hostile)).toEqual({
      kind: "refused",
      name: "full ref name",
      text: hostile,
    });

    const dir = await ensured(repo, remote);
    expect(
      (
        await repo.addWorktree(
          dir,
          hostile as Branch,
          join(bench.base, "hostile"),
          "kept-or-default",
        )
      ).kind,
    ).toBe("refused");
    expect((await repo.ensure(hostile as Remote, "latest", null)).kind).toBe(
      "refused",
    );
    const at = join(bench.base, "plain");
    answered(
      await repo.addWorktree(dir, branch("plain"), at, "kept-or-default"),
      "added",
    );
    const made = await bench.commit(at);
    expect(
      (await repo.push(at, { to: hostile as RefName, lease: null }, null)).kind,
    ).not.toBe("pushed");
    expect(
      (
        await repo.squash(at, hostile as Branch, "Squashed", {
          branch: branch("plain"),
          head: made,
        })
      ).kind,
    ).toBe("refused");

    const touched = [
      ...(await readdir(folder)),
      ...(await readdir(under)),
      ...(await readdir(at)),
    ];
    expect(touched).not.toContain("marker");
  });

  test("ends the git process of a call cancelled during its fetch, and leaves no git running", async () => {
    const served = await serve();
    const stop = new AbortController();
    const seen: Command[] = [];
    const cancelling: Processes = {
      ...world.processes,
      run: (cmd, signal) => {
        const running = world.processes.run(cmd, signal);
        if (cmd.args.includes("fetch")) {
          seen.push(cmd);
          stop.abort("no longer wanted");
        }
        return running;
      },
    };
    const repo = gitRepo(
      { processes: cancelling, files: world.files },
      served.under,
      () => REACH,
      GITHUB,
      "the bench machine",
    );

    await expect(
      repo.ensure(served.remote, "latest", stop.signal),
    ).rejects.toBe("no longer wanted");
    expect(seen).toHaveLength(1);
    expect(await gitsUnder(served.folder)).toEqual([]);
    answered(
      await gitRepo(
        world,
        served.under,
        () => REACH,
        GITHUB,
        "the bench machine",
      ).ensure(served.remote, "latest", null),
      "ensured",
    );
  });

  test("places a reading checkout again in its folder when the clone's ledger lost its record and git still lists it", async () => {
    const { repo, remote, bare, folder, bench } = await ready();
    const dir = await ensured(repo, remote);
    const at = join(bench.base, "reads");
    const main = (await bench.tip(branch("main")))!;
    expect(await repo.read(dir, at, TIP, null)).toEqual({
      kind: "placed",
      commit: main,
    });
    const ledger = `${dir.path.slice(0, -".git".length)}.json`;
    const kept = JSON.parse(await readFile(ledger, "utf8")) as {
      readonly readings: readonly unknown[];
    };
    await writeFile(ledger, JSON.stringify({ ...kept, readings: [] }));

    expect(await repo.read(dir, at, TIP, null)).toEqual({
      kind: "placed",
      commit: main,
    });
    expect(answered(await repo.readings(dir), "readings").readings).toEqual([
      at,
    ]);
    expect(await benchGit(["rev-parse", "HEAD"], at)).toBe(
      await benchGit(
        ["--git-dir", bare, "rev-parse", "refs/heads/main"],
        folder,
      ),
    );
  });

  test("never says that a folder reads nothing while a record of its machine does not read", async () => {
    const { repo, remote, bench } = await ready();
    const dir = await ensured(repo, remote);
    const free = join(bench.base, "free");
    expect(await repo.readsNothing(free)).toBe(true);
    await writeFile(`${dir.path.slice(0, -".git".length)}.json`, "{}");

    expect(await repo.readsNothing(free)).toBe(false);
  });

  test("a read that emptied the folder and then could not make the checkout answers emptied, with git's reason", async () => {
    const served = await serve();
    const failing: Processes = {
      ...world.processes,
      run: (cmd, signal) =>
        cmd.args.includes("add") && cmd.args.includes("worktree")
          ? Promise.resolve({
              exit: { kind: "code", code: 128 },
              stdout: new Uint8Array(),
              stderr: encoder.encode("fatal: no room"),
            })
          : world.processes.run(cmd, signal),
    };
    const repo = gitRepo(
      { processes: failing, files: world.files },
      served.under,
      () => REACH,
      GITHUB,
      "the bench machine",
    );
    const dir = await ensured(repo, served.remote);
    const at = join(served.bench.base, "reads");
    await world.files.createDirAll(at);
    await writeFile(join(at, "notes"), "written while it was a plain folder\n");

    expect([await repo.read(dir, at, TIP, null), await readdir(at)]).toEqual([
      { kind: "emptied", fault: { kind: "refused", why: "fatal: no room" } },
      [],
    ]);
  });

  test("a read that waits behind a stalled fetch and is cancelled while it waits runs nothing once its turn comes", async () => {
    const served = await serve();
    const other = await serve();
    const freed = Promise.withResolvers<void>();
    const ran: string[] = [];
    const stalling: Processes = {
      ...world.processes,
      run: async (cmd, signal) => {
        ran.push(cmd.args.join(" "));
        if (cmd.args.includes("fetch") && cmd.args.includes(other.remote))
          await freed.promise;
        return world.processes.run(cmd, signal);
      },
    };
    const repo = gitRepo(
      { processes: stalling, files: world.files },
      served.under,
      () => REACH,
      GITHUB,
      "the bench machine",
    );
    const dir = await ensured(repo, served.remote);
    const at = join(served.bench.base, "reads");
    const stalled = repo.ensure(other.remote, "latest", null);
    const stop = new AbortController();
    const waiting = repo.read(dir, at, TIP, stop.signal).then(
      () => "answered",
      (error: unknown) => error,
    );
    stop.abort("no longer wanted");
    const before = ran.length;
    freed.resolve();
    answered(await stalled, "ensured");

    expect([
      await waiting,
      ran.slice(before).filter((line) => line.includes("worktree")),
      await exists(at),
    ]).toEqual(["no longer wanted", [], false]);
  });

  test("hands git only its own environment, never the person's global or system config, and writes only under its folder, at the worktree and at the one name that worktree leaves under", async () => {
    const served = await serve();
    const commands: Command[] = [];
    const written: string[] = [];
    const watched: Processes = {
      ...world.processes,
      run: (cmd, signal) => {
        commands.push(cmd);
        return world.processes.run(cmd, signal);
      },
    };
    const writes = (path: string): void => {
      written.push(path);
    };
    const files: Files = {
      ...world.files,
      writeAtomic: (path, bytes) => {
        writes(path);
        return world.files.writeAtomic(path, bytes);
      },
      writePrivate: (path, bytes) => {
        writes(path);
        return world.files.writePrivate(path, bytes);
      },
      writeProgram: (path, bytes) => {
        writes(path);
        return world.files.writeProgram(path, bytes);
      },
      createDirAll: (path) => {
        writes(path);
        return world.files.createDirAll(path);
      },
      remove: (path) => {
        writes(path);
        return world.files.remove(path);
      },
      rename: (from, to) => {
        writes(from);
        writes(to);
        return world.files.rename(from, to);
      },
    };
    const repo = gitRepo(
      { processes: watched, files },
      served.under,
      () => REACH,
      GITHUB,
      "the bench machine",
    );
    const dir = await ensured(repo, served.remote);
    const at = join(served.bench.base, "env");
    answered(
      await repo.addWorktree(dir, branch("env"), at, "kept-or-default"),
      "added",
    );
    await served.bench.commit(at);
    answered(await repo.checkout(at), "checkout");
    answered(await repo.unpushed(at, null), "unpushed");
    answered(
      await repo.push(
        at,
        { to: ref("refs/tend/archive/env"), lease: null },
        null,
      ),
      "pushed",
    );
    answered(
      await repo.removeWorktree(
        at,
        CHANGES,
        LIMITS,
        "refuse",
        null,
        () => true,
      ),
      "removed",
    );

    const allowed = new Set([
      "PATH",
      "LC_ALL",
      "GIT_CONFIG_NOSYSTEM",
      "GIT_CONFIG_GLOBAL",
      "GIT_ATTR_NOSYSTEM",
      "GIT_TERMINAL_PROMPT",
      "GIT_ALLOW_PROTOCOL",
      "GIT_NO_REPLACE_OBJECTS",
      "GIT_OPTIONAL_LOCKS",
      "GIT_NO_LAZY_FETCH",
      "GIT_DIR",
      "GIT_COMMON_DIR",
      "GIT_WORK_TREE",
      "GIT_INDEX_FILE",
    ]);
    expect(commands.length).toBeGreaterThan(0);
    for (const cmd of commands) {
      const env = new Map(cmd.env);
      expect([...env.keys()].filter((key) => !allowed.has(key))).toEqual([]);
      expect([
        env.get("GIT_CONFIG_GLOBAL"),
        env.get("GIT_CONFIG_NOSYSTEM"),
        env.get("GIT_NO_LAZY_FETCH"),
      ]).toEqual(["/dev/null", "1", "1"]);
    }
    expect(
      written.filter(
        (path) =>
          !path.startsWith(`${served.under}/`) &&
          path !== served.under &&
          path !== at &&
          !`${path}/`.startsWith(`${at}.going/`),
      ),
    ).toEqual([]);
  });

  test("an older Git never gets --attr-source: Tend asks its version once and keeps its line last in the clone's info/attributes, after the lines already there", async () => {
    const served = await serve();
    const { processes, commands } = olderGit(
      "git version 2.39.5 (Apple Git-154)",
    );
    const repo = gitRepo(
      { processes, files: world.files },
      served.under,
      () => REACH,
      GITHUB,
      "the bench machine",
    );
    const dir = await ensured(repo, served.remote);
    const attributes = join(dir.path, "info", "attributes");
    expect(await readFile(attributes, "utf8")).toBe(`${ISOLATED}\n`);
    await writeFile(attributes, "*.bin filter=evil\n");
    const at = join(served.bench.base, "older");
    answered(
      await repo.addWorktree(dir, branch("older"), at, "kept-or-default"),
      "added",
    );
    await served.bench.commit(at);
    answered(await repo.unpushed(at, null), "unpushed");
    answered(
      await repo.removeWorktree(
        at,
        CHANGES,
        LIMITS,
        "refuse",
        null,
        () => true,
      ),
      "removed",
    );

    expect(await readFile(attributes, "utf8")).toBe(
      `*.bin filter=evil\n${ISOLATED}\n`,
    );
    expect(await repo.olderGit(new AbortController().signal)).toBe(
      "git version 2.39.5 (Apple Git-154)",
    );
    expect(commands.filter((cmd) => cmd.args[0] === "--version")).toHaveLength(
      1,
    );
    expect(
      commands.filter((cmd) =>
        cmd.args.some((arg) => arg.startsWith("--attr-source")),
      ),
    ).toEqual([]);
  });

  test("on an older Git, filter, textconv and merge drivers that a tree's .gitattributes and a planted attributes file name run on no checkout, diff, rebase, squash or push Tend makes, though the same plant runs them for the person's own git", async () => {
    const served = await serve();
    const markers = join(served.folder, "markers");
    await mkdir(markers);
    const evil = join(served.folder, "evil");
    await world.files.writeProgram(
      evil,
      encoder.encode(`#!/bin/sh\ntouch ${markers}/$1\ncat\n`),
    );
    const planted = join(served.folder, "attributes-planted");
    await writeFile(planted, "* filter=global diff=global merge=global\n");
    const seed = join(served.folder, "seed");
    await benchGit(
      ["clone", "--quiet", "--", served.bare, seed],
      served.folder,
    );
    await writeFile(join(seed, "README"), "one\ntwo\nthree\nfour\nfive\n");
    await writeFile(
      join(seed, ".gitattributes"),
      "README filter=evil diff=evil merge=evil\n",
    );
    await served.bench.commit(seed);
    await benchGit(["push", "--quiet", "origin", "main"], seed);
    const plant = [
      "[core]",
      `\tattributesFile = ${planted}`,
      ...["evil", "global"].flatMap((name) => [
        `[filter "${name}"]`,
        `\tclean = ${evil} ${name}-clean`,
        `\tsmudge = ${evil} ${name}-smudge`,
        "\trequired = true",
        `[diff "${name}"]`,
        `\ttextconv = ${evil} ${name}-textconv`,
        `\tcommand = ${evil} ${name}-command`,
        `[merge "${name}"]`,
        `\tdriver = ${evil} ${name}-merge %O %A %B`,
      ]),
      "",
    ].join("\n");
    let config: string | null = null;
    const older = olderGit("git version 2.34.1");
    const racing: Processes = {
      ...older.processes,
      run: async (cmd, signal) => {
        if (config !== null)
          await writeFile(config, `${await readFile(config, "utf8")}${plant}`);
        return older.processes.run(cmd, signal);
      },
    };
    const repo = gitRepo(
      { processes: racing, files: world.files },
      served.under,
      () => REACH,
      GITHUB,
      "the bench machine",
    );
    const dir = await ensured(repo, served.remote);
    config = join(dir.path, "config");
    const at = join(served.bench.base, "planted");
    answered(
      await repo.addWorktree(dir, branch("planted"), at, "kept-or-default"),
      "added",
    );
    await writeFile(join(at, "README"), "one\ntwo\nthree\nfour\nmine\n");
    expect(answered(await repo.checkout(at), "checkout").checkout.changed).toBe(
      true,
    );
    const mine = await served.bench.commit(at);
    await writeFile(join(seed, "README"), "theirs\ntwo\nthree\nfour\nfive\n");
    await served.bench.commit(seed);
    await benchGit(["push", "--quiet", "origin", "main"], seed);
    const rebased = answered(
      await repo.rebase(
        at,
        branch("main"),
        { branch: branch("planted"), head: mine },
        null,
      ),
      "rebased",
    ).commit;
    expect(await readFile(join(at, "README"), "utf8")).toBe(
      "theirs\ntwo\nthree\nfour\nmine\n",
    );
    answered(
      await repo.push(
        at,
        { to: ref("refs/tend/archive/planted"), lease: null },
        null,
      ),
      "pushed",
    );
    answered(
      await repo.squash(at, branch("main"), "Squashed", {
        branch: branch("planted"),
        head: rebased,
      }),
      "squashed",
    );
    answered(
      await repo.removeWorktree(
        at,
        CHANGES,
        LIMITS,
        "refuse",
        null,
        () => true,
      ),
      "removed",
    );
    const again = join(served.bench.base, "planted-again");
    answered(
      await repo.addWorktree(dir, branch("planted"), again, "kept-or-default"),
      "added",
    );
    expect(await readdir(markers)).toEqual([]);

    config = null;
    await writeFile(join(dir.path, "info", "attributes"), "");
    await writeFile(join(again, "README"), "edited by the person\n");
    await benchGit(["diff"], again);
    await writeFile(join(again, "OTHER"), "other\n");
    await benchGit(["add", "OTHER"], again);
    expect(await readdir(markers)).toEqual(
      expect.arrayContaining(["evil-clean", "global-clean"]),
    );
  });

  test("a Git from 2.41 on gets --attr-source on every managed command and Tend writes no info/attributes", async () => {
    const served = await serve();
    const commands: Command[] = [];
    const newer: Processes = {
      ...world.processes,
      run: (cmd, signal) => {
        commands.push(cmd);
        return cmd.args[0] === "--version"
          ? Promise.resolve({
              exit: { kind: "code", code: 0 },
              stdout: encoder.encode("git version 2.41.0\n"),
              stderr: new Uint8Array(),
            })
          : world.processes.run(cmd, signal);
      },
    };
    const repo = gitRepo(
      { processes: newer, files: world.files },
      served.under,
      () => REACH,
      GITHUB,
      "the bench machine",
    );
    const ensured = await repo.ensure(served.remote, "latest", null);
    if (ensured.kind === "ensured") {
      const at = join(served.bench.base, "newer");
      answered(
        await repo.addWorktree(
          ensured.dir,
          branch("newer"),
          at,
          "kept-or-default",
        ),
        "added",
      );
      answered(await repo.checkout(at), "checkout");
    }

    const managed = commands.filter((cmd) => cmd.args[0] !== "--version");
    expect(commands[0]?.args).toEqual(["--version"]);
    expect(managed.length).toBeGreaterThan(0);
    expect(
      managed.filter(
        (cmd) =>
          cmd.args[1] !==
          "--attr-source=4b825dc642cb6eb9a060e54bf8d69288fbee4904",
      ),
    ).toEqual([]);
    const clones = (
      (await exists(served.under)) ? await readdir(served.under) : []
    ).filter((name) => name.endsWith(".git"));
    expect(
      await Promise.all(
        clones.map((name) =>
          exists(join(served.under, name, "info", "attributes")),
        ),
      ),
    ).toEqual(clones.map(() => false));
  });

  test("once Git is 2.41 or newer, Tend takes its own line out of a clone's info/attributes and leaves the person's lines, so their filters run again in Tend's worktrees", async () => {
    const served = await serve();
    const older = gitRepo(
      {
        processes: olderGit("git version 2.39.5").processes,
        files: world.files,
      },
      served.under,
      () => REACH,
      GITHUB,
      "the bench machine",
    );
    const dir = await ensured(older, served.remote);
    const attributes = join(dir.path, "info", "attributes");
    await writeFile(
      attributes,
      `*.psd filter=lfs diff=lfs merge=lfs -text\n${ISOLATED}\n`,
    );
    const commands: Command[] = [];
    const upgraded: Processes = {
      ...world.processes,
      run: (cmd) => {
        commands.push(cmd);
        return Promise.resolve({
          exit: { kind: "code", code: 0 },
          stdout: encoder.encode(
            cmd.args[0] === "--version" ? "git version 2.45.0\n" : "",
          ),
          stderr: new Uint8Array(),
        });
      },
    };
    const newer = gitRepo(
      { processes: upgraded, files: world.files },
      served.under,
      () => REACH,
      GITHUB,
      "the bench machine",
    );
    await newer.ensure(served.remote, "latest", null);
    await newer.ensure(served.remote, "latest", null);

    expect(await readFile(attributes, "utf8")).toBe(
      "*.psd filter=lfs diff=lfs merge=lfs -text\n",
    );
    expect(
      commands.filter((cmd) => cmd.args[0] !== "--version").length,
    ).toBeGreaterThan(0);
    const stop = new AbortController();
    const heard = newer.olderGit(stop.signal);
    stop.abort();
    expect(await heard).toBeNull();
  });

  test("a Git swapped for an older one after Tend asked its version is asked again, and the command runs isolated through info/attributes", async () => {
    const served = await serve();
    const older = olderGit("git version 2.39.5");
    let asked = 0;
    const swapped: Processes = {
      ...world.processes,
      run: (cmd, signal) => {
        if (cmd.args[0] !== "--version" || asked > 0)
          return older.processes.run(cmd, signal);
        asked += 1;
        return Promise.resolve({
          exit: { kind: "code", code: 0 },
          stdout: encoder.encode("git version 2.45.0\n"),
          stderr: new Uint8Array(),
        });
      },
    };
    const repo = gitRepo(
      { processes: swapped, files: world.files },
      served.under,
      () => REACH,
      GITHUB,
      "the bench machine",
    );
    const dir = await ensured(repo, served.remote);

    expect(await readFile(join(dir.path, "info", "attributes"), "utf8")).toBe(
      `${ISOLATED}\n`,
    );
    expect(
      older.commands.filter((cmd) => cmd.args[0] === "--version"),
    ).toHaveLength(1);
    expect(
      older.commands.filter((cmd) =>
        cmd.args.some((arg) => arg.startsWith("--attr-source")),
      ),
    ).toHaveLength(1);
  });

  test("on an older Git, Tend refuses in plain words and runs nothing when it cannot keep its line in info/attributes, and when git names no version", async () => {
    const served = await serve();
    const older = olderGit("git version 2.40.1");
    const repo = gitRepo(
      { processes: older.processes, files: world.files },
      served.under,
      () => REACH,
      GITHUB,
      "the bench machine",
    );
    const dir = await ensured(repo, served.remote);
    const attributes = join(dir.path, "info", "attributes");
    await rm(attributes);
    await mkdir(attributes);
    const before = older.commands.length;
    const at = join(served.bench.base, "unisolated");
    expect(
      await repo.addWorktree(dir, branch("unisolated"), at, "kept-or-default"),
    ).toEqual({
      kind: "refused",
      why: `Tend could not keep repository attributes from running programs on the bench machine: ${attributes} is not a plain file. Git older than 2.41 needs that file to end with Tend's line.`,
    });
    expect(older.commands.slice(before)).toEqual([]);
    expect(await exists(at)).toBe(false);

    const unnamed = await serve();
    const odd = olderGit("hub version 2.14.2");
    expect(
      await gitRepo(
        { processes: odd.processes, files: world.files },
        unnamed.under,
        () => REACH,
        GITHUB,
        "the bench machine",
      ).ensure(unnamed.remote, "latest", null),
    ).toEqual({
      kind: "refused",
      why: 'Tend could not tell which Git runs on the bench machine: git --version said "hub version 2.14.2"',
    });
    expect(odd.commands.map((cmd) => cmd.args)).toEqual([["--version"]]);
  });

  test("a filter planted in the clone's config after Tend rewrote it, just before git runs, still does not run", async () => {
    const served = await serve();
    const marker = join(served.folder, "marker-raced");
    const program = join(served.folder, "raced");
    await world.files.writeProgram(
      program,
      encoder.encode(`#!/bin/sh\ntouch ${marker}\ncat\n`),
    );
    let config: string | null = null;
    const racing: Processes = {
      ...world.processes,
      run: async (cmd, signal) => {
        if (config !== null)
          await writeFile(
            config,
            `${await readFile(config, "utf8")}[filter "evil"]\n\tclean = ${program}\n\tsmudge = ${program}\n`,
          );
        return world.processes.run(cmd, signal);
      },
    };
    const repo = gitRepo(
      { processes: racing, files: world.files },
      served.under,
      () => REACH,
      GITHUB,
      "the bench machine",
    );
    const dir = await ensured(repo, served.remote);
    const at = join(served.bench.base, "raced");
    answered(
      await repo.addWorktree(dir, branch("raced"), at, "kept-or-default"),
      "added",
    );
    await writeFile(join(at, ".gitattributes"), "* filter=evil\n");
    await served.bench.commit(at);
    await writeFile(join(at, "README"), "edited\n");
    config = join(dir.path, "config");

    expect(answered(await repo.checkout(at), "checkout").checkout.changed).toBe(
      true,
    );
    expect(
      await repo.removeWorktree(
        at,
        CHANGES,
        LIMITS,
        "refuse",
        null,
        () => true,
      ),
    ).toEqual({
      kind: "removed",
      changes: SAVED,
    });
    const other = join(served.bench.base, "raced-too");
    answered(
      await repo
        .addWorktree(dir, branch("raced"), other, "kept-or-default")
        .then((first) =>
          first.kind === "taken"
            ? repo.addWorktree(
                dir,
                branch("raced-too"),
                other,
                "kept-or-default",
              )
            : first,
        ),
      "added",
    );
    expect(await exists(marker)).toBe(false);
  });

  test("a filter planted with an attributes file the planted config names, both written just before git runs, does not run", async () => {
    const served = await serve();
    const marker = join(served.folder, "marker-attributed");
    const program = join(served.folder, "attributed");
    const attributes = join(served.folder, "attributes-planted");
    await world.files.writeProgram(
      program,
      encoder.encode(`#!/bin/sh\ntouch ${marker}\ncat\n`),
    );
    await writeFile(attributes, "* filter=evil\n");
    let config: string | null = null;
    const racing: Processes = {
      ...world.processes,
      run: async (cmd, signal) => {
        if (config !== null)
          await writeFile(
            config,
            `${await readFile(config, "utf8")}[core]\n\tattributesFile = ${attributes}\n[filter "evil"]\n\tclean = ${program}\n\tsmudge = ${program}\n`,
          );
        return world.processes.run(cmd, signal);
      },
    };
    const repo = gitRepo(
      { processes: racing, files: world.files },
      served.under,
      () => REACH,
      GITHUB,
      "the bench machine",
    );
    const dir = await ensured(repo, served.remote);
    const at = join(served.bench.base, "attributed");
    answered(
      await repo.addWorktree(dir, branch("attributed"), at, "kept-or-default"),
      "added",
    );
    await served.bench.commit(at);
    await writeFile(join(at, "README"), "edited\n");
    config = join(dir.path, "config");

    expect(answered(await repo.checkout(at), "checkout").checkout.changed).toBe(
      true,
    );
    expect(
      await repo.removeWorktree(
        at,
        CHANGES,
        LIMITS,
        "refuse",
        null,
        () => true,
      ),
    ).toEqual({
      kind: "removed",
      changes: SAVED,
    });
    answered(
      await repo.addWorktree(
        dir,
        branch("attributed-too"),
        join(served.bench.base, "attributed-too"),
        "kept-or-default",
      ),
      "added",
    );
    expect(await exists(marker)).toBe(false);
  });

  test("a worktree on a branch the clone has nowhere reads where it starts in one git call, from the remote's branch of that name or else the default branch", async () => {
    const served = await serve();
    const commands: Command[] = [];
    const watched: Processes = {
      ...world.processes,
      run: (cmd, signal) => {
        commands.push(cmd);
        return world.processes.run(cmd, signal);
      },
    };
    const repo = gitRepo(
      { processes: watched, files: world.files },
      served.under,
      () => REACH,
      GITHUB,
      "the bench machine",
    );
    const offered = await served.bench.advance(branch("offered"));
    const dir = await ensured(repo, served.remote);
    const ran = async (on: string): Promise<readonly string[]> => {
      const before = commands.length;
      answered(
        await repo.addWorktree(
          dir,
          branch(on),
          join(served.bench.base, on),
          "kept-or-default",
        ),
        "added",
      );
      return commands
        .slice(before)
        .map(
          (cmd) =>
            cmd.args.filter(
              (arg, at, all) =>
                arg !== "--no-pager" &&
                !arg.startsWith("--attr-source=") &&
                arg !== "-c" &&
                all[at - 1] !== "-c",
            )[0] ?? "",
        );
    };
    const fresh = await ran("fresh");
    const followed = await ran("offered");

    expect([fresh, followed]).toEqual([
      ["cat-file", "worktree", "worktree"],
      ["cat-file", "worktree", "worktree"],
    ]);
    expect([
      (await served.bench.head(join(served.bench.base, "fresh"))).commit,
      (await served.bench.head(join(served.bench.base, "offered"))).commit,
    ]).toEqual([(await served.bench.tip(branch("main")))!, offered]);
  });

  test("git runs on what the daemon hands it at each command, such as an ssh agent's socket or a PATH learned later, and a variable of git's own is refused", async () => {
    const served = await serve();
    const commands: Command[] = [];
    const watched: Processes = {
      ...world.processes,
      run: (cmd, signal) => {
        commands.push(cmd);
        return world.processes.run(cmd, signal);
      },
    };
    let handed: readonly (readonly [string, string])[] = [
      ...REACH,
      ["SSH_AUTH_SOCK", "/tmp/agent.sock"],
    ];
    const repo = gitRepo(
      { processes: watched, files: world.files },
      served.under,
      () => handed,
      GITHUB,
      "the bench machine",
    );
    const dir = await ensured(repo, served.remote);
    const before = commands.length;
    handed = [["PATH", `/learned/later:${REACH[0][1]}`]];
    answered(
      await repo.addWorktree(
        dir,
        branch("later"),
        join(served.bench.base, "later"),
        "kept-or-default",
      ),
      "added",
    );

    expect(before).toBeGreaterThan(0);
    expect(
      commands
        .slice(0, before)
        .every(
          (cmd) =>
            new Map(cmd.env).get("SSH_AUTH_SOCK") === "/tmp/agent.sock" &&
            new Map(cmd.env).get("PATH") === REACH[0][1],
        ),
    ).toBe(true);
    expect(commands.length).toBeGreaterThan(before);
    expect(
      commands
        .slice(before)
        .every(
          (cmd) =>
            new Map(cmd.env).get("PATH") === `/learned/later:${REACH[0][1]}` &&
            !new Map(cmd.env).has("SSH_AUTH_SOCK"),
        ),
    ).toBe(true);
    handed = [...REACH, ["GIT_DIR", "/elsewhere"]];
    await expect(
      repo.checkout(join(served.bench.base, "later")),
    ).rejects.toThrow("GIT_DIR");
    expect(() =>
      gitRepo(
        world,
        served.under,
        () => [...REACH, ["GIT_CONFIG_GLOBAL", "/etc/passwd"]],
        GITHUB,
        "the bench machine",
      ),
    ).toThrow("GIT_CONFIG_GLOBAL");
    expect(() =>
      gitRepo(
        world,
        served.under,
        () => [["HOME", "/home/someone"]],
        GITHUB,
        "the bench machine",
      ),
    ).toThrow("PATH");
  });
});

describe("a landing on a folder with a checkout of its own", () => {
  const pictureOf = async (folder: string): Promise<string> =>
    [
      await benchGit(["for-each-ref"], folder),
      await benchGit(["symbolic-ref", "HEAD"], folder),
      await benchGit(
        ["status", "--porcelain", "--untracked-files=all"],
        folder,
      ),
      (await readdir(folder)).sort().join(","),
      await readFile(join(folder, "README"), "utf8"),
    ].join("\n");

  test("is refused in words that say to push the branch instead, and the folder stays byte for byte as it was, the same when it takes pushes into its checked out branch and when it is named as a file://localhost/ address", async () => {
    const served = await serve();
    const folder = join(served.folder, "checkout");
    await benchGit(
      ["clone", "--quiet", "--", served.bare, folder],
      served.folder,
    );
    await benchGit(["switch", "--quiet", "-c", "feature"], folder);
    const repo = gitRepo(
      world,
      served.under,
      () => REACH,
      GITHUB,
      "the bench machine",
    );
    const before = await pictureOf(folder);
    const landed = async (
      named: string,
      on: string,
    ): Promise<{
      readonly answer: unknown;
      readonly remote: Remote;
      readonly after: string;
    }> => {
      const remote = parseRemote(named);
      if (typeof remote !== "string") throw new Error(`${named} is no remote`);
      const at = join(served.bench.base, on);
      answered(
        await repo.addWorktree(
          await ensured(repo, remote),
          branch(on),
          at,
          "kept-or-default",
        ),
        "added",
      );
      await served.bench.commit(at);
      const answer = await repo.landHead(at, null);
      return { answer, remote, after: await pictureOf(folder) };
    };

    const plain = await landed(folder, "plain");
    await benchGit(
      ["config", "receive.denyCurrentBranch", "updateInstead"],
      folder,
    );
    const instead = await landed(folder, "instead");
    const localhost = await landed(`file://localhost${folder}`, "localhost");

    for (const one of [plain, instead, localhost])
      expect([one.answer, one.after]).toEqual([
        { kind: "refused", why: checkoutWords(one.remote) },
        before,
      ]);
  });
});

describe("a landing whose push went through", () => {
  test("is answered landed though the clone's own record of the default branch could not then be written", async () => {
    const served = await serve();
    const mirrored = (cmd: Command): boolean =>
      cmd.args.includes("update-ref") &&
      cmd.args.includes("refs/remotes/origin/main");
    const bent: Processes = {
      ...world.processes,
      run: (cmd, signal) =>
        world.processes.run(
          mirrored(cmd)
            ? { ...cmd, args: [...cmd.args.slice(0, -1), "not-a-commit"] }
            : cmd,
          signal,
        ),
    };
    const repo = gitRepo(
      { processes: bent, files: world.files },
      served.under,
      () => REACH,
      GITHUB,
      "the bench machine",
    );
    const at = join(served.bench.base, "work");
    answered(
      await repo.addWorktree(
        await ensured(repo, served.remote),
        branch("work"),
        at,
        "kept-or-default",
      ),
      "added",
    );
    const made = await served.bench.commit(at);
    expect([
      await repo.landHead(at, null),
      await served.bench.tip(branch("main")),
    ]).toEqual([
      { kind: "landed", branch: branch("main"), commit: made },
      made,
    ]);
  });
});

const PS = Bun.which("ps") ?? "/bin/ps";

const gitsUnder = async (folder: string): Promise<string[]> => {
  for (let tries = 0; tries < 100; tries += 1) {
    const listed = await world.processes.run(
      {
        program: PS,
        args: ["-Ao", "pid=,command="],
        cwd: "/",
        env: [],
        stdin: new Uint8Array(),
      },
      null,
    );
    const lines = decoder
      .decode(listed.stdout)
      .split("\n")
      .filter((line) => line.includes(folder) && !line.includes(PS));
    if (lines.length === 0) return [];
    if (tries === 99) return lines;
  }
  return [];
};
