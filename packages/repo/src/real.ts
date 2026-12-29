import { createHash } from "node:crypto";
import { resolve as pathFrom } from "node:path";

import {
  commitsRead,
  branchRef,
  elsewhereWords,
  FileError,
  folderOf as parentOf,
  nameOf as lastOf,
  standsAt,
  parseBranch,
  parseCommitId,
  parseRefName,
  succeeded,
  spawnFaultWords,
  type Branch,
  type CommitId,
  type Command,
  type Push,
  type Piped,
  type ReadingAt,
  type RefName,
  type BranchAt,
  type AgentProcesses,
  type World,
  thrownWords,
} from "../../world/src/index";
import { listWithHints } from "../../world/src/listing";
import { githubRepositoryOf, type Origins } from "../../world/src/github";
import {
  absentWords,
  commitsApartWords,
  commitsGoneWords,
  checkoutWords,
  conflictedWords,
  defaultWords,
  attachmentOf,
  detachedWords,
  NOT_LEFT,
  strangeWords,
  keptNowhereWords,
  movedOnWords,
  keptBy,
  nextSave,
  noDefaultWords,
  unwantedWords,
  savedElsewhereWords,
  parseRemote,
  strandedOntoWords,
  strandedWords,
  switchedWords,
  unheldWords,
  unlandedWords,
  underwayWords,
  type Checkout,
  type Clone,
  type Landing,
  type Absent,
  type BranchFrom,
  type Leaving,
  type Read,
  type Underway,
  type Remote,
  type Repo,
  type RepoDir,
  type Holding,
  type Limits,
  type Nested,
  type Oversized,
  type Stuck,
  type RepoFault,
  type Saved,
  type SignedOut,
  type Worktree,
} from "./index";
import {
  endsIsolated,
  isolationOf,
  withIsolation,
  withoutIsolation,
  type Isolation,
} from "./isolation";

type Kept = {
  readonly at: string;
  readonly branch: Branch;
  readonly gitdir: string;
};

type Reading = { readonly at: string; readonly gitdir: string };

type Ledger = {
  readonly remote: Remote;
  readonly origin: Remote | null;
  readonly worktrees: readonly Kept[];
  readonly readings: readonly Reading[];
  readonly saves: Readonly<Record<string, number>>;
  readonly going: readonly Going[];
};

/**
 * A removed worktree's folder, renamed in one step and then deleted. The marker is what its own .git
 * file said: it goes last, so whatever stands at that path without it is not this folder.
 */
type Going = {
  readonly at: string;
  readonly under: string;
  readonly marker: string | null;
  readonly holds: readonly string[];
  readonly whole: boolean;
};

const LEFT_NAME = /^.+\.going(-[1-9]\d*)?$/;

type Pinned = Ledger & { readonly origin: Remote };

type Resolved =
  | { readonly kind: "kept"; readonly origin: Remote }
  | { readonly kind: "asked" }
  | RepoFault;

type Ran = {
  readonly ok: boolean;
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
};

type Where =
  | { readonly kind: "none" }
  | { readonly kind: "clone"; readonly clone: string }
  | {
      readonly kind: "worktree";
      readonly clone: string;
      readonly kept: Reading;
    };

type Found = {
  readonly clone: string;
  readonly record: Pinned;
  readonly kept: Kept;
  readonly origin: Remote;
};

type Unknown = { readonly why: string };

type Probed = { readonly isolation: Isolation; readonly said: string };

type Pairs = readonly (readonly [string, string])[];

const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

const OWN: Pairs = [
  ["LC_ALL", "C"],
  ["GIT_CONFIG_NOSYSTEM", "1"],
  ["GIT_CONFIG_GLOBAL", "/dev/null"],
  ["GIT_ATTR_NOSYSTEM", "1"],
  ["GIT_TERMINAL_PROMPT", "0"],
  ["GIT_ALLOW_PROTOCOL", "file:http:https:ssh"],
  ["GIT_NO_REPLACE_OBJECTS", "1"],
  ["GIT_OPTIONAL_LOCKS", "0"],
  ["GIT_NO_LAZY_FETCH", "1"],
];

const SWITCHES: readonly string[] = [
  "core.hooksPath=/dev/null",
  "core.fsmonitor=false",
  "core.sshCommand=ssh",
  "core.askPass=",
  "core.gitProxy=",
  "core.untrackedCache=false",
  "core.alternateRefsCommand=",
  "core.attributesFile=/dev/null",
  "diff.external=",
  "credential.helper=",
  "protocol.ext.allow=never",
  "commit.gpgSign=false",
  "tag.gpgSign=false",
  "push.gpgSign=false",
  "gc.auto=0",
  "maintenance.auto=false",
  "fetch.recurseSubmodules=false",
  "submodule.recurse=false",
  "checkout.workers=4",
];

const FETCHED = [
  "+refs/heads/*:refs/remotes/origin/*",
  "+refs/tend/*:refs/remotes/origin-tend/*",
  "+HEAD:refs/remotes/origin-head",
];
const HELD = ["--remotes=origin", "--remotes=origin-tend"];
const repositoryAt = (names: readonly string[]): boolean =>
  names.some((name) => name.toLowerCase() === ".git") ||
  ["HEAD", "objects", "refs"].every((name) => names.includes(name));

const linksOf = (staged: string): readonly string[] =>
  staged
    .split("\0")
    .filter((entry) => entry.startsWith("160000 "))
    .map((entry) => entry.slice(entry.indexOf("\t") + 1));

const KEPT_CHANGES = "Changes not committed when Tend gave up this worktree";
const DEFAULT = "refs/remotes/origin-head";
const PINNED = "refs/remotes/origin-pinned/";

const decoder = new TextDecoder();
const NOTHING = new Uint8Array();
const encoder = new TextEncoder();

const quoted = (value: string): string =>
  `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;

const canonical = (remote: Remote): Uint8Array =>
  encoder.encode(
    [
      "[core]",
      "\trepositoryformatversion = 0",
      "\tfilemode = true",
      "\tbare = true",
      '[remote "origin"]',
      `\turl = ${quoted(remote)}`,
      "\tfetch = +refs/heads/*:refs/remotes/origin/*",
      "",
    ].join("\n"),
  );

const nameOf = (remote: Remote): string => {
  const last = remote.replace(/\/+$/, "").split(/[/:]/).pop() ?? "";
  const readable = last
    .replace(/\.git$/, "")
    .replace(/[^A-Za-z0-9_-]/g, "")
    .slice(0, 40);
  const digest = createHash("sha256").update(remote).digest("hex").slice(0, 32);
  return `${readable === "" ? "repo" : readable}-${digest}`;
};

const tracking = (to: RefName): string | null => {
  if (to.startsWith("refs/heads/"))
    return `refs/remotes/origin/${to.slice("refs/heads/".length)}`;
  if (to.startsWith("refs/tend/"))
    return `refs/remotes/origin-tend/${to.slice("refs/tend/".length)}`;
  return null;
};

const refusedBy = (why: string): RepoFault => ({ kind: "refused", why });

const unsigned = (url: string): string =>
  url.replace(/^(https?:\/\/)[^@/]*@/i, "$1");

const parsedReadings = (raw: unknown): readonly Reading[] | null => {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return null;
  const readings = raw as { at?: unknown; gitdir?: unknown }[];
  if (
    readings.some(
      (each) => typeof each.at !== "string" || typeof each.gitdir !== "string",
    )
  )
    return null;
  return readings.map((each) => ({
    at: each.at as string,
    gitdir: each.gitdir as string,
  }));
};

const isGoing = (each: unknown): each is Going => {
  if (typeof each !== "object" || each === null) return false;
  const { at, under, marker, holds, whole } = each as Record<string, unknown>;
  return (
    typeof at === "string" &&
    typeof under === "string" &&
    (marker === null || typeof marker === "string") &&
    Array.isArray(holds) &&
    holds.every((path) => typeof path === "string") &&
    typeof whole === "boolean"
  );
};

// What does not read is kept by its text, so that a sweep says it and forgets it.
const parsedGoing = (raw: unknown): readonly Going[] =>
  (Array.isArray(raw) ? raw : raw === undefined ? [] : [raw]).map((each) =>
    isGoing(each)
      ? each
      : {
          at: JSON.stringify(each),
          under: "",
          marker: null,
          holds: [],
          whole: true,
        },
  );

const parsedSaves = (raw: unknown): Readonly<Record<string, number>> | null => {
  if (raw === undefined) return {};
  if (typeof raw !== "object" || raw === null || Array.isArray(raw))
    return null;
  const entries = Object.entries(raw);
  return entries.every(
    ([, used]) => Number.isSafeInteger(used) && (used as number) > 0,
  )
    ? (Object.fromEntries(entries) as Record<string, number>)
    : null;
};

const parsedRecord = (text: string): Ledger | null => {
  const raw = JSON.parse(text) as {
    remote?: unknown;
    origin?: unknown;
    worktrees?: unknown;
    readings?: unknown;
    saves?: unknown;
    going?: unknown;
  };
  const readings = parsedReadings(raw.readings);
  const saves = parsedSaves(raw.saves);
  const going = parsedGoing(raw.going);
  if (saves === null) return null;
  if (
    typeof raw.remote !== "string" ||
    !Array.isArray(raw.worktrees) ||
    readings === null
  )
    return null;
  const remote = parseRemote(raw.remote);
  if (typeof remote !== "string") return null;
  const origin =
    typeof raw.origin === "string" ? parseRemote(raw.origin) : null;
  if (origin !== null && typeof origin !== "string") return null;
  if (raw.origin !== undefined && raw.origin !== null && origin === null)
    return null;
  const worktrees: Kept[] = [];
  for (const each of raw.worktrees as {
    at?: unknown;
    branch?: unknown;
    gitdir?: unknown;
  }[]) {
    const branch =
      typeof each.branch === "string" ? parseBranch(each.branch) : null;
    if (
      typeof each.at !== "string" ||
      typeof each.gitdir !== "string" ||
      typeof branch !== "string"
    )
      return null;
    worktrees.push({ at: each.at, branch, gitdir: each.gitdir });
  }
  return { remote, origin, worktrees, readings, saves, going };
};

const ceilingAbove = (folder: string): Pairs => [
  ["GIT_CEILING_DIRECTORIES", folder.slice(0, folder.lastIndexOf("/")) || "/"],
];

const handedOn = (reach: Pairs): Pairs => {
  const gits = reach
    .filter(([name]) => name.startsWith("GIT_"))
    .map(([name]) => name);
  if (gits.length > 0)
    throw new Error(
      `git's own variables are the adapter's to set, not ${gits.join(", ")}`,
    );
  if (!reach.some(([name]) => name === "PATH"))
    throw new Error("the git adapter needs a PATH that finds git and ssh");
  return [...reach, ...OWN];
};

export const gitRepo = (
  world: Pick<World, "files"> & { readonly processes: AgentProcesses },
  under: string,
  reach: () => Pairs,
  origins: Origins,
  machine: string,
): Repo => {
  const { processes, files } = world;
  handedOn(reach());
  const switches = [
    ...SWITCHES,
    `credential.${origins.web}.helper=!${origins.cli} auth git-credential`,
  ];
  let queue: Promise<unknown> = Promise.resolve();

  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work, work);
    queue = next.catch(() => null);
    return next;
  };

  let ensures = 0;
  // The last fetch, until other work runs. It serves the ensures asked for before it began.
  let fetched: { readonly clone: string; readonly serves: number } | null =
    null;

  const serially = <T>(work: () => Promise<T>): Promise<T> =>
    inTurn(() => {
      fetched = null;
      return work();
    });

  const cloneOf = (remote: Remote): string => `${under}/${nameOf(remote)}.git`;
  const recordFile = (clone: string): string =>
    `${clone.slice(0, -".git".length)}.json`;

  const envOf = (where: Where, extra: Pairs): Pairs => {
    const handed = handedOn(reach());
    if (where.kind === "none") return [...handed, ...extra];
    if (where.kind === "clone")
      return [
        ...handed,
        ["GIT_DIR", where.clone],
        ["GIT_COMMON_DIR", where.clone],
        ...extra,
      ];
    return [
      ...handed,
      ["GIT_DIR", where.kept.gitdir],
      ["GIT_COMMON_DIR", where.clone],
      ["GIT_WORK_TREE", where.kept.at],
      ["GIT_INDEX_FILE", `${where.kept.gitdir}/index`],
      ...extra,
    ];
  };

  const isolations = new Map<string, Promise<Probed | Unknown>>();
  const older = Promise.withResolvers<string>();
  const released = new Set<string>();

  const versionOf = async (): Promise<Probed | Unknown> => {
    const output = await processes.run(
      {
        program: "git",
        args: ["--version"],
        cwd: "/",
        env: handedOn(reach()),
        stdin: NOTHING,
      },
      null,
    );
    const said = decoder.decode(output.stdout).trim();
    if (output.exit.kind === "not-started") return { why: output.exit.why };
    const isolation = succeeded(output) ? isolationOf(said) : null;
    return isolation !== null
      ? { isolation, said }
      : {
          why: `Tend could not tell which Git runs on ${machine}: git --version said ${JSON.stringify(said || decoder.decode(output.stderr).trim())}`,
        };
  };

  const pathOf = (): string => new Map(reach()).get("PATH") ?? "";

  // Once per git on PATH: Git 2.41 and newer take --attr-source, older Git
  // reads the isolating line Tend keeps last in the clone's info/attributes.
  const isolation = async (): Promise<Probed | Unknown> => {
    const path = pathOf();
    const known = isolations.get(path);
    if (known !== undefined) return known;
    const asked = versionOf();
    isolations.set(path, asked);
    const got = await asked;
    if (!("isolation" in got)) isolations.delete(path);
    return got;
  };

  const isolated = async (clone: string): Promise<string | null> => {
    released.delete(clone);
    const info = `${clone}/info`;
    const file = `${info}/attributes`;
    const unisolated = (why: string): string =>
      `Tend could not keep repository attributes from running programs on ${machine}: ${file} ${why}. Git older than 2.41 needs that file to end with Tend's line.`;
    try {
      const folder = (await files.kind(info)).kind;
      if (folder === "missing") await files.createDirAll(info);
      else if (folder !== "folder") return unisolated("is not in a folder");
      const kind = (await files.kind(file)).kind;
      if (kind !== "missing" && kind !== "file")
        return unisolated("is not a plain file");
      const now =
        kind === "missing" ? "" : decoder.decode(await files.read(file));
      if (endsIsolated(now)) return null;
      await files.writeAtomic(file, encoder.encode(withIsolation(now)));
      return endsIsolated(decoder.decode(await files.read(file)))
        ? null
        : unisolated("did not keep Tend's line last");
    } catch (error) {
      return unisolated(
        `could not be written: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  };

  // With --attr-source Tend's line is not needed, and it would keep a
  // person's own filters, Git LFS among them, off in Tend's worktrees.
  const release = async (clone: string): Promise<void> => {
    if (released.has(clone)) return;
    const file = `${clone}/info/attributes`;
    try {
      if ((await files.kind(file)).kind === "file") {
        const now = decoder.decode(await files.read(file));
        const kept = withoutIsolation(now);
        if (kept !== now) await files.writeAtomic(file, encoder.encode(kept));
      }
      released.add(clone);
    } catch {
      return;
    }
  };

  const gitCommand = async (
    where: Where,
    args: readonly string[],
    extra: Pairs,
    stdin: Uint8Array,
  ): Promise<Command | Unknown> => {
    const probed = await isolation();
    if (!("isolation" in probed)) return probed;
    const by = probed.isolation;
    if (by === "info-attributes" && where.kind !== "none") {
      const unisolated = await isolated(where.clone);
      if (unisolated !== null) return { why: unisolated };
      older.resolve(probed.said);
    }
    if (by === "attr-source" && where.kind !== "none")
      await release(where.clone);
    const cwd = where.kind === "worktree" ? where.kept.at : under;
    return {
      program: "git",
      args: [
        "--no-pager",
        ...(by === "attr-source" ? [`--attr-source=${EMPTY_TREE}`] : []),
        ...switches.flatMap((setting) => ["-c", setting]),
        ...args,
      ],
      cwd,
      env: envOf(where, extra),
      stdin,
    };
  };

  const gitOnce = async (
    where: Where,
    args: readonly string[],
    signal: AbortSignal | null,
    extra: Pairs,
    stdin: Uint8Array,
  ): Promise<Ran> => {
    const cmd = await gitCommand(where, args, extra, stdin);
    if ("why" in cmd)
      return { ok: false, code: null, stdout: "", stderr: cmd.why };
    const output = await processes.run(cmd, signal);
    const code = output.exit.kind === "code" ? output.exit.code : null;
    const stderr =
      output.exit.kind === "not-started"
        ? output.exit.why
        : decoder.decode(output.stderr).trim();
    return {
      ok: code === 0,
      code,
      stdout: decoder.decode(output.stdout).trim(),
      stderr,
    };
  };

  const git = async (
    where: Where,
    args: readonly string[],
    signal: AbortSignal | null,
    extra: Pairs,
    stdin: Uint8Array,
  ): Promise<Ran> => {
    const path = pathOf();
    const ran = await gitOnce(where, args, signal, extra, stdin);
    if (
      ran.code !== 129 ||
      !ran.stderr.startsWith("unknown option: --attr-source=")
    )
      return ran;
    isolations.delete(path);
    return gitOnce(where, args, signal, extra, stdin);
  };

  const done = async (
    where: Where,
    args: readonly string[],
  ): Promise<string | RepoFault> => {
    const ran = await git(where, args, null, [], NOTHING);
    return ran.ok ? ran.stdout : refusedBy(ran.stderr);
  };

  const resolveAll = async (
    clone: string,
    refs: readonly string[],
  ): Promise<readonly (string | null)[]> => {
    const ran = await git(
      { kind: "clone", clone },
      ["cat-file", "--batch-check=%(objectname)"],
      null,
      [],
      encoder.encode(refs.map((ref) => `${ref}^{commit}\n`).join("")),
    );
    const lines = ran.ok ? ran.stdout.split("\n") : [];
    return refs.map((_, at) => {
      const line = lines[at] ?? "";
      return /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(line) ? line : null;
    });
  };

  const resolve = async (clone: string, ref: string): Promise<string | null> =>
    (await resolveAll(clone, [ref]))[0] ?? null;

  // A fetch that was cut off can leave a commit without its files or its history. What a ref reaches is whole.
  const holdsWhole = async (
    clone: string,
    commits: readonly CommitId[],
    signal: AbortSignal | null,
  ): Promise<boolean> => {
    const found = await resolveAll(clone, commits);
    if (commits.some((commit, at) => found[at] !== commit)) return false;
    const walked = await git(
      { kind: "clone", clone },
      [
        "rev-list",
        "--ignore-missing",
        "--objects",
        "--quiet",
        ...commits,
        "--not",
        "--all",
      ],
      signal,
      [],
      NOTHING,
    );
    return walked.ok;
  };

  const readRecord = async (
    clone: string,
  ): Promise<Ledger | RepoFault | null> => {
    const file = recordFile(clone);
    if ((await files.kind(file)).kind === "missing") return null;
    const parsed = parsedRecord(decoder.decode(await files.read(file)));
    if (parsed === null)
      return refusedBy(`the record at ${file} does not read`);
    if (cloneOf(parsed.remote) !== clone)
      return refusedBy(
        `the record at ${file} names ${parsed.remote}, whose clone is not ${clone}`,
      );
    return parsed;
  };

  const save = (clone: string, record: Ledger): Promise<void> =>
    files.writeAtomic(
      recordFile(clone),
      encoder.encode(`${JSON.stringify(record, null, 2)}\n`),
    );

  const addressed = (asked: Remote): Remote => {
    const named = githubRepositoryOf(origins, asked);
    const kept = named === null ? asked : parseRemote(named.address);
    return typeof kept === "string" ? kept : asked;
  };

  const resolvedOf = async (
    asked: Remote,
    signal: AbortSignal | null,
  ): Promise<Resolved> => {
    if (!asked.startsWith("/"))
      return { kind: "kept", origin: addressed(asked) };
    if ((await files.kind(asked)).kind === "missing")
      return {
        kind: "unreachable",
        why: `${asked} could not be read, so Tend cannot tell which repository it is a checkout of: it is not there`,
      };
    const folder = await files.canonicalize(asked);
    const ceiling = ceilingAbove(folder);
    const bare = await git(
      { kind: "none" },
      ["-C", folder, "rev-parse", "--is-bare-repository"],
      signal,
      ceiling,
      NOTHING,
    );
    if (!bare.ok) return { kind: "asked" };
    if (bare.stdout === "true") return { kind: "kept", origin: asked };
    const url = await git(
      { kind: "none" },
      ["-C", folder, "config", "--get", "remote.origin.url"],
      signal,
      ceiling,
      NOTHING,
    );
    if (!url.ok && url.code !== 1) return { kind: "asked" };
    const origin = url.ok ? parseRemote(unsigned(url.stdout)) : asked;
    return typeof origin === "string" &&
      githubRepositoryOf(origins, origin) !== null
      ? { kind: "kept", origin }
      : { kind: "kept", origin: asked };
  };

  const pinned = async (
    clone: string,
    record: Ledger,
    signal: AbortSignal | null,
  ): Promise<Pinned | RepoFault> => {
    if (record.origin !== null) return { ...record, origin: record.origin };
    const resolved = await resolvedOf(record.remote, signal);
    if (resolved.kind === "asked") return { ...record, origin: record.remote };
    if (resolved.kind !== "kept") return resolved;
    const now = { ...record, origin: resolved.origin };
    await save(clone, now);
    return now;
  };

  const cliAt = async (): Promise<string | null> => {
    const dirs = (new Map(reach()).get("PATH") ?? "")
      .split(":")
      .filter((dir) => dir !== "");
    for (const dir of dirs) {
      const kind = (
        await files
          .kind(`${dir}/${origins.cli}`)
          .catch(() => ({ kind: "missing" }) as const)
      ).kind;
      if (kind === "file" || kind === "symlink") return `${dir}/${origins.cli}`;
    }
    return null;
  };

  const signedIn = async (
    cli: string,
    signal: AbortSignal | null,
  ): Promise<boolean> => {
    const cmd: Command = {
      program: cli,
      args: ["auth", "status", "--hostname", new URL(origins.web).host],
      cwd: "/",
      env: handedOn(reach()),
      stdin: new Uint8Array(),
    };
    return succeeded(await processes.run(cmd, signal));
  };

  const signedOut = (remote: Remote, state: SignedOut): RepoFault => ({
    kind: "signed-out",
    remote,
    cli: origins.cli,
    state,
    where: machine,
  });

  const unreached = async (
    remote: Remote,
    said: string,
    signal: AbortSignal | null,
  ): Promise<RepoFault> => {
    if (githubRepositoryOf(origins, remote)?.by !== "web")
      return { kind: "unreachable", why: said };
    const cli = await cliAt();
    if (cli === null) return signedOut(remote, "missing");
    return (await signedIn(cli, signal))
      ? { kind: "unreachable", why: said }
      : signedOut(remote, "unconfirmed");
  };

  const settle = (clone: string, origin: Remote): Promise<void> =>
    files.writeAtomic(`${clone}/config`, canonical(origin));

  const fetch = async (
    clone: string,
    remote: Remote,
    signal: AbortSignal | null,
  ): Promise<RepoFault | null> => {
    const args = [
      "fetch",
      "--quiet",
      "--prune",
      "--no-tags",
      "--no-write-fetch-head",
      "--no-recurse-submodules",
      "--",
      remote,
      ...FETCHED,
    ];
    const ran = await git({ kind: "clone", clone }, args, signal, [], NOTHING);
    return ran.ok ? null : unreached(remote, ran.stderr, signal);
  };

  // Git leaves the pack of a fetch that was cut off, as large as what had come.
  const clearCutOff = async (clone: string): Promise<void> => {
    const packs = `${clone}/objects/pack`;
    if ((await files.kind(packs)).kind !== "folder") return;
    for (const at of await files.list(packs))
      if (lastOf(at).startsWith("tmp_")) await files.remove(at);
  };

  // Reading a clone that lacks objects can make Git fetch them into it.
  const lacksHistory = async (
    folder: string,
    signal: AbortSignal | null,
  ): Promise<boolean> => {
    const ceiling = ceilingAbove(folder);
    const shallow = await git(
      { kind: "none" },
      ["-C", folder, "rev-parse", "--is-shallow-repository"],
      signal,
      ceiling,
      NOTHING,
    );
    if (shallow.stdout !== "false") return true;
    const partial = await git(
      { kind: "none" },
      [
        "-C",
        folder,
        "config",
        "--get-regexp",
        "^(extensions\\.partialclone|remote\\..*\\.(promisor|partialclonefilter))$",
      ],
      signal,
      ceiling,
      NOTHING,
    );
    return partial.code !== 1;
  };

  // Whatever this cannot take, the fetch from the origin that follows brings.
  const takeFrom = async (
    folder: Remote,
    clone: string,
    signal: AbortSignal | null,
  ): Promise<void> => {
    const from = await files.canonicalize(folder);
    if (await lacksHistory(from, signal)) return;
    await git(
      { kind: "clone", clone },
      [
        "fetch",
        "--quiet",
        "--no-tags",
        "--no-write-fetch-head",
        "--no-recurse-submodules",
        "--",
        from,
        "+refs/remotes/origin/*:refs/remotes/origin/*",
      ],
      signal,
      [],
      NOTHING,
    );
    signal?.throwIfAborted();
  };

  const find = async (
    at: string,
    reaching: "local" | "remote",
  ): Promise<Found | RepoFault> => {
    const listed = await recorded();
    if ("kind" in listed) return listed;
    for (const [clone, record] of listed) {
      const kept = record.worktrees.find((each) => each.at === at);
      const local = record.origin ?? record.remote;
      if (kept !== undefined && reaching === "local")
        return {
          clone,
          record: { ...record, origin: local },
          kept,
          origin: local,
        };
      if (kept !== undefined) {
        const now = await pinned(clone, record, null);
        if ("kind" in now) return now;
        await settle(clone, now.origin);
        return { clone, record: now, kept, origin: now.origin };
      }
    }
    return { kind: "missing", path: at };
  };

  const madeAt = async (clone: string, at: string): Promise<string | null> => {
    const pointer = decoder.decode(await files.read(`${at}/.git`)).trim();
    const gitdir = pointer.startsWith("gitdir: ")
      ? pointer.slice("gitdir: ".length)
      : null;
    const home = await files.canonicalize(`${clone}/worktrees`);
    return gitdir !== null &&
      (await files.canonicalize(gitdir)).startsWith(`${home}/`)
      ? gitdir
      : null;
  };

  const present = async (kept: Reading): Promise<boolean> =>
    (await files.kind(kept.at)).kind === "folder" &&
    (await files.kind(`${kept.gitdir}/HEAD`)).kind === "file";

  const attachment = async (
    clone: string,
    kept: Kept,
  ): Promise<
    { readonly commit: CommitId; readonly ref: string } | RepoFault
  > => {
    const ran = await git(
      { kind: "worktree", clone, kept },
      ["rev-parse", "HEAD^{commit}", "--symbolic-full-name", "HEAD"],
      null,
      [],
      NOTHING,
    );
    const [tip = "", ref] = ran.stdout.split("\n");
    const commit = parseCommitId(tip);
    if (
      !ran.ok ||
      typeof commit !== "string" ||
      !ref ||
      (ref !== "HEAD" && !ref.startsWith("refs/heads/"))
    )
      return refusedBy(
        `Git could not verify HEAD at ${kept.at}: ${ran.stderr || `it said ${JSON.stringify(ran.stdout)}`}`,
      );
    return { commit, ref };
  };

  const protectedTree = async (gitdir: string): Promise<boolean> => {
    for (const mark of ["BISECT_START", "REVERT_HEAD", "locked"])
      if ((await files.kind(`${gitdir}/${mark}`)).kind !== "missing")
        return true;
    return false;
  };

  // Git gives a new worktree the record name of a pruned one, and may write
  // the path with its links followed or relative to the record.
  const recordedAt = async (kept: Reading): Promise<boolean> => {
    const pointer = `${kept.gitdir}/gitdir`;
    if ((await files.kind(pointer)).kind !== "file") return false;
    const named = pathFrom(
      kept.gitdir,
      decoder.decode(await files.read(pointer)).trim(),
    );
    const parent = parentOf(kept.at);
    return (
      named === `${kept.at}/.git` ||
      ((await files.kind(`${parent}/.`)).kind === "folder" &&
        named === `${await files.canonicalize(parent)}/${lastOf(kept.at)}/.git`)
    );
  };

  // A disk that is away leaves its mount folder missing or empty.
  const inReach = async (folder: string): Promise<boolean> =>
    (await files.kind(`${folder}/.`)).kind === "folder" &&
    (await files.list(folder)).length > 0;

  type Fate = "standing" | "waited-for" | "deleted" | "unrecorded";

  const FATES_HELD: ReadonlySet<Fate> = new Set(["standing", "waited-for"]);

  const fateRead = async (kept: Reading): Promise<Fate> => {
    if ((await files.kind(kept.at)).kind !== "missing") return "standing";
    if ((await files.kind(kept.gitdir)).kind === "missing") return "unrecorded";
    if (!(await inReach(parentOf(kept.at)))) return "waited-for";
    if (!(await recordedAt(kept))) return "unrecorded";
    return (await underwayIn(kept.gitdir)) !== null ||
      (await protectedTree(kept.gitdir))
      ? "waited-for"
      : "deleted";
  };

  // What cannot be read cannot be told from what is away, so it is kept.
  const fateOf = (kept: Reading): Promise<Fate> =>
    fateRead(kept).catch((error: unknown) => {
      if (error instanceof FileError) return "waited-for";
      throw error;
    });

  // Git prunes every worktree it cannot see, so one on a disk that is away
  // would come back unknown to it. Then only the deleted ones go.
  const prune = async (
    clone: string,
    at: string,
  ): Promise<RepoFault | null> => {
    const record = await readRecord(clone);
    if (record === null || "kind" in record) return record;
    const kept = [...record.worktrees, ...record.readings];
    const others = kept.filter((each) => each.at !== at);
    const fates = await Promise.all(others.map(fateOf));
    if (!fates.includes("waited-for")) {
      const ran = await done({ kind: "clone", clone }, ["worktree", "prune"]);
      return typeof ran === "string" ? null : ran;
    }
    for (const each of kept.filter((one) => one.at === at))
      if (
        (await recordedAt(each)) &&
        (await files.kind(`${each.gitdir}/locked`)).kind === "missing"
      )
        await files.remove(each.gitdir);
    for (const [index, each] of others.entries())
      if (fates[index] === "deleted") await files.remove(each.gitdir);
    return null;
  };

  const headIn = async (gitdir: string): Promise<string | null> =>
    (await files.kind(`${gitdir}/HEAD`)).kind === "file"
      ? decoder.decode(await files.read(`${gitdir}/HEAD`)).trim()
      : null;

  // Git keeps a branch for a deleted worktree until its record goes. One that
  // stands elsewhere keeps its record, and with it commits on no branch.
  const vacate = async (
    trees: readonly Kept[],
    target: Branch,
  ): Promise<void> => {
    for (const tree of trees)
      if (
        (await fateOf(tree)) === "deleted" &&
        (await headIn(tree.gitdir)) === `ref: ${branchRef(target)}`
      )
        await files.remove(tree.gitdir);
  };

  // Git before 2.36 has no -z for worktree list.
  const listedWorktrees = async (
    clone: string,
  ): Promise<readonly (readonly string[])[]> => {
    const where: Where = { kind: "clone", clone };
    const nul = await done(where, ["worktree", "list", "--porcelain", "-z"]);
    if (typeof nul === "string")
      return nul.split("\0\0").map((block) => block.split("\0"));
    const lines = await done(where, ["worktree", "list", "--porcelain"]);
    return typeof lines === "string"
      ? lines.split("\n\n").map((block) => block.split("\n"))
      : [];
  };

  // The ledger remembers what Tend assigned. Only Git can say whether
  // that checkout still occupies the branch. A rebase temporarily detaches it.
  const holder = async (
    clone: string,
    trees: readonly Kept[],
    target: Branch,
    at: string,
    exists = true,
  ) => {
    // A hand switch can occupy a branch that the ledger never assigned.
    // Ask Git once for all worktrees instead of spawning git for every folder.
    if (
      exists &&
      trees.some((tree) => tree.at !== at && tree.branch !== target)
    ) {
      for (const [path, ...fields] of await listedWorktrees(clone)) {
        if (
          !path?.startsWith("worktree ") ||
          !fields.includes(`branch ${branchRef(target)}`)
        )
          continue;
        const actual = trees.find(
          (tree) =>
            tree.at === path.slice("worktree ".length) && tree.at !== at,
        );
        if (actual && FATES_HELD.has(await fateOf(actual))) return actual;
      }
    }
    for (const tree of trees) {
      if (tree.at === at || tree.branch !== target) continue;
      const fate = await fateOf(tree);
      if (!FATES_HELD.has(fate)) continue;
      if (fate === "waited-for" || !(await present(tree))) return tree;
      const on = await attachment(clone, tree);
      if (
        "kind" in on ||
        on.ref === branchRef(target) ||
        (await underwayIn(tree.gitdir)) !== null ||
        (await protectedTree(tree.gitdir))
      )
        return tree;
    }
    return null;
  };

  const headOf = async (
    found: Found,
    use: "observe" | "write" | "land" | "inspect" | "remove",
  ): Promise<string | RepoFault> => {
    if (!(await present(found.kept)))
      return { kind: "missing", path: found.kept.at };
    const branch = found.kept.branch;
    const stopped = (why: string): RepoFault =>
      refusedBy(use === "land" ? unlandedWords(why) : why);
    if (use !== "observe") {
      const underway = await underwayIn(found.kept.gitdir);
      if (underway !== null) return stopped(underwayWords(underway, branch));
    }
    const on = await attachment(found.clone, found.kept);
    if ("kind" in on) return on;
    // Retirement follows the actual commit. This never authorizes a push.
    if (use === "inspect") return on.commit;
    if (use === "remove") {
      if (await protectedTree(found.kept.gitdir))
        return refusedBy(
          "Finish the bisect or unlock the worktree before removing it.",
        );
      if (on.ref !== branchRef(branch)) {
        const privateCount = await counted(found.clone, [
          on.commit,
          "--not",
          ...HELD,
        ]);
        if (typeof privateCount !== "number") return privateCount;
        if (privateCount === 0) return on.commit;
      }
    }
    if (on.ref === "HEAD") return stopped(detachedWords(branch));
    if (on.ref === branchRef(branch)) return on.commit;
    if (use !== "observe")
      return refusedBy(
        switchedWords(branch, on.ref.slice("refs/heads/".length)),
      );
    const head = await resolve(found.clone, branchRef(branch));
    return head ?? { kind: "missing", path: found.kept.at };
  };

  const STATUS = [
    "status",
    "--porcelain",
    "--untracked-files=all",
    "--ignore-submodules=dirty",
    "-z",
  ];

  const changed = async (
    found: Found,
    head: string,
  ): Promise<boolean | RepoFault> => {
    const where: Where = {
      kind: "worktree",
      clone: found.clone,
      kept: found.kept,
    };
    const edited = await git(
      where,
      [
        "diff",
        "--quiet",
        "--no-ext-diff",
        "--no-textconv",
        "--end-of-options",
        head,
        "--",
      ],
      null,
      [],
      NOTHING,
    );
    if (!edited.ok) return edited.code === 1 ? true : refusedBy(edited.stderr);
    // The files can match the recorded commit while the index still holds
    // someone's staged changes. Also check untracked files before removing.
    const status = await done(where, STATUS);
    return typeof status === "string" ? status !== "" : status;
  };

  const counted = async (
    clone: string,
    args: readonly string[],
  ): Promise<number | RepoFault> => {
    const listed = await done({ kind: "clone", clone }, [
      "rev-list",
      "--count",
      ...args,
    ]);
    return typeof listed === "string" ? Number(listed) : listed;
  };

  const recorded = async (): Promise<
    (readonly [string, Ledger])[] | RepoFault
  > => {
    if ((await files.kind(under)).kind === "missing") return [];
    const found: (readonly [string, Ledger])[] = [];
    for (const file of await files.list(under)) {
      if (file.endsWith(".json")) {
        const clone = `${file.slice(0, -".json".length)}.git`;
        const record = await readRecord(clone);
        if (record !== null && "kind" in record) return record;
        if (record !== null) found.push([clone, record]);
      }
    }
    return found;
  };

  const ensure: Repo["ensure"] = (remote, need, signal) => {
    ensures += 1;
    const asked = ensures;
    return inTurn(async () => {
      signal?.throwIfAborted();
      const again = parseRemote(remote);
      if (typeof again !== "string")
        return refusedBy(`${remote} is not a remote git can be handed`);
      const clone = cloneOf(again);
      const record = await readRecord(clone);
      if (record !== null && "kind" in record) return record;
      if ((await files.kind(`${clone}/HEAD`)).kind === "missing") {
        fetched = null;
        await files.createDirAll(under);
        const made = await git(
          { kind: "none" },
          ["init", "--quiet", "--bare", "--", clone],
          signal,
          [],
          NOTHING,
        );
        if (!made.ok) return refusedBy(made.stderr);
      }
      const resolved: Resolved =
        record === null || record.origin === null
          ? await resolvedOf(again, signal)
          : { kind: "kept", origin: record.origin };
      if (resolved.kind !== "kept" && resolved.kind !== "asked")
        return resolved;
      const origin = resolved.kind === "kept" ? resolved.origin : again;
      await settle(clone, origin);
      const served = fetched?.clone === clone && asked <= fetched.serves;
      const needsFetch =
        need === "latest" ? !served : !(await holdsWhole(clone, need, signal));
      if (needsFetch) {
        fetched = null;
        if (record === null) await clearCutOff(clone);
        if (record === null && origin !== again && again.startsWith("/"))
          await takeFrom(again, clone, signal);
        const serves = ensures;
        const unfetched = await fetch(clone, origin, signal);
        if (unfetched !== null) return unfetched;
        fetched = { clone, serves };
      }
      const kept = resolved.kind === "kept" ? resolved.origin : null;
      if (record === null)
        await save(clone, {
          remote: again,
          origin: kept,
          worktrees: [],
          readings: [],
          saves: {},
          going: [],
        });
      if (record !== null && record.origin === null && kept !== null)
        await save(clone, { ...record, origin: kept });
      return { kind: "ensured", dir: { path: clone }, fetched: needsFetch };
    });
  };

  const holdsCopy = async (remote: Remote): Promise<boolean> =>
    (await files.kind(recordFile(cloneOf(remote)))).kind !== "missing";

  const answered = async (
    listed: readonly (readonly [string, Ledger])[],
  ): Promise<{
    readonly kind: "clones";
    readonly clones: readonly Clone[];
  }> => {
    const found: Clone[] = [];
    for (const [clone, record] of listed) {
      const now = await pinned(clone, record, null);
      found.push({
        remote: "kind" in now ? record.remote : now.origin,
        dir: { path: clone },
      });
    }
    return { kind: "clones", clones: found };
  };

  const clones = async (): Promise<
    { readonly kind: "clones"; readonly clones: readonly Clone[] } | RepoFault
  > => {
    const listed = await recorded();
    if ("kind" in listed) return listed;
    if (listed.every(([, record]) => record.origin !== null))
      return answered(listed);
    return serially(async () => {
      const again = await recorded();
      return "kind" in again ? again : answered(again);
    });
  };

  const addWorktree = (
    dir: RepoDir,
    branch: Branch,
    at: string,
    from: BranchFrom,
  ): Promise<{ readonly kind: "added" } | RepoFault> =>
    serially(async () => {
      const clone = dir.path;
      const record = await readRecord(clone);
      if (record === null) return { kind: "missing", path: clone };
      if ("kind" in record) return record;
      const now = await pinned(clone, record, null);
      if ("kind" in now) return now;
      const origin = now.origin;
      await settle(clone, origin);
      const same = record.worktrees.find((each) => each.at === at);
      if (same !== undefined && (await files.kind(at)).kind !== "missing")
        return refusedBy(`${at} is already in use`);
      if (record.readings.some((each) => each.at === at))
        return refusedBy(`${at} is already in use`);
      const others = record.worktrees.filter((each) => each.at !== at);
      if ((await files.kind(at)).kind !== "missing")
        return refusedBy(`${at} is already in use`);
      const where: Where = { kind: "clone", clone };
      const [local = null, theirs = null, main = null] = await resolveAll(
        clone,
        [`refs/heads/${branch}`, `refs/remotes/origin/${branch}`, DEFAULT],
      );
      const held = await holder(clone, others, branch, at, local !== null);
      if (held !== null) return { kind: "taken", branch, at: held.at };
      const unpruned = await prune(clone, at);
      if (unpruned !== null) return unpruned;
      if (local === null && from === "kept")
        return { kind: "no-branch", branch };
      const start = local === null ? (theirs ?? main) : null;
      if (local === null && start === null)
        return refusedBy(
          `${origin} has no branch ${branch} and no default branch`,
        );
      const args =
        start === null
          ? ["worktree", "add", "--quiet", "--", at, branch]
          : [
              "worktree",
              "add",
              "--quiet",
              "--no-track",
              "-b",
              branch,
              "--",
              at,
              start,
            ];
      const added = await done(where, args);
      if (typeof added !== "string") return added;
      const gitdir = await madeAt(clone, at);
      if (gitdir === null)
        return refusedBy(`git made no worktree of ${clone} at ${at}`);
      await save(clone, {
        ...now,
        worktrees: [...others, { at, branch, gitdir }],
      });
      return { kind: "added" };
    });

  const worktrees = async (
    dir: RepoDir,
  ): Promise<
    | { readonly kind: "worktrees"; readonly worktrees: readonly Worktree[] }
    | RepoFault
  > => {
    const record = await readRecord(dir.path);
    if (record === null) return { kind: "missing", path: dir.path };
    if ("kind" in record) return record;
    const listed = record.worktrees.map((each) => ({
      at: each.at,
      branch: each.branch,
    }));
    return {
      kind: "worktrees",
      worktrees: listed.sort((a, b) => a.at.localeCompare(b.at)),
    };
  };

  const checkout = async (
    at: string,
  ): Promise<
    { readonly kind: "checkout"; readonly checkout: Checkout } | RepoFault
  > => {
    const found = await find(at, "local");
    if ("kind" in found) return found;
    const head = await headOf(found, "observe");
    if (typeof head !== "string") return head;
    const dirty = await changed(found, head);
    if (typeof dirty !== "boolean") return dirty;
    const unpushed = await counted(found.clone, [head, "--not", ...HELD]);
    if (typeof unpushed !== "number") return unpushed;
    const base = await resolve(found.clone, DEFAULT);
    const ahead =
      base === null ? 0 : await counted(found.clone, [head, "--not", base]);
    if (typeof ahead !== "number") return ahead;
    return {
      kind: "checkout",
      checkout: {
        remote: found.origin,
        branch: found.kept.branch,
        changed: dirty,
        unpushed,
        ahead,
      },
    };
  };

  const forget = async (found: Found): Promise<void> => {
    const record = await readRecord(found.clone);
    if (record === null || "kind" in record) return;
    await save(found.clone, {
      ...record,
      worktrees: record.worktrees.filter((each) => each.at !== found.kept.at),
    });
  };

  const oversized = async (
    where: Where,
    at: string,
    most: number,
    inside: readonly string[],
  ): Promise<RepoFault | null> => {
    const listed = await done(where, [
      "ls-files",
      "--others",
      "--exclude-standard",
      "-z",
    ]);
    if (typeof listed !== "string") return listed;
    const over: Oversized[] = [];
    for (const file of listed
      .split("\0")
      .filter(
        (one) =>
          one !== "" &&
          !inside.some((path) => one === path || one.startsWith(`${path}/`)),
      )) {
      const bytes = await files.size(`${at}/${file}`);
      if (bytes !== null && bytes > most)
        over.push({ file, bytes, stamp: await files.stamp(`${at}/${file}`) });
    }
    return over.length === 0
      ? null
      : {
          kind: "oversized",
          files: over.sort((one, other) => one.file.localeCompare(other.file)),
          most,
        };
  };

  const unignored = async (
    where: Where,
    paths: readonly string[],
  ): Promise<readonly string[]> => {
    if (paths.length === 0) return [];
    const ran = await git(
      where,
      ["check-ignore", "-z", "--stdin"],
      null,
      [],
      encoder.encode(paths.map((path) => `${path}\0`).join("")),
    );
    const ignored = new Set(ran.stdout.split("\0"));
    return paths.filter((path) => !ignored.has(path));
  };

  const walked = async (
    at: string,
    entries: number,
    signal: AbortSignal | null,
    purpose: "preview" | "verify" = "verify",
  ): Promise<{
    readonly paths: readonly string[];
    readonly whole: boolean;
  }> => {
    const paths: string[] = [];
    const folders = [at];
    let read = 0;
    while (folders.length > 0) {
      signal?.throwIfAborted();
      const folder = folders.pop()!;
      // Only a preview can skip regular files seen at listing time. Removal
      // and cleanup always check each entry, even after a recent preview.
      const regular = purpose === "preview" ? new Set<string>() : undefined;
      const listed = regular
        ? await listWithHints(files, folder, regular)
        : await files.list(folder);
      read += listed.length;
      if (read > entries) return { paths, whole: false };
      if (folder !== at && repositoryAt(listed.map(lastOf))) {
        paths.push(folder.slice(at.length + 1));
        continue;
      }
      for (const entry of listed)
        if (
          lastOf(entry) !== ".git" &&
          !regular?.has(entry) &&
          (await files.kind(entry)).kind === "folder"
        )
          folders.push(entry);
    }
    return { paths, whole: true };
  };

  const filesHeld = async (
    found: Found,
    entries: number,
    signal: AbortSignal | null,
    purpose: "preview" | "verify" = "verify",
  ): Promise<{
    readonly nested: readonly Nested[];
    readonly whole: boolean;
  }> => {
    const walk = await walked(found.kept.at, entries, signal, purpose);
    const nested: Nested[] = walk.paths.map((path) => ({
      path,
      place: "worktree",
    }));
    const modules = `${found.kept.gitdir}/modules`;
    if ((await files.kind(modules)).kind === "folder")
      for (const entry of await files.list(modules))
        nested.push({ path: lastOf(entry), place: "modules" });
    return { nested, whole: walk.whole };
  };

  const heldBy = async (
    found: Found,
    held: { readonly nested: readonly Nested[]; readonly whole: boolean },
  ): Promise<
    | {
        readonly kind: "repositories";
        readonly nested: readonly Nested[];
        readonly whole: boolean;
      }
    | RepoFault
  > => {
    const at = found.kept.at;
    const nested = new Map<string, Nested>();
    const add = (one: Nested): void =>
      void nested.set(`${one.place} ${one.path}`, one);
    held.nested.forEach(add);
    const staged = await done(
      { kind: "worktree", clone: found.clone, kept: found.kept },
      ["ls-files", "--stage", "-z"],
    );
    if (typeof staged !== "string") return staged;
    for (const path of linksOf(staged))
      if (
        (await files.kind(`${at}/${path}`)).kind === "folder" &&
        (await files.list(`${at}/${path}`)).length > 0
      )
        add({ path, place: "worktree" });
    return {
      kind: "repositories",
      nested: [...nested.values()].sort(
        (one, other) =>
          one.path.localeCompare(other.path) ||
          one.place.localeCompare(other.place),
      ),
      whole: held.whole,
    };
  };

  const repositoriesIn = async (
    at: string,
    entries: number,
    signal: AbortSignal | null,
  ): Promise<
    | {
        readonly kind: "repositories";
        readonly nested: readonly Nested[];
        readonly whole: boolean;
      }
    | RepoFault
  > => {
    const found = await find(at, "local");
    if ("kind" in found) return found;
    if (!(await present(found.kept))) return { kind: "missing", path: at };
    const held = await filesHeld(found, entries, signal, "preview");
    return serially(() => heldBy(found, held));
  };

  const keep = async (
    found: Found,
    head: string,
    changes: RefName,
    most: number,
    nested: readonly Nested[],
  ): Promise<RefName | RepoFault> => {
    const where: Where = {
      kind: "worktree",
      clone: found.clone,
      kept: found.kept,
    };
    const own = nested
      .filter((one) => one.place === "worktree")
      .map((one) => one.path);
    const large = await oversized(where, found.kept.at, most, own);
    if (large !== null) return large;
    const index = `${found.kept.gitdir}/tend-changes-index`;
    const apart: Pairs = [["GIT_INDEX_FILE", index]];
    const identity = await identityOf(where, head);
    if ("kind" in identity) return identity;
    const committed = async (
      tree: string,
      parents: readonly string[],
    ): Promise<CommitId | RepoFault> => {
      const made = await git(
        where,
        [
          "commit-tree",
          tree,
          ...parents.flatMap((parent) => ["-p", parent]),
          "-m",
          KEPT_CHANGES,
        ],
        null,
        identity,
        NOTHING,
      );
      if (!made.ok) return refusedBy(made.stderr);
      const commit = parseCommitId(made.stdout);
      return typeof commit === "string"
        ? commit
        : refusedBy(`git made ${made.stdout}, which is not a commit id`);
    };
    try {
      const staged = await done(where, ["write-tree"]);
      if (typeof staged !== "string") return staged;
      const indexed = await committed(staged, [head]);
      if (typeof indexed !== "string") return indexed;
      for (const args of [
        ["read-tree", head],
        [
          "add",
          "--all",
          "--",
          ":/",
          ...(await unignored(where, own)).map(
            (path) => `:(top,exclude,literal)${path}`,
          ),
        ],
      ]) {
        const ran = await git(where, args, null, apart, NOTHING);
        if (!ran.ok) return refusedBy(ran.stderr);
      }
      const tree = await git(where, ["write-tree"], null, apart, NOTHING);
      if (!tree.ok) return refusedBy(tree.stderr);
      const commit = await committed(tree.stdout, [head, indexed]);
      if (typeof commit !== "string") return commit;
      const inClone: Where = { kind: "clone", clone: found.clone };
      const taken = await done(inClone, [
        "for-each-ref",
        "--format=%(refname)",
        changes,
      ]);
      if (typeof taken !== "string") return taken;
      const record = await readRecord(found.clone);
      if (record === null) return { kind: "missing", path: found.clone };
      if ("kind" in record) return record;
      const number = nextSave(
        changes,
        taken.split("\n"),
        record.saves[changes] ?? 0,
      );
      await save(found.clone, {
        ...record,
        saves: { ...record.saves, [changes]: number },
      });
      const saved = `${changes}/${number}` as RefName;
      const kept = await done(inClone, ["update-ref", "--", saved, commit, ""]);
      return typeof kept === "string" ? saved : kept;
    } finally {
      if ((await files.kind(index)).kind !== "missing")
        await files.remove(index);
    }
  };

  const walkedFirst = async (
    at: string,
    entries: number,
    signal: AbortSignal | null,
  ): Promise<{
    readonly nested: readonly Nested[];
    readonly whole: boolean;
  } | null> => {
    const found = await find(at, "local");
    if ("kind" in found || !(await present(found.kept))) return null;
    return filesHeld(found, entries, signal);
  };

  const removeWorktree = async (
    at: string,
    changes: RefName,
    limits: Limits,
    holding: Holding,
    signal: AbortSignal | null,
    wanted: (changes: RefName | null) => boolean | Promise<boolean>,
  ): Promise<
    { readonly kind: "removed"; readonly changes: RefName | null } | RepoFault
  > => {
    const walk = await walkedFirst(at, limits.entries, signal);
    const leaving: { clone: string; going: Going }[] = [];
    const answer = await serially(
      async (): Promise<
        | { readonly kind: "removed"; readonly changes: RefName | null }
        | RepoFault
      > => {
        const found = await find(at, "local");
        if ("kind" in found) return found;
        if (!(await present(found.kept))) {
          await prune(found.clone, at);
          // Git holds the branch as long as it has a record of this worktree.
          const fate = await fateOf(found.kept);
          if (fate !== "waited-for" && fate !== "deleted") await forget(found);
          return { kind: "missing", path: at };
        }
        const head = await headOf(found, "remove");
        if (typeof head !== "string") return head;
        const held = await heldBy(
          found,
          walk ?? (await filesHeld(found, limits.entries, signal)),
        );
        if (held.kind !== "repositories") return held;
        if (keptBy(holding, held))
          return { kind: "nested", nested: held.nested, whole: held.whole };
        const dirty = await changed(found, head);
        if (typeof dirty !== "boolean") return dirty;
        const saved = dirty
          ? await keep(found, head, changes, limits.bytes, held.nested)
          : null;
        if (saved !== null && typeof saved !== "string") return saved;
        if (!(await wanted(saved))) {
          if (saved !== null)
            await done({ kind: "clone", clone: found.clone }, [
              "update-ref",
              "-d",
              "--",
              saved,
            ]);
          return refusedBy(unwantedWords);
        }
        const going = await leavingAs(found, held);
        if ("kind" in going) return going;
        try {
          await files.rename(at, going.at);
        } catch (error) {
          await forgetGoing(found.clone, going);
          throw error;
        }
        leaving.push({ clone: found.clone, going });
        // It is gone from its path, so what git still records is only behind:
        // the next look at a missing worktree brings that up to date.
        await prune(found.clone, at)
          .then((unpruned) => (unpruned === null ? forget(found) : undefined))
          .catch(() => undefined);
        return { kind: "removed", changes: saved };
      },
    );
    // Outside the queue, since it can take minutes. A sweep reports what stays.
    for (const { clone, going } of leaving)
      await gone(clone, going, parentOf(at), limits.entries, null);
    return answer;
  };

  const markerAt = async (folder: string): Promise<string | null> => {
    const file = `${folder}/.git`;
    return (await files.kind(file)).kind === "file"
      ? decoder.decode(await files.read(file))
      : null;
  };

  const leavingAs = async (
    found: Found,
    held: { readonly nested: readonly Nested[]; readonly whole: boolean },
  ): Promise<Going | RepoFault> => {
    const record = await readRecord(found.clone);
    if (record === null) return { kind: "missing", path: found.clone };
    if ("kind" in record) return record;
    let at = `${found.kept.at}.going`;
    for (let n = 2; (await files.kind(at)).kind !== "missing"; n += 1)
      at = `${found.kept.at}.going-${n}`;
    const going: Going = {
      at,
      under: await files.canonicalize(parentOf(at)),
      marker: await markerAt(found.kept.at),
      holds: held.nested
        .filter((one) => one.place === "worktree")
        .map((one) => one.path),
      whole: held.whole,
    };
    await save(found.clone, {
      ...record,
      going: [...record.going.filter((one) => one.at !== at), going],
    });
    return going;
  };

  const isNamed = async (clone: string, { at }: Going): Promise<boolean> => {
    const record = await readRecord(clone);
    return (
      record !== null &&
      !("kind" in record) &&
      record.going.some((one) => one.at === at)
    );
  };

  const forgetGoing = async (clone: string, { at }: Going): Promise<void> => {
    const record = await readRecord(clone);
    if (record === null || "kind" in record) return;
    await save(clone, {
      ...record,
      going: record.going.filter((one) => one.at !== at),
    });
  };

  const isLeft = async (
    { at, under, marker }: Going,
    root: string,
  ): Promise<boolean> =>
    marker !== null &&
    parentOf(at) === root &&
    LEFT_NAME.test(lastOf(at)) &&
    (await files.kind(at)).kind === "folder" &&
    (await files.canonicalize(root)) === under &&
    (await markerAt(at)) === marker;

  const strange = async (
    { at, holds, whole }: Going,
    entries: number,
    signal: AbortSignal | null,
  ): Promise<string | null> => {
    const walk = await walked(at, entries, signal);
    const nested = walk.paths.filter((path) => !holds.includes(path));
    if (nested.length > 0) return strangeWords(nested);
    return walk.whole || !whole
      ? null
      : "Tend could not finish looking through it for repositories of its own";
  };

  const deleting = new Set<string>();

  const gone = async (
    clone: string,
    going: Going,
    root: string,
    entries: number,
    signal: AbortSignal | null,
  ): Promise<string | null> => {
    const { at } = going;
    if (deleting.has(at)) return null;
    deleting.add(at);
    try {
      if (!(await isNamed(clone, going))) return null;
      const inPlace = parentOf(at) === root && LEFT_NAME.test(lastOf(at));
      if (inPlace && (await files.kind(at)).kind === "missing") {
        await serially(() => forgetGoing(clone, going));
        return null;
      }
      if (!(await isLeft(going, root))) {
        await serially(() => forgetGoing(clone, going));
        return NOT_LEFT;
      }
      const why = await strange(going, entries, signal);
      if (why !== null) return why;
      // The look through it can take minutes, so both are asked again.
      if (!(await isNamed(clone, going)) || !(await isLeft(going, root)))
        return null;
      for (const path of await files.list(at))
        if (lastOf(path) !== ".git") await files.remove(path);
      await files.remove(at);
      await serially(() => forgetGoing(clone, going));
      return null;
    } catch (error) {
      return thrownWords(error);
    } finally {
      deleting.delete(at);
    }
  };

  const clearGoing = async (
    root: string,
    entries: number,
    signal: AbortSignal | null,
  ): Promise<
    { readonly kind: "cleared"; readonly stuck: readonly Stuck[] } | RepoFault
  > => {
    const listed = await recorded();
    if ("kind" in listed) return listed;
    const stuck: Stuck[] = [];
    for (const [clone, record] of listed)
      for (const going of record.going) {
        const why = await gone(clone, going, root, entries, signal);
        if (why !== null) stuck.push({ at: going.at, why });
      }
    return { kind: "cleared", stuck };
  };

  const weighed = async (
    clone: string,
    ref: string,
  ): Promise<
    { readonly files: number; readonly bytes: number } | RepoFault
  > => {
    const where: Where = { kind: "clone", clone };
    const changed = await done(where, ["diff-tree", "-r", `${ref}^1`, ref]);
    if (typeof changed !== "string") return changed;
    const blobs = changed
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => line.split(/\s/)[3] ?? "");
    const kept = blobs.filter((blob) => !/^0+$/.test(blob));
    if (kept.length === 0) return { files: blobs.length, bytes: 0 };
    const sized = await git(
      where,
      ["cat-file", "--batch-check=%(objectsize)"],
      null,
      [],
      encoder.encode(kept.map((blob) => `${blob}\n`).join("")),
    );
    if (!sized.ok) return refusedBy(sized.stderr);
    const bytes = sized.stdout
      .split("\n")
      .reduce((sum, line) => sum + (Number(line) || 0), 0);
    return { files: blobs.length, bytes };
  };

  const saved = (
    dir: RepoDir,
  ): Promise<
    { readonly kind: "saved"; readonly saved: readonly Saved[] } | RepoFault
  > =>
    serially(async () => {
      const record = await readRecord(dir.path);
      if (record === null) return { kind: "missing", path: dir.path };
      if ("kind" in record) return record;
      const listed = await done({ kind: "clone", clone: dir.path }, [
        "for-each-ref",
        "--format=%(refname) %(objectname) %(committerdate:unix)",
        "refs/tend/changes",
      ]);
      if (typeof listed !== "string") return listed;
      const found: Saved[] = [];
      for (const line of listed.split("\n").filter((one) => one !== "")) {
        const [name = "", object = "", seconds = ""] = line.split(" ");
        const commit = parseCommitId(object);
        if (typeof commit !== "string")
          return refusedBy(`git listed ${object}, which is not a commit id`);
        const ref = parseRefName(name);
        if (typeof ref !== "string")
          return refusedBy(`git listed ${name}, which is not a ref name`);
        const weight = await weighed(dir.path, ref);
        if ("kind" in weight) return weight;
        found.push({ ref, commit, ...weight, when: Number(seconds) * 1000 });
      }
      return { kind: "saved", saved: found };
    });

  const dropChanges = (
    dir: RepoDir,
    changes: RefName,
    commit: CommitId,
  ): Promise<{ readonly kind: "dropped" } | RepoFault> =>
    serially(async () => {
      const record = await readRecord(dir.path);
      if (record === null) return { kind: "missing", path: dir.path };
      if ("kind" in record) return record;
      const held = await resolve(dir.path, changes);
      if (held === null) return { kind: "missing", path: changes };
      if (held !== commit) return refusedBy(savedElsewhereWords(changes));
      const dropped = await done({ kind: "clone", clone: dir.path }, [
        "update-ref",
        "-d",
        "--",
        changes,
        commit,
      ]);
      return typeof dropped === "string" ? { kind: "dropped" } : dropped;
    });

  const layBack = (
    at: string,
    changes: RefName,
  ): Promise<{ readonly kind: "laid-back" } | RepoFault> =>
    serially(async () => {
      const found = await find(at, "local");
      if ("kind" in found) return found;
      const head = await headOf(found, "write");
      if (typeof head !== "string") return head;
      const [kept = null, on = null, staged = null] = await resolveAll(
        found.clone,
        [changes, `${changes}^1`, `${changes}^2`],
      );
      if (kept === null) return refusedBy(keptNowhereWords(changes));
      const dirty = await changed(found, head);
      if (typeof dirty !== "boolean") return dirty;
      if (dirty) return { kind: "dirty", path: at };
      if (on !== head || staged === null)
        return refusedBy(movedOnWords(found.kept.branch, changes));
      const where: Where = {
        kind: "worktree",
        clone: found.clone,
        kept: found.kept,
      };
      for (const [source, side] of [
        [kept, "--worktree"],
        [staged, "--staged"],
      ] as const) {
        const laid = await done(where, [
          "restore",
          `--source=${source}`,
          side,
          "--",
          ":/",
        ]);
        if (typeof laid !== "string") return laid;
      }
      const dropped = await done({ kind: "clone", clone: found.clone }, [
        "update-ref",
        "-d",
        "--",
        changes,
        kept,
      ]);
      return typeof dropped === "string" ? { kind: "laid-back" } : dropped;
    });

  const keepCommit = (
    at: string,
    to: RefName,
    commit: CommitId,
  ): Promise<{ readonly kind: "kept" } | RepoFault> =>
    serially(async () => {
      const found = await find(at, "local");
      if ("kind" in found) return found;
      const kept = await done({ kind: "clone", clone: found.clone }, [
        "update-ref",
        "--",
        to,
        commit,
      ]);
      return typeof kept === "string" ? { kind: "kept" } : kept;
    });

  const unkept = async (
    clone: string,
    ref: RefName,
    commit: string,
  ): Promise<RepoFault | null> => {
    const dropped = await done({ kind: "clone", clone }, [
      "update-ref",
      "-d",
      "--",
      ref,
      commit,
    ]);
    return typeof dropped === "string" ? null : dropped;
  };

  const dropCommit = (
    at: string,
    from: RefName,
    commit: CommitId,
  ): Promise<{ readonly kind: "dropped" } | RepoFault> =>
    serially(async () => {
      const found = await find(at, "local");
      if ("kind" in found) return found;
      return (await unkept(found.clone, from, commit)) ?? { kind: "dropped" };
    });

  const layBackCommits = (
    at: string,
    commits: RefName,
  ): Promise<{ readonly kind: "laid-back" } | RepoFault> =>
    serially(async () => {
      const found = await find(at, "local");
      if ("kind" in found) return found;
      const head = await headOf(found, "write");
      if (typeof head !== "string") return head;
      const [here = null, theirs = null] = await resolveAll(found.clone, [
        commits,
        tracking(commits) ?? commits,
      ]);
      const kept = here ?? theirs;
      if (kept === null)
        return refusedBy(commitsGoneWords(found.kept.branch, commits));
      const missing = await counted(found.clone, [kept, "--not", head]);
      if (typeof missing !== "number") return missing;
      if (missing > 0) {
        const dirty = await changed(found, head);
        if (typeof dirty !== "boolean") return dirty;
        if (dirty) return { kind: "dirty", path: at };
        const apart = await counted(found.clone, [
          head,
          "--not",
          kept,
          ...HELD,
        ]);
        if (typeof apart !== "number") return apart;
        if (apart > 0)
          return refusedBy(commitsApartWords(found.kept.branch, commits));
        const laid = await done(
          { kind: "worktree", clone: found.clone, kept: found.kept },
          ["reset", "--quiet", "--keep", kept],
        );
        if (typeof laid !== "string") return laid;
      }
      const stuck =
        here === null ? null : await unkept(found.clone, commits, here);
      return stuck ?? { kind: "laid-back" };
    });

  const unpushed = (
    at: string,
    signal: AbortSignal | null,
  ): Promise<
    | { readonly kind: "unpushed"; readonly commits: readonly CommitId[] }
    | RepoFault
  > =>
    serially(async () => {
      const found = await find(at, "remote");
      if ("kind" in found) return found;
      const head = await headOf(found, "inspect");
      if (typeof head !== "string") return head;
      const unfetched = await fetch(found.clone, found.origin, signal);
      if (unfetched !== null) return unfetched;
      const listed = await done({ kind: "clone", clone: found.clone }, [
        "rev-list",
        "--topo-order",
        head,
        "--not",
        ...HELD,
      ]);
      if (typeof listed !== "string") return listed;
      const commits: CommitId[] = [];
      for (const line of listed.split("\n").filter((each) => each !== "")) {
        const id = parseCommitId(line);
        if (typeof id !== "string")
          return refusedBy(`git listed ${line}, which is not a commit id`);
        commits.push(id);
      }
      return { kind: "unpushed", commits };
    });

  const rejectedOf = (
    ran: Ran,
    to: RefName,
  ): Extract<RepoFault, { readonly kind: "rejected" }> | null => {
    const refused = ran.stdout.split("\n").find((line) => line.startsWith("!"));
    if (refused === undefined) return null;
    const said = ran.stderr
      .split("\n")
      .filter((line) => line.startsWith("remote:"))
      .map((line) => line.slice("remote:".length).trim());
    return {
      kind: "rejected",
      to,
      why: [refused.split("\t").pop() ?? refused, ...said]
        .filter((each) => each !== "")
        .join("; "),
    };
  };

  const remoteTip = (
    at: string,
    ref: RefName,
    signal: AbortSignal | null,
  ): Promise<
    { readonly kind: "tip"; readonly commit: CommitId | null } | RepoFault
  > =>
    serially(async () => {
      const found = await find(at, "remote");
      if ("kind" in found) return found;
      const ran = await git(
        { kind: "clone", clone: found.clone },
        ["ls-remote", "--", found.origin, ref],
        signal,
        [],
        NOTHING,
      );
      if (!ran.ok) return unreached(found.origin, ran.stderr, signal);
      const line = ran.stdout
        .split("\n")
        .find((one) => one.endsWith(`\t${ref}`));
      if (line === undefined) return { kind: "tip", commit: null };
      const commit = parseCommitId(line.slice(0, line.indexOf("\t")));
      return typeof commit === "string"
        ? { kind: "tip", commit }
        : refusedBy(
            `${found.origin} named ${commit.text} as the tip of ${ref}`,
          );
    });

  const push = (
    at: string,
    sent: Push,
    signal: AbortSignal | null,
  ): Promise<{ readonly kind: "pushed" } | RepoFault> =>
    serially(async () => {
      const found = await find(at, "remote");
      if ("kind" in found) return found;
      const head = await headOf(found, "write");
      if (typeof head !== "string") return head;
      if (
        "standing" in sent &&
        !standsAt(found.kept.branch, head, sent.standing)
      )
        return refusedBy(
          elsewhereWords(found.kept.branch, head, sent.standing),
        );
      const lease =
        sent.lease === null
          ? []
          : [
              `--force-with-lease=${sent.to}:${sent.lease === "absent" ? "" : sent.lease}`,
            ];
      const where: Where = { kind: "clone", clone: found.clone };
      const ran = await git(
        where,
        [
          "push",
          "--porcelain",
          "--no-verify",
          ...lease,
          "--",
          found.origin,
          `${head}:${sent.to}`,
        ],
        signal,
        [],
        NOTHING,
      );
      const refused = rejectedOf(ran, sent.to);
      if (refused !== null) return refused;
      if (!ran.ok) return unreached(found.origin, ran.stderr, signal);
      const mirror = tracking(sent.to);
      if (mirror === null) return { kind: "pushed" };
      const kept = await done(where, ["update-ref", "--", mirror, head]);
      return typeof kept === "string" ? { kind: "pushed" } : kept;
    });

  const identityOf = async (
    where: Where,
    head: string,
  ): Promise<Pairs | RepoFault> => {
    const commit = await done(where, ["cat-file", "commit", head]);
    if (typeof commit !== "string") return commit;
    const author = /^author (.*) <([^>]*)>/m.exec(commit);
    const [name, email] = [author?.[1] ?? "", author?.[2] ?? ""];
    return [
      ["GIT_AUTHOR_NAME", name],
      ["GIT_AUTHOR_EMAIL", email],
      ["GIT_COMMITTER_NAME", name],
      ["GIT_COMMITTER_EMAIL", email],
    ];
  };

  const cleanAt = async (
    found: Found,
    expected: { readonly ref: string; readonly commit: CommitId },
  ): Promise<RepoFault | null> => {
    const underway = await underwayIn(found.kept.gitdir);
    if (underway !== null)
      return refusedBy(underwayWords(underway, found.kept.branch));
    const on = await attachment(found.clone, found.kept);
    if ("kind" in on) return on;
    if (on.ref !== expected.ref || on.commit !== expected.commit)
      return refusedBy(
        "The checkout changed. Check the branch and commit before trying again.",
      );
    const dirty = await changed(found, expected.commit);
    if (typeof dirty !== "boolean") return dirty;
    return dirty ? { kind: "dirty", path: found.kept.at } : null;
  };

  const checkoutFiles = (
    where: Where,
    prefix: readonly string[],
    args: readonly string[],
  ) =>
    done(where, [
      ...prefix,
      "checkout",
      "--quiet",
      "--no-overwrite-ignore",
      ...args,
    ]).catch((error: unknown) => refusedBy(thrownWords(error)));

  type Position = { readonly ref: string; readonly commit: string };

  // Only switch back over paths that still hold exactly what we put there.
  // A normal checkout keeps unrelated edits, including their staging.
  const switchBack = async (
    found: Found,
    installed: Position,
    previous: Position,
    replay: Reading | null,
  ): Promise<RepoFault | null> => {
    const where: Where = {
      kind: "worktree",
      clone: found.clone,
      kept: found.kept,
    };
    const unknown = refusedBy(
      "The checkout changed during the switch. Check its branch, index and files before continuing.",
    );
    const current = await attachment(found.clone, found.kept);
    if ("kind" in current) return current;
    // An unchanged HEAD cannot distinguish a partial checkout from a person's staging.
    if (
      current.ref === previous.ref &&
      current.commit === previous.commit &&
      (replay === null || (await headIn(replay.gitdir)) === previous.commit)
    ) {
      const dirty = await changed(found, previous.commit);
      if (typeof dirty !== "boolean") return dirty;
      return dirty
        ? refusedBy(
            "HEAD stayed put, but the index or files changed. Check git status, git diff --cached and git diff before continuing. Nothing was rolled back.",
          )
        : null;
    }
    const prefix = replay === null ? [] : [`--git-dir=${replay.gitdir}`];
    const matches = async (expected: Position) => {
      const on = await attachment(found.clone, found.kept);
      const actual = replay === null ? expected : previous;
      if ("kind" in on || on.ref !== actual.ref || on.commit !== actual.commit)
        return false;
      if (replay !== null && (await headIn(replay.gitdir)) !== expected.commit)
        return false;
      const status = await done(where, [...prefix, ...STATUS]);
      if (typeof status !== "string") return false;
      if (status === "") return true;
      const changes = await done(where, [
        "diff",
        "--no-renames",
        "--name-status",
        "-z",
        installed.commit,
        previous.commit,
        "--",
      ]);
      if (typeof changes !== "string" || changes.includes("\uFFFD"))
        return false;
      const paths = changes.split("\0").filter((_, i) => i % 2 === 1);
      return (
        paths.length === 0 ||
        (await done(where, [
          ...prefix,
          "--literal-pathspecs",
          ...STATUS,
          "--",
          ...paths,
        ])) === ""
      );
    };
    if (!(await matches(installed))) return unknown;
    await checkoutFiles(
      where,
      prefix,
      replay === null
        ? [previous.ref.slice("refs/heads/".length)]
        : ["--detach", previous.commit],
    );
    return (await matches(previous)) ? null : unknown;
  };

  const acknowledged = async (
    output: ReadableStream<Uint8Array>,
    expected: readonly string[],
    signal: AbortSignal | null,
  ): Promise<boolean> => {
    const reader = output.getReader();
    const stop = () => {
      void reader.cancel().catch(() => undefined);
    };
    signal?.addEventListener("abort", stop, { once: true });
    try {
      signal?.throwIfAborted();
      let reply = "";
      while (!expected.includes(reply)) {
        const chunk = await reader.read();
        signal?.throwIfAborted();
        if (chunk.done) return false;
        reply += decoder.decode(chunk.value);
        if (!expected.some((line) => line.startsWith(reply))) return false;
      }
      return true;
    } finally {
      signal?.removeEventListener("abort", stop);
      reader.releaseLock();
    }
  };

  const finishTransaction = async (
    { input, output, group }: Piped,
    committed: boolean,
  ): Promise<boolean> => {
    let ended = false;
    const exited = group.wait().then(() => {
      ended = true;
    });
    const sent =
      committed ||
      (await input.write(encoder.encode("abort\n")).then(
        () => true,
        () => false,
      ));
    const close = () =>
      input.close().then(
        () => true,
        () => false,
      );
    if (!(await close()) && !(await close())) {
      // Git keeps reading after releasing its locks. Only a terminal reply
      // lets us end an idle process whose input we could not close.
      if (
        !sent ||
        !(await acknowledged(output, ["commit: ok\n", "abort: ok\n"], null))
      )
        return false;
      if (!ended) await group.kill();
    }
    await exited;
    return true;
  };

  const installReplay = async (
    found: Found,
    asked: BranchAt,
    replay: Reading,
    commit: CommitId,
    signal: AbortSignal | null,
  ): Promise<RepoFault | null> => {
    const where: Where = {
      kind: "worktree",
      clone: found.clone,
      kept: found.kept,
    };
    const cmd = await gitCommand(where, ["update-ref", "--stdin"], [], NOTHING);
    if ("why" in cmd) return refusedBy(cmd.why);
    const started = await processes.pipe(cmd);
    if (started.kind !== "started") return refusedBy(spawnFaultWords(started));
    const { input, output, errors } = started.piped;
    const ref = branchRef(asked.branch);
    const temporary = [`--git-dir=${replay.gitdir}`];
    let fault: RepoFault | null = null;
    let sent = false;
    let finished: boolean;
    try {
      // Prepare locks the branch and its HEAD.
      await input.write(
        encoder.encode(
          `start\nupdate ${ref} ${commit} ${asked.head}\nprepare\n`,
        ),
      );
      if (!(await acknowledged(output, ["start: ok\nprepare: ok\n"], signal)))
        return refusedBy(
          decoder.decode(errors()).trim() ||
            "Git could not lock the branch at the requested commit.",
        );
      const blocked = await cleanAt(found, { ref, commit: asked.head });
      if (blocked !== null) return blocked;
      signal?.throwIfAborted();
      // Switch the real files and index, but only ever detach the disposable HEAD.
      const checked = await checkoutFiles(where, temporary, [
        "--detach",
        commit,
      ]);
      if (typeof checked !== "string") fault = checked;
      else {
        const state = await done(where, [...temporary, ...STATUS]);
        if (typeof state !== "string") fault = state;
        else if (state !== "") fault = { kind: "dirty", path: found.kept.at };
        else {
          signal?.throwIfAborted();
          await input.write(encoder.encode("commit\n"));
          sent = true;
        }
      }
    } catch (error) {
      fault = refusedBy(thrownWords(error));
    } finally {
      finished = await finishTransaction(started.piped, sent).catch(
        () => false,
      );
    }
    const now = await attachment(found.clone, found.kept);
    if (!finished)
      return refusedBy(
        "Git did not confirm that the transaction ended. Check the branch and index before continuing.",
      );
    if ("kind" in now) return now;
    if (now.ref === ref && now.commit === commit) return cleanAt(found, now);
    if (now.ref === ref && now.commit === asked.head) {
      const failed = await switchBack(found, { ref, commit }, now, replay);
      if (failed !== null) return failed;
    }
    signal?.throwIfAborted();
    return (
      fault ??
      refusedBy(
        decoder.decode(errors()).trim() || "Git could not update the branch.",
      )
    );
  };

  let replays = 0;
  const rebase = (
    at: string,
    base: Branch,
    asked: BranchAt,
    signal: AbortSignal | null,
  ): Promise<
    { readonly kind: "rebased"; readonly commit: CommitId } | RepoFault
  > =>
    serially(async () => {
      const found = await find(at, "remote");
      if ("kind" in found) return found;
      const head = await headOf(found, "write");
      if (typeof head !== "string") return head;
      if (!standsAt(found.kept.branch, head, asked))
        return refusedBy(elsewhereWords(found.kept.branch, head, asked));
      const dirty = await changed(found, "HEAD");
      if (typeof dirty !== "boolean") return dirty;
      if (dirty) return { kind: "dirty", path: at };
      const unfetched = await fetch(found.clone, found.origin, signal);
      if (unfetched !== null) return unfetched;
      const theirs = await resolve(found.clone, `refs/remotes/origin/${base}`);
      if (theirs === null) return refusedBy(absentWords(base, found.origin));
      const clone = found.clone;
      signal?.throwIfAborted();
      let scratch: string;
      do {
        scratch = `${clone}/tend-replay-${++replays}`;
      } while ((await files.kind(scratch)).kind !== "missing");
      const replay = await detachedAt(clone, scratch, asked.head);
      if ("kind" in replay) return replay;
      const where: Where = { kind: "worktree", clone, kept: replay };
      let tip: CommitId | null = null;
      try {
        const identity = await identityOf(where, head);
        if ("kind" in identity) return identity;
        const ran = await git(
          where,
          [
            "-c",
            "rebase.updateRefs=false",
            "rebase",
            "--quiet",
            "--no-autostash",
            theirs,
          ],
          signal,
          [...identity, ["GIT_EDITOR", "true"]],
          NOTHING,
        );
        signal?.throwIfAborted();
        if (!ran.ok) {
          const unmerged = await done(where, [
            "diff",
            "--name-only",
            "--diff-filter=U",
          ]);
          return refusedBy(
            typeof unmerged === "string" && unmerged !== ""
              ? conflictedWords(found.kept.branch, base, unmerged.split("\n"))
              : ran.stderr,
          );
        }
        const now = await done(where, ["rev-parse", "--verify", "HEAD"]);
        if (typeof now !== "string") return now;
        const commit = parseCommitId(now);
        if (typeof commit !== "string")
          return refusedBy(`git left ${now}, which is not a commit id`);
        if (commit === asked.head) {
          const fault = await cleanAt(found, {
            ref: branchRef(asked.branch),
            commit,
          });
          signal?.throwIfAborted();
          return fault ?? { kind: "rebased", commit };
        }
        tip = commit;
        const reset = await done(where, [
          "update-ref",
          "--no-deref",
          "HEAD",
          asked.head,
          commit,
        ]);
        if (typeof reset !== "string") return reset;
        const fault = await installReplay(found, asked, replay, commit, signal);
        return fault ?? { kind: "rebased", commit };
      } finally {
        if (await recordedAt(replay)) {
          if ((await underwayIn(replay.gitdir)) === "rebase")
            await done(where, ["rebase", "--abort"]);
          if (tip !== null && (await headIn(replay.gitdir)) === asked.head)
            await done(where, [
              "update-ref",
              "--no-deref",
              "HEAD",
              tip,
              asked.head,
            ]);
          await done({ kind: "clone", clone }, [
            "worktree",
            "remove",
            "--",
            scratch,
          ]);
        }
      }
    });

  const squash = (
    at: string,
    base: Branch,
    message: string,
    asked: BranchAt,
  ): Promise<
    { readonly kind: "squashed"; readonly commit: CommitId } | RepoFault
  > =>
    serially(async () => {
      const found = await find(at, "local");
      if ("kind" in found) return found;
      const head = await headOf(found, "write");
      if (typeof head !== "string") return head;
      if (!standsAt(found.kept.branch, head, asked))
        return refusedBy(elsewhereWords(found.kept.branch, head, asked));
      const theirs = await resolve(found.clone, `refs/remotes/origin/${base}`);
      if (theirs === null)
        return refusedBy(`${found.origin} has no branch ${base}`);
      const where: Where = { kind: "clone", clone: found.clone };
      const fork = await git(
        where,
        ["merge-base", "--end-of-options", head, theirs],
        null,
        [],
        NOTHING,
      );
      if (!fork.ok)
        return refusedBy(
          fork.stderr === ""
            ? `${found.kept.branch} shares no commit with ${base}`
            : fork.stderr,
        );
      if (fork.stdout === head)
        return refusedBy(
          `${found.kept.branch} has no commits since it left ${base}`,
        );
      const identity = await identityOf(where, head);
      if ("kind" in identity) return identity;
      const made = await git(
        where,
        ["commit-tree", `${head}^{tree}`, "-p", fork.stdout, "-m", message],
        null,
        identity,
        NOTHING,
      );
      if (!made.ok) return refusedBy(made.stderr);
      const squashed = parseCommitId(made.stdout);
      if (typeof squashed !== "string")
        return refusedBy(`git made ${made.stdout}, which is not a commit id`);
      const moved = await done(where, [
        "update-ref",
        "--",
        `refs/heads/${found.kept.branch}`,
        squashed,
        head,
      ]);
      return typeof moved === "string"
        ? { kind: "squashed", commit: squashed }
        : moved;
    });

  const readingAt = async (
    at: string,
  ): Promise<
    | {
        readonly clone: string;
        readonly record: Ledger;
        readonly reading: Reading;
      }
    | RepoFault
    | null
  > => {
    const listed = await recorded();
    if ("kind" in listed) return listed;
    for (const [clone, record] of listed) {
      const reading = record.readings.find((each) => each.at === at);
      if (reading !== undefined) return { clone, record, reading };
    }
    return null;
  };

  const readsNothing = async (at: string): Promise<boolean> =>
    (await readingAt(at)) === null;

  const emptied = async (at: string): Promise<void> => {
    if ((await files.kind(at)).kind !== "folder") return;
    for (const inside of await files.list(at)) await files.remove(inside);
  };

  const left = async (clone: string, at: string): Promise<RepoFault | null> => {
    await emptied(at);
    const unpruned = await prune(clone, at);
    if (unpruned !== null) return unpruned;
    const record = await readRecord(clone);
    if (record === null || "kind" in record) return record;
    await save(clone, {
      ...record,
      readings: record.readings.filter((each) => each.at !== at),
    });
    return null;
  };

  const refreshed = async (
    clone: string,
    reading: Reading,
    tip: CommitId,
  ): Promise<Read | RepoFault> => {
    const where: Where = { kind: "worktree", clone, kept: reading };
    const moved = await done(where, [
      "checkout",
      "--quiet",
      "--detach",
      "--force",
      tip,
    ]);
    if (typeof moved !== "string") return moved;
    const cleaned = await done(where, ["clean", "--quiet", "-d", "--force"]);
    return typeof cleaned === "string"
      ? { kind: "refreshed", commit: tip }
      : cleaned;
  };

  const commitAt = async (
    clone: string,
    ref: string,
  ): Promise<CommitId | null> => {
    const found = parseCommitId((await resolve(clone, ref)) ?? "");
    return typeof found === "string" ? found : null;
  };

  const pinnedAt = async (
    clone: string,
    origin: Remote,
    pin: ReadingAt,
    signal: AbortSignal | null,
  ): Promise<CommitId | RepoFault> => {
    if (pin.kind === "tip")
      return (
        (await commitAt(clone, DEFAULT)) ??
        refusedBy(`${origin} has no default branch`)
      );
    const commits = commitsRead(pin);
    if (await holdsWhole(clone, commits, signal)) return pin.commit;
    if (pin.from.kind === "remote") {
      const refs = pin.from.refs.map(
        (ref) => `+${ref}:${PINNED}${ref.slice("refs/".length)}`,
      );
      const ran = await git(
        { kind: "clone", clone },
        [
          "fetch",
          "--quiet",
          "--no-tags",
          "--no-write-fetch-head",
          "--no-recurse-submodules",
          "--",
          origin,
          ...refs,
        ],
        signal,
        [],
        NOTHING,
      );
      if (!ran.ok) return unreached(origin, ran.stderr, signal);
    }
    for (const commit of commits)
      if (!(await holdsWhole(clone, [commit], signal)))
        return refusedBy(unheldWords(commit, origin, pin.from));
    return pin.commit;
  };

  const detachedAt = async (
    clone: string,
    at: string,
    tip: CommitId,
  ): Promise<Reading | RepoFault> => {
    const added = await done({ kind: "clone", clone }, [
      "worktree",
      "add",
      "--quiet",
      "--detach",
      "--",
      at,
      tip,
    ]);
    if (typeof added !== "string") return added;
    const gitdir = await madeAt(clone, at);
    if (gitdir === null)
      return refusedBy(`git made no checkout of ${clone} at ${at}`);
    return { at, gitdir };
  };

  const placedAt = async (
    clone: string,
    at: string,
    tip: CommitId,
  ): Promise<Extract<Read, { readonly kind: "placed" }> | RepoFault> => {
    await emptied(at);
    const unpruned = await prune(clone, at);
    if (unpruned !== null) return unpruned;
    const reading = await detachedAt(clone, at, tip);
    if ("kind" in reading) return reading;
    const now = await readRecord(clone);
    if (now === null || "kind" in now)
      return now ?? { kind: "missing", path: clone };
    await save(clone, { ...now, readings: [...now.readings, reading] });
    return { kind: "placed", commit: tip };
  };

  const read = (
    dir: RepoDir,
    at: string,
    pin: ReadingAt,
    signal: AbortSignal | null,
  ): Promise<Read | RepoFault> =>
    serially(async () => {
      signal?.throwIfAborted();
      const clone = dir.path;
      const record = await readRecord(clone);
      if (record === null) return { kind: "missing", path: clone };
      if ("kind" in record) return record;
      if (record.worktrees.some((each) => each.at === at))
        return refusedBy(`${at} is already in use`);
      const now = await pinned(clone, record, signal);
      if ("kind" in now) return now;
      const origin = now.origin;
      await settle(clone, origin);
      const tip = await pinnedAt(clone, origin, pin, signal);
      if (typeof tip !== "string") return tip;
      const held = await readingAt(at);
      if (held !== null && "kind" in held) return held;
      if (
        held !== null &&
        held.clone === clone &&
        (await present(held.reading))
      )
        return refreshed(clone, held.reading, tip);
      const gone = held === null ? null : await left(held.clone, at);
      if (gone !== null) return { kind: "emptied", fault: gone };
      const placed = await placedAt(clone, at, tip);
      return placed.kind === "placed"
        ? placed
        : { kind: "emptied", fault: placed };
    });

  const readings = async (
    dir: RepoDir,
  ): Promise<
    | { readonly kind: "readings"; readonly readings: readonly string[] }
    | RepoFault
  > => {
    const record = await readRecord(dir.path);
    if (record === null) return { kind: "missing", path: dir.path };
    if ("kind" in record) return record;
    return {
      kind: "readings",
      readings: record.readings
        .map((each) => each.at)
        .sort((a, b) => a.localeCompare(b)),
    };
  };

  const unread = (
    at: string,
    signal: AbortSignal | null,
  ): Promise<{ readonly kind: "unread" } | RepoFault> =>
    serially(async () => {
      signal?.throwIfAborted();
      const held = await readingAt(at);
      if (held === null) return { kind: "missing", path: at };
      if ("kind" in held) return held;
      const gone = await left(held.clone, at);
      return gone ?? { kind: "unread" };
    });

  const defaultOf = async (
    clone: string,
    remote: Remote,
    signal: AbortSignal | null,
    so: string,
  ): Promise<string | RepoFault> => {
    const ran = await git(
      { kind: "clone", clone },
      ["ls-remote", "--symref", "--", remote, "HEAD"],
      signal,
      [],
      NOTHING,
    );
    if (!ran.ok) return unreached(remote, ran.stderr, signal);
    const named = /^ref: refs\/heads\/(\S+)\tHEAD$/m.exec(ran.stdout)?.[1];
    return named === undefined ? refusedBy(noDefaultWords(remote, so)) : named;
  };

  const stranded = async (
    clone: string,
    branch: Branch,
    along: readonly Branch[],
  ): Promise<number | RepoFault> =>
    (await resolve(clone, `refs/heads/${branch}`)) === null
      ? 0
      : counted(clone, [
          `refs/heads/${branch}`,
          "--not",
          ...HELD,
          ...along.map(branchRef),
        ]);

  const UNDERWAY: readonly (readonly [string, Underway])[] = [
    ["rebase-merge", "rebase"],
    ["rebase-apply", "rebase"],
    ["MERGE_HEAD", "merge"],
    ["CHERRY_PICK_HEAD", "cherry-pick"],
  ];

  const underwayIn = async (gitdir: string): Promise<Underway | null> => {
    const found = await Promise.all(
      UNDERWAY.map(async ([marker, underway]) =>
        (await files.kind(`${gitdir}/${marker}`)).kind === "missing"
          ? null
          : underway,
      ),
    );
    return found.find((one) => one !== null) ?? null;
  };

  const switched = async (
    found: Found,
    from: { readonly ref: string; readonly commit: CommitId },
    to: Branch,
    mine: string | null,
    theirs: string | null,
  ): Promise<RepoFault | null> => {
    const where: Where = {
      kind: "worktree",
      clone: found.clone,
      kept: found.kept,
    };
    const ref = branchRef(to);
    const tip = theirs ?? mine ?? from.commit;
    const refresh = async (old: string, next: string) => {
      const listed = await listedWorktrees(found.clone);
      if (
        listed.length === 0 ||
        listed.some((fields) => fields.includes(`branch ${ref}`))
      )
        return refusedBy(`Cannot refresh ${to} without knowing it is free.`);
      return done(where, ["update-ref", "--", ref, next, old]);
    };
    if (mine !== null && mine !== tip) {
      const updated = await refresh(mine, tip);
      if (typeof updated !== "string") return updated;
    }
    const args = mine === null ? ["--no-track", "-b", to, tip] : [to];
    const moved = await checkoutFiles(where, [], args);
    const on = await attachment(found.clone, found.kept);
    if ("kind" in on) return on;
    const stayed = refusedBy(
      "The branch changed during the switch. Check where it stands before trying again.",
    );
    let fault: RepoFault = typeof moved === "string" ? stayed : moved;
    if (on.ref === ref && on.commit === tip) {
      const source = await resolve(found.clone, from.ref);
      if (source === null) return stayed;
      const blocked = await cleanAt(found, on);
      if (source === from.commit && blocked === null) return null;
      const failed = await switchBack(
        found,
        on,
        { ref: from.ref, commit: source },
        null,
      );
      if (failed !== null) return failed;
      fault = blocked ?? stayed;
    } else if (on.ref === from.ref && on.commit === from.commit) {
      const failed = await switchBack(found, { ref, commit: tip }, from, null);
      if (failed !== null) return failed;
    } else return stayed;
    if (mine !== null && mine !== tip) {
      const restored = await refresh(tip, mine);
      if (typeof restored !== "string") return restored;
    }
    return fault;
  };

  const move = (
    at: string,
    to: Branch,
    absent: Absent,
    leaving: Leaving,
    signal: AbortSignal | null,
  ): Promise<{ readonly kind: "moved"; readonly from: Branch } | RepoFault> =>
    serially(async () => {
      const found = await find(at, "remote");
      if ("kind" in found) return found;
      if (!(await present(found.kept))) return { kind: "missing", path: at };
      const from = found.kept.branch;
      const underway = await underwayIn(found.kept.gitdir);
      if (underway !== null) return refusedBy(underwayWords(underway, from));
      const on = await attachment(found.clone, found.kept);
      if ("kind" in on) return on;
      if (on.ref === "HEAD") return refusedBy(detachedWords(from));
      const dirty = await changed(found, "HEAD");
      if (typeof dirty !== "boolean") return dirty;
      if (dirty) return { kind: "dirty", path: at };
      const unfetched = await fetch(found.clone, found.origin, signal);
      if (unfetched !== null) return unfetched;
      const standing = on.ref === branchRef(to);
      if (from === to && standing)
        return (await cleanAt(found, on)) ?? { kind: "moved", from };
      const main = await defaultOf(
        found.clone,
        found.origin,
        signal,
        "so no worktree is moved",
      );
      if (typeof main !== "string") return main;
      if (main === to) return refusedBy(defaultWords(to, found.origin));
      const held = await holder(found.clone, found.record.worktrees, to, at);
      if (held !== null) return { kind: "taken", branch: to, at: held.at };
      const [mine = null, theirs = null] = await resolveAll(found.clone, [
        `refs/heads/${to}`,
        `refs/remotes/origin/${to}`,
      ]);
      const nobody = mine === null && theirs === null;
      const left =
        from === to || leaving === "landed" || (nobody && absent === "make")
          ? 0
          : await stranded(found.clone, from, standing ? [to] : []);
      if (typeof left !== "number") return left;
      if (left > 0)
        return refusedBy(
          absent === "make"
            ? strandedOntoWords(from, to, left)
            : strandedWords(from, left),
        );
      if (nobody && absent === "refuse")
        return refusedBy(absentWords(to, found.origin));
      if (!standing) await vacate(found.record.worktrees, to);
      const ahead =
        !standing && mine !== null && theirs !== null && mine !== theirs
          ? await stranded(found.clone, to, [])
          : 0;
      if (typeof ahead !== "number") return ahead;
      const blocked = await cleanAt(found, on);
      if (blocked !== null) return blocked;
      signal?.throwIfAborted();
      if (!standing) {
        const moved = await switched(
          found,
          on,
          to,
          mine,
          ahead > 0 ? null : theirs,
        );
        if (moved !== null) return moved;
      }
      const now = await readRecord(found.clone);
      if (now === null || "kind" in now)
        return now ?? { kind: "missing", path: found.clone };
      await save(found.clone, {
        ...now,
        worktrees: now.worktrees.map((each) =>
          each.at === at ? { ...each, branch: to } : each,
        ),
      });
      return { kind: "moved", from };
    });

  const fetchHeld = (
    remote: Remote,
    signal: AbortSignal,
    started: () => void,
  ): Promise<
    { readonly kind: "fetched" } | { readonly kind: "uncloned" } | RepoFault
  > =>
    serially(async () => {
      signal.throwIfAborted();
      started();
      const again = parseRemote(remote);
      if (typeof again !== "string")
        return refusedBy(`${remote} is not a remote git can be handed`);
      const clone = cloneOf(again);
      const record = await readRecord(clone);
      if (
        record === null ||
        (await files.kind(`${clone}/HEAD`)).kind === "missing"
      )
        return { kind: "uncloned" };
      if ("kind" in record) return record;
      const now = await pinned(clone, record, signal);
      if ("kind" in now) return now;
      await settle(clone, now.origin);
      const unfetched = await fetch(clone, now.origin, signal);
      return unfetched === null ? { kind: "fetched" } : unfetched;
    });

  const holds = async (
    clone: string,
    held: string,
    by: string,
  ): Promise<boolean | RepoFault> => {
    const ran = await git(
      { kind: "clone", clone },
      ["merge-base", "--is-ancestor", "--end-of-options", held, by],
      null,
      [],
      NOTHING,
    );
    if (ran.ok) return true;
    return ran.code === 1 ? false : refusedBy(ran.stderr);
  };

  const folderOf = (remote: Remote): string | null => {
    if (remote.startsWith("/")) return remote;
    if (!URL.canParse(remote)) return null;
    const address = new URL(remote);
    const here =
      address.protocol === "file:" &&
      (address.hostname === "" || address.hostname === "localhost");
    return here ? decodeURIComponent(address.pathname) : null;
  };

  const checkedOutAt = async (
    remote: Remote,
    signal: AbortSignal | null,
  ): Promise<boolean> => {
    const named = folderOf(remote);
    if (named === null || (await files.kind(named)).kind === "missing")
      return false;
    const folder = await files.canonicalize(named);
    const bare = await git(
      { kind: "none" },
      ["-C", folder, "rev-parse", "--is-bare-repository"],
      signal,
      ceilingAbove(folder),
      NOTHING,
    );
    return bare.ok && bare.stdout !== "true";
  };

  const landHead = (
    at: string,
    signal: AbortSignal | null,
  ): Promise<Landing | RepoFault> =>
    serially(async () => {
      const found = await find(at, "remote");
      if ("kind" in found) return found;
      const head = await headOf(found, "land");
      if (typeof head !== "string") return head;
      const commit = parseCommitId(head);
      if (typeof commit !== "string")
        return refusedBy(
          `git read ${head} as the worktree's head, which is not a commit id`,
        );
      if (await checkedOutAt(found.origin, signal))
        return refusedBy(checkoutWords(found.origin));
      const named = await defaultOf(
        found.clone,
        found.origin,
        signal,
        "so nothing lands",
      );
      if (typeof named !== "string") return named;
      const main = parseBranch(named);
      if (typeof main !== "string")
        return refusedBy(
          `${found.origin} names ${named} as its default branch, which git cannot be handed as a branch`,
        );
      const unfetched = await fetch(found.clone, found.origin, signal);
      if (unfetched !== null) return unfetched;
      const theirs = await resolve(found.clone, `refs/remotes/origin/${main}`);
      if (theirs === null) return refusedBy(absentWords(main, found.origin));
      const there = await holds(found.clone, head, theirs);
      if (typeof there !== "boolean") return there;
      if (there) return { kind: "already", branch: main, commit };
      const ahead = await holds(found.clone, theirs, head);
      if (typeof ahead !== "boolean") return ahead;
      if (!ahead) return { kind: "moved", branch: main };
      const to = branchRef(main);
      const where: Where = { kind: "clone", clone: found.clone };
      const ran = await git(
        where,
        [
          "push",
          "--porcelain",
          "--no-verify",
          "--",
          found.origin,
          `${head}:${to}`,
        ],
        signal,
        [],
        NOTHING,
      );
      const refused = rejectedOf(ran, to);
      if (refused !== null)
        return /non-fast-forward|fetch first/.test(refused.why)
          ? { kind: "moved", branch: main }
          : refused;
      if (!ran.ok) return unreached(found.origin, ran.stderr, signal);
      await done(where, [
        "update-ref",
        "--",
        `refs/remotes/origin/${main}`,
        head,
      ]);
      return { kind: "landed", branch: main, commit };
    });

  const holdsRepository = async (
    folder: string,
    signal: AbortSignal | null,
  ): Promise<boolean> => {
    const left = [folder];
    for (let at = left.pop(); at !== undefined; at = left.pop()) {
      signal?.throwIfAborted();
      for (const path of await files.list(at)) {
        if (path.endsWith("/.git")) return true;
        if ((await files.kind(path)).kind === "folder") left.push(path);
      }
    }
    return false;
  };

  const ignored = async (
    at: string,
    named: (path: string) => boolean,
    signal: AbortSignal | null,
  ): Promise<
    | {
        readonly kind: "ignored";
        readonly folders: readonly string[];
        readonly aside: string;
      }
    | RepoFault
  > => {
    signal?.throwIfAborted();
    const found = await find(at, "local");
    if ("kind" in found) return found;
    if (!(await present(found.kept))) return { kind: "missing", path: at };
    const where: Where = {
      kind: "worktree",
      clone: found.clone,
      kept: found.kept,
    };
    const aside = `${found.kept.gitdir}/tend-aside`;
    const ran = await git(
      where,
      [
        "ls-files",
        "-z",
        "--others",
        "--ignored",
        "--exclude-standard",
        "--directory",
      ],
      signal,
      [],
      NOTHING,
    );
    if (!ran.ok) return refusedBy(ran.stderr);
    const listed = ran.stdout.split("\0").filter((path) => path !== "");
    if (listed.length === 0) return { kind: "ignored", folders: [], aside };
    const checked = await git(
      where,
      ["check-ignore", "-z", "--stdin"],
      signal,
      [],
      encoder.encode(listed.join("\0")),
    );
    if (!checked.ok && checked.code !== 1) return refusedBy(checked.stderr);
    const folders: string[] = [];
    for (const path of checked.stdout.split("\0")) {
      const folder = path.endsWith("/") ? path.slice(0, -1) : path;
      const full = `${at}/${folder}`;
      if (
        folder !== "" &&
        named(folder) &&
        (await files.kind(full)).kind === "folder" &&
        !(await holdsRepository(full, signal))
      )
        folders.push(folder);
    }
    return { kind: "ignored", folders, aside };
  };

  return {
    ensure,
    holdsCopy,
    fetchHeld,
    clones,
    addWorktree,
    worktrees,
    attached: async (at) => {
      const found = await find(at, "local");
      if ("kind" in found) return found;
      if (!(await present(found.kept))) return { kind: "missing", path: at };
      const on = await attachment(found.clone, found.kept);
      if ("kind" in on) return on;
      return attachmentOf(
        found.kept.branch,
        on.ref === "HEAD" ? null : on.ref.slice("refs/heads/".length),
      );
    },
    checkout,
    removeWorktree,
    clearGoing,
    keepCommit,
    dropCommit,
    layBackCommits,
    layBack,
    repositoriesIn,
    saved,
    dropChanges,
    unpushed,
    remoteTip,
    push,
    landHead,
    squash,
    rebase,
    move,
    read,
    readings,
    readsNothing,
    unread,
    ignored,
    olderGit: (signal) =>
      new Promise((resolve) => {
        if (signal.aborted) resolve(null);
        signal.addEventListener("abort", () => resolve(null), { once: true });
        void older.promise.then(resolve);
      }),
  };
};
