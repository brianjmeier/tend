import {
  branchRef,
  commitsRead,
  elsewhereWords,
  standsAt,
  type Branch,
  type CommitId,
  type Files,
  type Push,
  type ReadingAt,
  type RefName,
} from "../../world/src/index";
import {
  absentWords,
  commitsApartWords,
  commitsGoneWords,
  defaultWords,
  attachmentOf,
  detachedWords,
  keptNowhereWords,
  movedOnWords,
  keptBy,
  nextSave,
  noDefaultWords,
  unwantedWords,
  savedElsewhereWords,
  strandedOntoWords,
  strandedWords,
  switchedWords,
  unheldWords,
  unlandedWords,
  underwayWords,
  type Ensured,
  type Nested,
  type Remote,
  type Repo,
  type RepoDir,
  type RepoFault,
  type Underway,
} from "./index";

export type FakeRepo = Repo & {
  serve(remote: Remote): CommitId;
  touch(
    at: string,
  ): { readonly kind: "touched"; readonly file: string } | RepoFault;
  create(
    at: string,
  ): { readonly kind: "created"; readonly file: string } | RepoFault;
  ignore(
    at: string,
    path: string,
    holds: Ignored,
  ): { readonly kind: "ignoring" } | RepoFault;
  ignoreNew(
    at: string,
  ): { readonly kind: "ignored"; readonly file: string } | RepoFault;
  large(
    at: string,
    bytes: number,
  ): { readonly kind: "created"; readonly file: string } | RepoFault;
  write(
    at: string,
    file: string,
  ): { readonly kind: "written"; readonly file: string } | RepoFault;
  nest(
    at: string,
    path: string,
    place: Nested["place"],
  ): { readonly kind: "put"; readonly path: string } | RepoFault;
  grow(
    at: string,
    file: string,
    bytes: number,
  ): { readonly kind: "grown" } | RepoFault;
  kept(dir: RepoDir, changes: RefName): readonly string[] | null;
  commit(
    at: string,
  ): { readonly kind: "committed"; readonly commit: CommitId } | RepoFault;
  advance(
    remote: Remote,
    branch: Branch,
  ): { readonly kind: "advanced"; readonly commit: CommitId } | RepoFault;
  offer(
    remote: Remote,
    to: RefName,
    on: Branch,
  ): { readonly kind: "offered"; readonly commit: CommitId } | RepoFault;
  tip(remote: Remote, to: RefName): CommitId | null;
  unref(remote: Remote, to: RefName): void;
  commitsKept(dir: RepoDir): readonly RefName[];
  cut(remote: Remote): void;
  mend(remote: Remote): void;
  stall(remote: Remote): void;
  release(remote: Remote): void;
  reading(
    at: string,
  ): { readonly commit: CommitId; readonly changed: boolean } | null;
  byHand(at: string, on: Branch): { readonly kind: "switched" } | RepoFault;
  detach(at: string): { readonly kind: "detached" } | RepoFault;
  vanish(at: string): { readonly kind: "vanished" } | RepoFault;
  begin(at: string, underway: Underway): { readonly kind: "begun" } | RepoFault;
  land(remote: Remote, branch: Branch): { readonly kind: "landed" } | RepoFault;
};

export type Ignored = "folder" | "file" | "link" | "tracked" | "repository";

type Upstream = { readonly refs: Map<RefName, CommitId>; reachable: boolean };
type Changes = {
  readonly on: CommitId;
  readonly commit: CommitId;
  readonly files: readonly string[];
  readonly bytes: number;
};
type Local = {
  readonly remote: Remote;
  readonly branches: Map<Branch, CommitId>;
  fetched: Map<RefName, CommitId>;
  readonly pinned: Map<RefName, CommitId>;
  readonly kept: Map<RefName, Changes>;
  readonly used: Map<RefName, number>;
  readonly commits: Map<RefName, CommitId>;
};
type Tree = {
  readonly dir: string;
  branch: Branch;
  on: Branch;
  changes: readonly string[];
  untracked: ReadonlyMap<string, number>;
  nested: readonly Nested[];
  seen: ReadonlySet<string>;
  detached: CommitId | null;
  underway: Underway | null;
  readonly ignored: Map<string, Ignored>;
};
type Reading = { readonly dir: string; readonly tip: CommitId; dirty: boolean };
type Head = {
  readonly dir: string;
  readonly local: Local;
  readonly branch: Branch;
  readonly tip: CommitId;
};

const MAIN = "main" as Branch;
const DEFAULT = branchRef(MAIN);

export const foldered = <Kept extends Repo>(
  repo: Kept,
  files: Files,
): Kept => ({
  ...repo,
  addWorktree: async (dir, branch, at, from) => {
    const added = await repo.addWorktree(dir, branch, at, from);
    if (added.kind === "added") await files.createDirAll(at);
    return added;
  },
  removeWorktree: async (at, changes, limits, holding, signal, wanted) => {
    const removed = await repo.removeWorktree(
      at,
      changes,
      limits,
      holding,
      signal,
      wanted,
    );
    if (removed.kind === "removed") await files.remove(at);
    return removed;
  },
  read: async (dir, at, pin, signal) => {
    const read = await repo.read(dir, at, pin, signal);
    if (read.kind === "placed") await files.createDirAll(at);
    return read;
  },
  unread: async (at, signal) => {
    const unread = await repo.unread(at, signal);
    if (unread.kind === "unread") await files.remove(at);
    return unread;
  },
});

export const fakeRepo = (): FakeRepo => {
  const parents = new Map<CommitId, CommitId | null>();
  const remotes = new Map<Remote, Upstream>();
  const stalled = new Map<
    Remote,
    { readonly until: Promise<void>; readonly free: () => void }
  >();
  const clones = new Map<string, Local>();
  const trees = new Map<string, Tree>();
  const readings = new Map<string, Reading>();
  let minted = 0;
  let created = 0;

  const release = (remote: Remote): void => {
    stalled.get(remote)?.free();
    stalled.delete(remote);
  };

  const mint = (parent: CommitId | null): CommitId => {
    minted += 1;
    const id = minted.toString(16).padStart(40, "0") as CommitId;
    parents.set(id, parent);
    return id;
  };

  const line = (tip: CommitId): CommitId[] => {
    const commits: CommitId[] = [];
    let at: CommitId | null = tip;
    while (at !== null) {
      commits.push(at);
      at = parents.get(at) ?? null;
    }
    return commits;
  };

  const newer = (tip: CommitId, held: readonly CommitId[]): CommitId[] => {
    const known = new Set(held.flatMap(line));
    const commits = line(tip);
    const first = commits.findIndex((commit) => known.has(commit));
    return first < 0 ? commits : commits.slice(0, first);
  };

  const dirtied = <K extends string>(
    at: string,
    kind: K,
    file: string,
  ): { readonly kind: K; readonly file: string } | RepoFault => {
    const tree = trees.get(at);
    const reading = readings.get(at);
    if (tree !== undefined) {
      tree.changes = [...new Set([...tree.changes, file])];
      tree.seen = new Set([...tree.seen, file]);
    } else if (reading !== undefined) reading.dirty = true;
    else return { kind: "missing", path: at };
    return { kind, file };
  };

  const unreachable = (remote: Remote): RepoFault => ({
    kind: "unreachable",
    why: `${remote} cannot be reached`,
  });

  const upstream = (remote: Remote): Upstream | null => {
    const found = remotes.get(remote);
    if (found === undefined || !found.reachable) return null;
    return found;
  };

  const heldIn = (
    tree: Tree,
    entries: number,
  ): { readonly nested: readonly Nested[]; readonly whole: boolean } => ({
    nested: [...tree.nested].sort(
      (one, other) =>
        one.path.localeCompare(other.path) ||
        one.place.localeCompare(other.place),
    ),
    whole: tree.seen.size + 1 <= entries,
  });

  const holder = (dir: string, branch: Branch, at: string) =>
    [...trees.entries()].find(
      ([other, tree]) =>
        other !== at &&
        tree.dir === dir &&
        ((tree.on === branch && !tree.detached) ||
          (tree.underway !== null && tree.branch === branch)),
    );

  const head = (
    at: string,
    use: "observe" | "write" | "land" | "inspect" | "remove",
  ): Head | RepoFault => {
    const tree = trees.get(at);
    const local = tree === undefined ? undefined : clones.get(tree.dir);
    const tip =
      tree === undefined ? undefined : local?.branches.get(tree.branch);
    if (tree === undefined || local === undefined || tip === undefined)
      return { kind: "missing", path: at };
    const stopped = (why: string): RepoFault => ({
      kind: "refused",
      why: use === "land" ? unlandedWords(why) : why,
    });
    if (use !== "observe" && tree.underway !== null)
      return stopped(underwayWords(tree.underway, tree.branch));
    if (use === "inspect" || use === "remove") {
      const actual = tree.detached ?? local.branches.get(tree.on);
      if (!actual) return { kind: "missing", path: at };
      if (
        use === "inspect" ||
        newer(actual, [...local.fetched.values()]).length === 0
      )
        return { dir: tree.dir, local, branch: tree.on, tip: actual };
    }
    if (tree.detached) return stopped(detachedWords(tree.branch));
    if (use !== "observe" && tree.on !== tree.branch)
      return { kind: "refused", why: switchedWords(tree.branch, tree.on) };
    return { dir: tree.dir, local, branch: tree.branch, tip };
  };

  const ensure = (remote: Remote): Ensured | RepoFault => {
    const reached = upstream(remote);
    if (reached === null) return unreachable(remote);
    const found = [...clones.entries()].find(
      ([, local]) => local.remote === remote,
    );
    const dir = found === undefined ? `/repos/${clones.size + 1}` : found[0];
    const local =
      found === undefined
        ? {
            remote,
            branches: new Map(),
            fetched: new Map(),
            pinned: new Map(),
            kept: new Map(),
            used: new Map(),
            commits: new Map(),
          }
        : found[1];
    local.fetched = new Map(reached.refs);
    clones.set(dir, local);
    return { kind: "ensured", dir: { path: dir }, fetched: true };
  };

  const holds = (local: Local, commits: readonly CommitId[]): boolean => {
    const lines = [
      ...local.fetched.values(),
      ...local.pinned.values(),
      ...local.branches.values(),
    ].map(line);
    return commits.every((commit) => lines.some((one) => one.includes(commit)));
  };

  const placed = (local: Local, pin: ReadingAt): CommitId | RepoFault => {
    if (pin.kind === "tip")
      return (
        local.fetched.get(DEFAULT) ?? {
          kind: "refused",
          why: `${local.remote} has no default branch`,
        }
      );
    const commits = commitsRead(pin);
    if (holds(local, commits)) return pin.commit;
    if (pin.from.kind === "remote") {
      const reached = upstream(local.remote);
      if (reached === null) return unreachable(local.remote);
      for (const ref of pin.from.refs) {
        const tip = reached.refs.get(ref);
        if (tip !== undefined) local.pinned.set(ref, tip);
      }
    }
    const lacking = commits.find((commit) => !holds(local, [commit]));
    return lacking === undefined
      ? pin.commit
      : {
          kind: "refused",
          why: unheldWords(lacking, local.remote, pin.from),
        };
  };

  return {
    serve: (remote) => {
      const first = mint(null);
      remotes.set(remote, {
        refs: new Map([[DEFAULT, first]]),
        reachable: true,
      });
      return first;
    },
    touch: (at) => dirtied(at, "touched", "README"),
    create: (at) => {
      created += 1;
      return dirtied(at, "created", `new-${created}`);
    },
    ignore: (at, path, holds) => {
      const tree = trees.get(at);
      if (tree === undefined) return { kind: "missing", path: at };
      tree.ignored.set(path, holds);
      return { kind: "ignoring" };
    },
    write: (at, file) => dirtied(at, "written", file),
    large: (at, bytes) => {
      created += 1;
      const file = `large-${created}`;
      const tree = trees.get(at);
      if (tree !== undefined)
        tree.untracked = new Map([...tree.untracked, [file, bytes]]);
      return dirtied(at, "created", file);
    },
    nest: (at, path, place) => {
      const tree = trees.get(at);
      if (tree === undefined) return { kind: "missing", path: at };
      tree.nested = [...tree.nested, { path, place }];
      return { kind: "put", path };
    },
    grow: (at, file, bytes) => {
      const tree = trees.get(at);
      if (tree === undefined || !tree.untracked.has(file))
        return { kind: "missing", path: `${at}/${file}` };
      tree.untracked = new Map([...tree.untracked, [file, bytes]]);
      return { kind: "grown" };
    },
    ignoreNew: (at) =>
      trees.has(at)
        ? { kind: "ignored", file: "kept.ignored" }
        : { kind: "missing", path: at },
    unref: (remote, to) => {
      remotes.get(remote)?.refs.delete(to);
    },
    commitsKept: (dir) => [...(clones.get(dir.path)?.commits.keys() ?? [])],
    kept: (dir, changes) => {
      const found = clones.get(dir.path)?.kept.get(changes);
      return found === undefined ? null : [...found.files].sort();
    },
    commit: (at) => {
      const tree = trees.get(at);
      const local = tree === undefined ? undefined : clones.get(tree.dir);
      const tip =
        tree === undefined
          ? undefined
          : (tree.detached ?? local?.branches.get(tree.on));
      if (tree === undefined || local === undefined || tip === undefined)
        return { kind: "missing", path: at };
      const commit = mint(tip);
      if (tree.detached === null) local.branches.set(tree.on, commit);
      else tree.detached = commit;
      tree.changes = [];
      tree.untracked = new Map();
      return { kind: "committed", commit };
    },
    byHand: (at, on) => {
      const tree = trees.get(at);
      const local = tree === undefined ? undefined : clones.get(tree.dir);
      if (tree === undefined || local === undefined)
        return { kind: "missing", path: at };
      const start =
        local.branches.get(on) ??
        local.fetched.get(branchRef(on)) ??
        local.branches.get(tree.on);
      if (start === undefined)
        return { kind: "refused", why: `${local.remote} has no branch ${on}` };
      local.branches.set(on, start);
      tree.on = on;
      tree.detached = null;
      return { kind: "switched" };
    },
    detach: (at) => {
      const tree = trees.get(at);
      if (tree === undefined) return { kind: "missing", path: at };
      tree.detached ??= clones.get(tree.dir)?.branches.get(tree.on) ?? null;
      return { kind: "detached" };
    },
    vanish: (at) =>
      trees.delete(at) ? { kind: "vanished" } : { kind: "missing", path: at },
    begin: (at, underway) => {
      const tree = trees.get(at);
      if (tree === undefined) return { kind: "missing", path: at };
      tree.underway = underway;
      return { kind: "begun" };
    },
    land: (remote, branch) => {
      const served = remotes.get(remote);
      const main = served?.refs.get(DEFAULT);
      if (served === undefined || main === undefined)
        return { kind: "unreachable", why: `${remote} is not served` };
      served.refs.set(DEFAULT, mint(main));
      served.refs.delete(branchRef(branch));
      return { kind: "landed" };
    },
    advance: (remote, branch) => {
      const served = remotes.get(remote);
      if (served === undefined)
        return { kind: "unreachable", why: `${remote} is not served` };
      const commit = mint(
        served.refs.get(branchRef(branch)) ?? served.refs.get(DEFAULT) ?? null,
      );
      served.refs.set(branchRef(branch), commit);
      return { kind: "advanced", commit };
    },
    offer: (remote, to, on) => {
      const served = remotes.get(remote);
      const parent = served?.refs.get(branchRef(on));
      if (served === undefined || parent === undefined)
        return { kind: "unreachable", why: `${remote} has no branch ${on}` };
      const commit = mint(parent);
      served.refs.set(to, commit);
      return { kind: "offered", commit };
    },
    tip: (remote, to) => remotes.get(remote)?.refs.get(to) ?? null,
    cut: (remote) => {
      const served = remotes.get(remote);
      if (served !== undefined) served.reachable = false;
    },
    mend: (remote) => {
      const served = remotes.get(remote);
      if (served !== undefined) served.reachable = true;
      release(remote);
    },
    release,
    stall: (remote) => {
      const freed = Promise.withResolvers<void>();
      stalled.set(remote, {
        until: freed.promise,
        free: () => freed.resolve(),
      });
    },
    reading: (at) => {
      const found = readings.get(at);
      return found === undefined
        ? null
        : { commit: found.tip, changed: found.dirty };
    },

    holdsCopy: async (remote) =>
      [...clones.values()].some((local) => local.remote === remote),
    fetchHeld: async (remote, signal, started) => {
      await stalled.get(remote)?.until;
      signal.throwIfAborted();
      started();
      const found = [...clones.values()].find(
        (local) => local.remote === remote,
      );
      if (found === undefined) return { kind: "uncloned" };
      const reached = upstream(remote);
      if (reached === null) return unreachable(remote);
      found.fetched = new Map(reached.refs);
      return { kind: "fetched" };
    },
    ensure: async (remote, need, signal) => {
      if (need !== "latest") {
        signal?.throwIfAborted();
        for (const [path, local] of clones)
          if (local.remote === remote && holds(local, need))
            return { kind: "ensured", dir: { path }, fetched: false };
      }
      const cutOff = Promise.withResolvers<void>();
      signal?.addEventListener("abort", () => cutOff.resolve(), { once: true });
      if (signal?.aborted) cutOff.resolve();
      await Promise.race([stalled.get(remote)?.until, cutOff.promise]);
      signal?.throwIfAborted();
      return ensure(remote);
    },
    clones: async () => ({
      kind: "clones",
      clones: [...clones.entries()].map(([path, local]) => ({
        remote: local.remote,
        dir: { path },
      })),
    }),
    addWorktree: async (dir, branch, at, from) => {
      const local = clones.get(dir.path);
      if (local === undefined) return { kind: "missing", path: dir.path };
      const same = trees.get(at);
      const again =
        same !== undefined && same.dir === dir.path && same.branch === branch;
      if ((trees.has(at) && !again) || readings.has(at) || clones.has(at))
        return { kind: "refused", why: `${at} is already in use` };
      const held = holder(dir.path, branch, at);
      if (held !== undefined) return { kind: "taken", branch, at: held[0] };
      if (!local.branches.has(branch) && from === "kept")
        return { kind: "no-branch", branch };
      if (!local.branches.has(branch)) {
        const start =
          local.fetched.get(branchRef(branch)) ?? local.fetched.get(DEFAULT);
        if (start === undefined)
          return {
            kind: "refused",
            why: `${local.remote} has no branch ${branch} and no default branch`,
          };
        local.branches.set(branch, start);
      }
      trees.set(at, {
        dir: dir.path,
        branch,
        on: branch,
        changes: [],
        untracked: new Map(),
        nested: [],
        seen: new Set(),
        detached: null,
        underway: null,
        ignored: new Map(),
      });
      return { kind: "added" };
    },
    worktrees: async (dir) => {
      if (!clones.has(dir.path)) return { kind: "missing", path: dir.path };
      const listed = [...trees.entries()].filter(
        ([, tree]) => tree.dir === dir.path,
      );
      return {
        kind: "worktrees",
        worktrees: listed.map(([at, tree]) => ({ at, branch: tree.branch })),
      };
    },
    attached: async (at) => {
      const tree = trees.get(at);
      return tree
        ? attachmentOf(tree.branch, tree.detached ? null : tree.on)
        : { kind: "missing", path: at };
    },
    checkout: async (at) => {
      const found = head(at, "observe");
      if ("kind" in found) return found;
      const fetched = [...found.local.fetched.values()];
      const main = found.local.fetched.get(DEFAULT);
      return {
        kind: "checkout",
        checkout: {
          remote: found.local.remote,
          branch: found.branch,
          changed: (trees.get(at)?.changes.length ?? 0) > 0,
          unpushed: newer(found.tip, fetched).length,
          ahead: newer(found.tip, main === undefined ? [] : [main]).length,
        },
      };
    },
    repositoriesIn: async (at, entries, signal) => {
      signal?.throwIfAborted();
      const tree = trees.get(at);
      return tree === undefined
        ? { kind: "missing", path: at }
        : { kind: "repositories", ...heldIn(tree, entries) };
    },
    removeWorktree: async (at, changes, limits, holding, signal, wanted) => {
      signal?.throwIfAborted();
      const most = limits.bytes;
      const tree = trees.get(at);
      if (tree === undefined) return { kind: "missing", path: at };
      const checked = head(at, "remove");
      if ("kind" in checked) return checked;
      const held = heldIn(tree, limits.entries);
      if (keptBy(holding, held)) return { kind: "nested", ...held };
      const over = [...tree.untracked]
        .filter(([, bytes]) => bytes > most)
        .map(([file, bytes]) => ({ file, bytes, stamp: `${bytes}` }))
        .sort((one, other) => one.file.localeCompare(other.file));
      if (over.length > 0) return { kind: "oversized", files: over, most };
      const dirty = tree.changes.length > 0;
      const number = nextSave(
        changes,
        [...checked.local.kept.keys()],
        checked.local.used.get(changes) ?? 0,
      );
      const saved = `${changes}/${number}` as RefName;
      if (!(await wanted(dirty ? saved : null)))
        return { kind: "refused", why: unwantedWords };
      if (dirty) checked.local.used.set(changes, number);
      if (dirty)
        checked.local.kept.set(saved, {
          on: checked.tip,
          commit: mint(checked.tip),
          files: tree.changes,
          bytes: tree.changes.reduce(
            (sum, file) => sum + (tree.untracked.get(file) ?? 1),
            0,
          ),
        });
      trees.delete(at);
      return { kind: "removed", changes: dirty ? saved : null };
    },
    clearGoing: async () => ({ kind: "cleared", stuck: [] }),
    saved: async (dir) => {
      const local = clones.get(dir.path);
      if (local === undefined) return { kind: "missing", path: dir.path };
      return {
        kind: "saved",
        saved: [...local.kept].map(([ref, kept]) => ({
          ref,
          commit: kept.commit,
          files: kept.files.length,
          bytes: kept.bytes,
          when: 0,
        })),
      };
    },
    dropChanges: async (dir, changes, commit) => {
      const local = clones.get(dir.path);
      if (local === undefined) return { kind: "missing", path: dir.path };
      const kept = local.kept.get(changes);
      if (kept === undefined) return { kind: "missing", path: changes };
      if (kept.commit !== commit)
        return { kind: "refused", why: savedElsewhereWords(changes) };
      local.kept.delete(changes);
      return { kind: "dropped" };
    },
    layBack: async (at, changes) => {
      const tree = trees.get(at);
      if (tree === undefined) return { kind: "missing", path: at };
      const found = head(at, "write");
      if ("kind" in found) return found;
      const kept = found.local.kept.get(changes);
      if (kept === undefined)
        return { kind: "refused", why: keptNowhereWords(changes) };
      if (tree.changes.length > 0) return { kind: "dirty", path: at };
      if (kept.on !== found.tip)
        return { kind: "refused", why: movedOnWords(found.branch, changes) };
      tree.changes = kept.files;
      found.local.kept.delete(changes);
      return { kind: "laid-back" };
    },
    keepCommit: async (at, to, commit) => {
      const tree = trees.get(at);
      const local = tree === undefined ? undefined : clones.get(tree.dir);
      if (local === undefined) return { kind: "missing", path: at };
      local.commits.set(to, commit);
      return { kind: "kept" };
    },
    dropCommit: async (at, from, commit) => {
      const tree = trees.get(at);
      const local = tree === undefined ? undefined : clones.get(tree.dir);
      if (local === undefined) return { kind: "missing", path: at };
      if (local.commits.get(from) === commit) local.commits.delete(from);
      return { kind: "dropped" };
    },
    layBackCommits: async (at, commits) => {
      const found = head(at, "write");
      if ("kind" in found) return found;
      const { local, branch, tip } = found;
      const kept = local.commits.get(commits) ?? local.fetched.get(commits);
      if (kept === undefined)
        return { kind: "refused", why: commitsGoneWords(branch, commits) };
      if (!line(tip).includes(kept)) {
        if ((trees.get(at)?.changes.length ?? 0) > 0)
          return { kind: "dirty", path: at };
        if (newer(tip, [kept, ...local.fetched.values()]).length > 0)
          return { kind: "refused", why: commitsApartWords(branch, commits) };
        local.branches.set(branch, kept);
      }
      local.commits.delete(commits);
      return { kind: "laid-back" };
    },
    unpushed: async (at, signal) => {
      signal?.throwIfAborted();
      const found = head(at, "inspect");
      if ("kind" in found) return found;
      const fetched = ensure(found.local.remote);
      if (fetched.kind !== "ensured") return fetched;
      return {
        kind: "unpushed",
        commits: newer(found.tip, [...found.local.fetched.values()]),
      };
    },
    remoteTip: async (at, ref, signal) => {
      signal?.throwIfAborted();
      const found = head(at, "observe");
      if ("kind" in found) return found;
      const reached = upstream(found.local.remote);
      if (reached === null) return unreachable(found.local.remote);
      return { kind: "tip", commit: reached.refs.get(ref) ?? null };
    },
    push: async (at, push: Push, signal) => {
      signal?.throwIfAborted();
      const found = head(at, "write");
      if ("kind" in found) return found;
      const reached = upstream(found.local.remote);
      if (reached === null) return unreachable(found.local.remote);
      if (
        "standing" in push &&
        !standsAt(found.branch, found.tip, push.standing)
      )
        return {
          kind: "refused",
          why: elsewhereWords(found.branch, found.tip, push.standing),
        };
      const current = reached.refs.get(push.to) ?? null;
      const landed = current === found.tip;
      const offLease =
        push.lease !== null &&
        current !== (push.lease === "absent" ? null : push.lease);
      const behind =
        push.lease === null &&
        current !== null &&
        !line(found.tip).includes(current);
      if (!landed && offLease)
        return {
          kind: "rejected",
          to: push.to,
          why: "the ref has moved off the lease",
        };
      if (!landed && behind)
        return { kind: "rejected", to: push.to, why: "not a fast-forward" };
      reached.refs.set(push.to, found.tip);
      found.local.fetched.set(push.to, found.tip);
      return { kind: "pushed" };
    },
    landHead: async (at, signal) => {
      signal?.throwIfAborted();
      const found = head(at, "land");
      if ("kind" in found) return found;
      const reached = upstream(found.local.remote);
      if (reached === null) return unreachable(found.local.remote);
      const main = reached.refs.get(DEFAULT);
      if (main === undefined)
        return {
          kind: "refused",
          why: noDefaultWords(found.local.remote, "so nothing lands"),
        };
      found.local.fetched = new Map(reached.refs);
      if (line(main).includes(found.tip))
        return { kind: "already", branch: MAIN, commit: found.tip };
      if (!line(found.tip).includes(main))
        return { kind: "moved", branch: MAIN };
      reached.refs.set(DEFAULT, found.tip);
      found.local.fetched.set(DEFAULT, found.tip);
      return { kind: "landed", branch: MAIN, commit: found.tip };
    },
    squash: async (at, base, _message, asked) => {
      const found = head(at, "write");
      if ("kind" in found) return found;
      if (!standsAt(found.branch, found.tip, asked))
        return {
          kind: "refused",
          why: elsewhereWords(found.branch, found.tip, asked),
        };
      const theirs = found.local.fetched.get(branchRef(base));
      if (theirs === undefined)
        return {
          kind: "refused",
          why: `${found.local.remote} has no branch ${base}`,
        };
      const left = new Set(line(theirs));
      const fork = line(found.tip).find((commit) => left.has(commit));
      if (fork === undefined)
        return {
          kind: "refused",
          why: `${found.branch} shares no commit with ${base}`,
        };
      if (fork === found.tip)
        return {
          kind: "refused",
          why: `${found.branch} has no commits since it left ${base}`,
        };
      const squashed = mint(fork);
      found.local.branches.set(found.branch, squashed);
      return { kind: "squashed", commit: squashed };
    },
    rebase: async (at, base, asked, signal) => {
      signal?.throwIfAborted();
      const found = head(at, "write");
      if ("kind" in found) return found;
      if (!standsAt(found.branch, found.tip, asked))
        return {
          kind: "refused",
          why: elsewhereWords(found.branch, found.tip, asked),
        };
      if ((trees.get(at)?.changes.length ?? 0) > 0)
        return { kind: "dirty", path: at };
      const reached = upstream(found.local.remote);
      if (reached === null) return unreachable(found.local.remote);
      found.local.fetched = new Map(reached.refs);
      const theirs = found.local.fetched.get(branchRef(base));
      if (theirs === undefined)
        return {
          kind: "refused",
          why: absentWords(base, found.local.remote),
        };
      const rebased = newer(found.tip, [theirs])
        .reverse()
        .reduce<CommitId>((parent) => mint(parent), theirs);
      found.local.branches.set(found.branch, rebased);
      return { kind: "rebased", commit: rebased };
    },
    move: async (at, to, absent, leaving, signal) => {
      signal?.throwIfAborted();
      const tree = trees.get(at);
      const local = tree === undefined ? undefined : clones.get(tree.dir);
      if (tree === undefined || local === undefined)
        return { kind: "missing", path: at };
      if (tree.underway !== null)
        return {
          kind: "refused",
          why: underwayWords(tree.underway, tree.branch),
        };
      if (tree.detached)
        return { kind: "refused", why: detachedWords(tree.branch) };
      if (tree.changes.length > 0) return { kind: "dirty", path: at };
      const fetched = ensure(local.remote);
      if (fetched.kind !== "ensured") return fetched;
      const from = tree.branch;
      if (from === to && tree.on === to) return { kind: "moved", from };
      if (branchRef(to) === DEFAULT)
        return { kind: "refused", why: defaultWords(to, local.remote) };
      const held = holder(tree.dir, to, at);
      if (held !== undefined) return { kind: "taken", branch: to, at: held[0] };
      const remoteTips = [...local.fetched.values()];
      const along = tree.on === to ? local.branches.get(to) : undefined;
      const stranded = (
        branch: Branch,
        beside: readonly CommitId[],
      ): number => {
        const tip = local.branches.get(branch);
        return tip === undefined
          ? 0
          : newer(tip, [...remoteTips, ...beside]).length;
      };
      const theirs = local.fetched.get(branchRef(to));
      const nobody =
        local.branches.get(to) === undefined && theirs === undefined;
      const left =
        from === to || leaving === "landed" || (nobody && absent === "make")
          ? 0
          : stranded(from, along === undefined ? [] : [along]);
      if (left > 0)
        return {
          kind: "refused",
          why:
            absent === "make"
              ? strandedOntoWords(from, to, left)
              : strandedWords(from, left),
        };
      if (nobody && absent === "refuse")
        return { kind: "refused", why: absentWords(to, local.remote) };
      const here = local.branches.get(tree.on);
      if (nobody && here !== undefined) local.branches.set(to, here);
      if (tree.on !== to && theirs !== undefined && stranded(to, []) === 0)
        local.branches.set(to, theirs);
      tree.branch = to;
      tree.on = to;
      return { kind: "moved", from };
    },
    read: async (dir, at, pin, signal) => {
      signal?.throwIfAborted();
      const local = clones.get(dir.path);
      if (local === undefined) return { kind: "missing", path: dir.path };
      if (trees.has(at) || clones.has(at))
        return { kind: "refused", why: `${at} is already in use` };
      const tip = placed(local, pin);
      if (typeof tip !== "string") return tip;
      const was = readings.get(at);
      readings.set(at, { dir: dir.path, tip, dirty: false });
      return was?.dir === dir.path
        ? { kind: "refreshed", commit: tip }
        : { kind: "placed", commit: tip };
    },
    readings: async (dir) => {
      if (!clones.has(dir.path)) return { kind: "missing", path: dir.path };
      return {
        kind: "readings",
        readings: [...readings.entries()]
          .filter(([, reading]) => reading.dir === dir.path)
          .map(([at]) => at),
      };
    },
    readsNothing: async (at) => !readings.has(at),
    unread: async (at, signal) => {
      signal?.throwIfAborted();
      return readings.delete(at)
        ? { kind: "unread" }
        : { kind: "missing", path: at };
    },
    ignored: async (at, named, signal) => {
      signal?.throwIfAborted();
      const tree = trees.get(at);
      return tree === undefined
        ? { kind: "missing", path: at }
        : {
            kind: "ignored",
            folders: [...tree.ignored]
              .filter(([path, holds]) => holds === "folder" && named(path))
              .map(([path]) => path)
              .sort(),
            aside: `${at}/.git/tend-aside`,
          };
    },
    olderGit: (signal) =>
      new Promise((resolve) => {
        if (signal.aborted) resolve(null);
        signal.addEventListener("abort", () => resolve(null), { once: true });
      }),
  };
};
