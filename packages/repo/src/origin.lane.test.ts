import { afterAll, describe, expect, test } from "bun:test";
import {
  appendFile,
  chmod,
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  branchRef,
  parseBranch,
  parseRefName,
  type Branch,
  type Command,
  type Processes,
  type RefName,
} from "../../world/src/index";
import { realWorld } from "../../world/src/real";
import { type Origins } from "../../world/src/github";
import {
  parseRemote,
  signedOutWords,
  type Remote,
  type Repo,
  type RepoDir,
} from "./index";
import { gitRepo } from "./real";

const world = realWorld();
const decoder = new TextDecoder();
const encoder = new TextEncoder();
const ROOT = await realpath(await mkdtemp(join(tmpdir(), "tend-origin-")));
const SERVED = join(ROOT, "served");
const SIGNED = join(ROOT, "signed-bin");
const WRONG = join(ROOT, "wrong-bin");
const OUT = join(ROOT, "out-bin");
const HANG = join(ROOT, "hang-bin");
const WHERE = "Moss's bench";
const SECRET = "bench-secret-only";
const EXEC = await (async (): Promise<string> => {
  const found = await world.processes.run(
    {
      program: "git",
      args: ["--exec-path"],
      cwd: "/",
      env: [
        [
          "PATH",
          process.env.PATH ?? "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin",
        ],
      ],
      stdin: new Uint8Array(),
    },
    null,
  );
  return decoder.decode(found.stdout).trim();
})();
const ON_PATH = `${EXEC}:${process.env.PATH ?? "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin"}`;
let made = 0;

const BENCH_ENV: readonly (readonly [string, string])[] = [
  ["PATH", ON_PATH],
  ["GIT_CONFIG_NOSYSTEM", "1"],
  ["GIT_CONFIG_GLOBAL", "/dev/null"],
  ["GIT_AUTHOR_NAME", "Bench"],
  ["GIT_AUTHOR_EMAIL", "bench@example.invalid"],
  ["GIT_COMMITTER_NAME", "Bench"],
  ["GIT_COMMITTER_EMAIL", "bench@example.invalid"],
];

const sh = async (
  args: readonly string[],
  cwd: string,
  stdin: string,
): Promise<string> => {
  const cmd: Command = {
    program: "git",
    args: ["-c", "core.hooksPath=/dev/null", ...args],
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

const BACKEND = join(EXEC, "git-http-backend");

const authorized = (request: Request): boolean =>
  request.headers.get("authorization") === `Basic ${btoa(`fern:${SECRET}`)}`;

const sent = new Map<string, number>();

const sentFrom = (address: string): number =>
  sent.get(new URL(address).pathname.split("/")[1]!) ?? 0;

const cgi = async (request: Request): Promise<Response> => {
  const url = new URL(request.url);
  const body = new Uint8Array(await request.arrayBuffer());
  const env: Record<string, string> = {
    PATH: ON_PATH,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_PROJECT_ROOT: SERVED,
    GIT_HTTP_EXPORT_ALL: "1",
    PATH_INFO: url.pathname,
    QUERY_STRING: url.search.slice(1),
    REQUEST_METHOD: request.method,
    CONTENT_TYPE: request.headers.get("content-type") ?? "",
    CONTENT_LENGTH: `${body.length}`,
    HTTP_CONTENT_ENCODING: request.headers.get("content-encoding") ?? "",
    GIT_PROTOCOL: request.headers.get("git-protocol") ?? "",
    REMOTE_USER: "fern",
    REMOTE_ADDR: "127.0.0.1",
  };
  const ran = Bun.spawn({
    cmd: [BACKEND],
    env,
    stdin: body,
    stdout: "pipe",
    stderr: "ignore",
  });
  const out = new Uint8Array(await new Response(ran.stdout).arrayBuffer());
  await ran.exited;
  const shelf = url.pathname.split("/")[1]!;
  sent.set(shelf, (sent.get(shelf) ?? 0) + out.length);
  const text = decoder.decode(out);
  const split =
    text.indexOf("\r\n\r\n") >= 0
      ? text.indexOf("\r\n\r\n")
      : text.indexOf("\n\n");
  const gap = text.startsWith("\r\n\r\n", split) ? 4 : 2;
  const headerBytes = encoder.encode(text.slice(0, split)).length;
  const headers = new Headers();
  let status = 200;
  for (const line of text.slice(0, split).split(/\r?\n/)) {
    const at = line.indexOf(":");
    const [name, value] = [line.slice(0, at).trim(), line.slice(at + 1).trim()];
    if (name.toLowerCase() === "status") status = Number(value.split(" ")[0]);
    else headers.set(name, value);
  }
  return new Response(out.slice(headerBytes + gap), { status, headers });
};

const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch: (request) =>
    authorized(request)
      ? cgi(request)
      : new Response("signed in or not at all\n", {
          status: 401,
          headers: { "WWW-Authenticate": 'Basic realm="bench"' },
        }),
});

const WEB = `http://127.0.0.1:${server.port}`;

const ORIGINS: Origins = { web: WEB, ssh: "github.invalid", cli: "gh" };

afterAll(async () => {
  await server.stop(true);
  await rm(ROOT, { recursive: true, force: true });
});

const standIn = async (
  bin: string,
  password: string | null,
  status: string,
): Promise<void> => {
  await mkdir(bin, { recursive: true });
  const answer =
    password === null
      ? ""
      : `[ "$3" = get ] && printf 'username=fern\\npassword=%s\\n' '${password}'\n`;
  await writeFile(
    join(bin, "gh"),
    `#!/bin/sh\nif [ "$1 $2" = "auth status" ]; then ${status}; fi\ncat >/dev/null\n${answer}exit 0\n`,
  );
  await chmod(join(bin, "gh"), 0o755);
};

await standIn(SIGNED, SECRET, "exit 0");
await standIn(WRONG, "not-the-one", "exit 0");
await standIn(OUT, null, "exit 1");
await standIn(HANG, null, "sleep 5; exit 0");

const reachWith = (
  bin: string | null,
): readonly (readonly [string, string])[] => [
  ["PATH", bin === null ? ON_PATH : `${bin}:${ON_PATH}`],
];

const branch = (text: string): Branch => parseBranch(text) as Branch;

type Shed = {
  readonly bare: string;
  readonly address: Remote;
  readonly folder: Remote;
  readonly under: string;
  readonly base: string;
};

const tipOf = (bare: string, on: string): Promise<string> =>
  benchGit(["--git-dir", bare, "rev-parse", `refs/heads/${on}`], "/");

const commitIn = async (at: string, name: string): Promise<string> => {
  await writeFile(join(at, name), `${name}\n`);
  await benchGit(["add", "-A"], at);
  const said = await benchGit(
    ["-c", "core.abbrev=no", "commit", "-m", name],
    at,
  );
  const id = /^\[[^\]]* ([0-9a-f]{40,64})\]/.exec(said)?.[1];
  if (id === undefined) throw new Error(`git commit said no commit: ${said}`);
  return id;
};

const TEMPLATE_BARE = join(ROOT, "template", "shed.git");
const TEMPLATE_WORK = join(ROOT, "template", "work", "shed");
await benchGit(
  ["init", "--quiet", "--bare", "--initial-branch=main", "--", TEMPLATE_BARE],
  "/",
);
await benchGit(
  ["--git-dir", TEMPLATE_BARE, "config", "http.receivepack", "true"],
  "/",
);
const templateSeed = join(ROOT, "template", "seed");
await benchGit(["clone", "--quiet", "--", TEMPLATE_BARE, templateSeed], "/");
await commitIn(templateSeed, "README");
await benchGit(
  ["push", "--quiet", "origin", "HEAD:refs/heads/main"],
  templateSeed,
);
await benchGit(["switch", "--quiet", "-c", "fix-gate"], templateSeed);
await commitIn(templateSeed, "GATE");
await benchGit(["push", "--quiet", "origin", "fix-gate"], templateSeed);
await benchGit(
  ["clone", "--quiet", "--branch", "main", "--", TEMPLATE_BARE, TEMPLATE_WORK],
  "/",
);
await benchGit(["switch", "--quiet", "-c", "moss-wip"], TEMPLATE_WORK);
await commitIn(TEMPLATE_WORK, "WIP");

const shed = async (origin: (address: string) => string): Promise<Shed> => {
  const n = (made += 1);
  const bare = join(SERVED, `o${n}`, "shed.git");
  const folder = join(ROOT, `${n}`, "work", "shed");
  await Promise.all([
    mkdir(join(SERVED, `o${n}`), { recursive: true }).then(() =>
      cp(TEMPLATE_BARE, bare, { recursive: true }),
    ),
    mkdir(join(ROOT, `${n}`, "work"), { recursive: true }).then(() =>
      cp(TEMPLATE_WORK, folder, { recursive: true }),
    ),
  ]);
  const address = `${WEB}/o${n}/shed.git`;
  await benchGit(["remote", "set-url", "origin", origin(address)], folder);
  return {
    bare,
    address: parseRemote(address) as Remote,
    folder: parseRemote(folder) as Remote,
    under: join(ROOT, `${n}`, "tend"),
    base: join(ROOT, `${n}`, "trees"),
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

const ensured = async (repo: Repo, remote: Remote): Promise<RepoDir> =>
  answered(await repo.ensure(remote, "latest", null), "ensured").dir;

const remotesOf = async (repo: Repo): Promise<readonly string[]> =>
  answered(await repo.clones(), "clones").clones.map((one) => one.remote);

const oldLedger = async (dir: RepoDir): Promise<void> => {
  const file = dir.path.replace(/\.git$/, ".json");
  const { origin: _dropped, ...old } = JSON.parse(
    await readFile(file, "utf8"),
  ) as { readonly origin: unknown };
  await writeFile(file, JSON.stringify(old));
};

const ledgerOf = async (
  dir: RepoDir,
): Promise<{ readonly remote: string; readonly origin?: string | null }> =>
  JSON.parse(await readFile(dir.path.replace(/\.git$/, ".json"), "utf8"));

const watched = (commands: Command[]): Processes => ({
  ...world.processes,
  run: (cmd, signal) => {
    commands.push(cmd);
    return world.processes.run(cmd, signal);
  },
});

describe("a folder that is a checkout of a GitHub repository", () => {
  test("is worked against that repository: the worktree starts from its default branch, moves onto its branches and pushes to it", async () => {
    const made = await shed((address) => address);
    const repo = gitRepo(
      world,
      made.under,
      () => reachWith(SIGNED),
      ORIGINS,
      WHERE,
    );
    const dir = await ensured(repo, made.folder);
    const at = join(made.base, "fern");
    answered(
      await repo.addWorktree(dir, branch("fern"), at, "kept-or-default"),
      "added",
    );
    const started = await benchGit(["rev-parse", "HEAD"], at);
    answered(
      await repo.move(at, branch("fix-gate"), "refuse", "open", null),
      "moved",
    );
    const mine = await commitIn(at, "FIXED");
    answered(
      await repo.push(
        at,
        { to: branchRef(branch("fix-gate")), lease: null },
        null,
      ),
      "pushed",
    );

    expect(await remotesOf(repo)).toEqual([made.address]);
    expect(answered(await repo.checkout(at), "checkout").checkout.remote).toBe(
      made.address,
    );
    expect(started).toBe(await tipOf(made.bare, "main"));
    expect(await tipOf(made.bare, "fix-gate")).toBe(mine);
    expect(
      await benchGit(["branch", "--list", "fix-gate", "fern"], made.folder),
    ).toBe("");
  });

  test("a folder with no origin, a bare repository, and an origin that is not GitHub each stay as asked", async () => {
    const none = await shed((address) => address);
    await benchGit(["remote", "remove", "origin"], none.folder);
    const other = await shed(() => "https://example.invalid/o/shed.git");
    await benchGit(
      ["--git-dir", none.bare, "remote", "add", "origin", none.address],
      "/",
    );
    const repo = gitRepo(
      world,
      none.under,
      () => reachWith(SIGNED),
      ORIGINS,
      WHERE,
    );
    await ensured(repo, none.folder);
    await ensured(repo, parseRemote(none.bare) as Remote);
    const fetching = await repo.ensure(other.folder, "latest", null);

    expect(fetching.kind).toBe("ensured");
    expect([...(await remotesOf(repo))].sort()).toEqual(
      [none.folder, none.bare, other.folder].sort(),
    );
  });

  test("an origin that carries a sign-in is answered without it, and no credential reaches an argument, the environment or a fault", async () => {
    const made = await shed((address) =>
      address.replace("http://", `http://fern:${SECRET}@`),
    );
    const commands: Command[] = [];
    const repo = gitRepo(
      { processes: watched(commands), files: world.files },
      made.under,
      () => reachWith(SIGNED),
      ORIGINS,
      WHERE,
    );
    const dir = await ensured(repo, made.folder);
    const at = join(made.base, "fern");
    answered(
      await repo.addWorktree(dir, branch("fern"), at, "kept-or-default"),
      "added",
    );
    await rm(made.bare, { recursive: true, force: true });
    const fault = await repo.unpushed(at, null);
    const config = decoder.decode(
      await world.files.read(join(dir.path, "config")),
    );

    expect(await remotesOf(repo)).toEqual([made.address]);
    expect(fault.kind).toBe("unreachable");
    expect(JSON.stringify(fault)).not.toContain(SECRET);
    expect(config).not.toContain(SECRET);
    expect(
      commands.some((cmd) =>
        JSON.stringify([cmd.program, cmd.args, cmd.env]).includes(SECRET),
      ),
    ).toBe(false);
  });

  test("a corrupt tracking ref in a local mirror is not an SSH sign-in failure", async () => {
    const made = await shed((address) => address);
    const bin = join(made.base, "bin");
    await mkdir(bin, { recursive: true });
    const ssh = join(bin, "ssh");
    await writeFile(
      ssh,
      `#!/bin/sh\nunset GIT_DIR GIT_COMMON_DIR\nexec git upload-pack '${made.bare}'\n`,
      { mode: 0o755 },
    );
    const remote = parseRemote("git@github.invalid:owner/shed.git") as Remote;
    const repo = gitRepo(
      world,
      made.under,
      () => reachWith(bin),
      ORIGINS,
      WHERE,
    );
    const dir = await ensured(repo, remote);
    const ref = "refs/remotes/origin/fix-gate";
    await writeFile(join(dir.path, ref), "");
    await benchGit(
      [
        "--git-dir",
        made.bare,
        "update-ref",
        "refs/heads/new",
        await tipOf(made.bare, "main"),
      ],
      "/",
    );
    const fault = await repo.ensure(remote, "latest", null);
    expect(fault.kind).toBe("unreachable");
    if (fault.kind !== "unreachable") return;
    expect(fault.why).toContain(ref);
    expect(fault.why).not.toContain("give ssh");
  });

  test("with gh unable to confirm its sign-in, the fault claims no cause, names the machine and gives the command to run there; with no gh on the PATH git runs with, it says gh is missing there; with gh signed in and the origin refusing all the same, it is git's own and says nothing of signing in; and nothing falls back to the folder", async () => {
    const made = await shed((address) => address);
    const gitOnly = join(ROOT, "git-only");
    await mkdir(gitOnly, { recursive: true });
    await symlink(join(EXEC, "git"), join(gitOnly, "git"));
    const faultWith = (
      reach: readonly (readonly [string, string])[],
    ): Promise<Awaited<ReturnType<Repo["ensure"]>>> =>
      gitRepo(world, made.under, () => reach, ORIGINS, WHERE).ensure(
        made.folder,
        "latest",
        null,
      );
    const unconfirmed = await faultWith(reachWith(OUT));
    const missing = await faultWith([["PATH", gitOnly]]);
    const refusing = await faultWith(reachWith(WRONG));

    expect(unconfirmed).toEqual({
      kind: "signed-out",
      remote: made.address,
      cli: "gh",
      state: "unconfirmed",
      where: WHERE,
    });
    expect(
      unconfirmed.kind === "signed-out" ? signedOutWords(unconfirmed) : "",
    ).toBe(
      `${made.address} could not be reached: Tend signs in to GitHub through GitHub's CLI, gh, and gh could not confirm that it is signed in to GitHub on Moss's bench (it is not signed in there, or GitHub cannot be reached from there). To sign in, run this on Moss's bench, then try again:\ngh auth login`,
    );
    expect(missing).toEqual({
      kind: "signed-out",
      remote: made.address,
      cli: "gh",
      state: "missing",
      where: WHERE,
    });
    expect(missing.kind === "signed-out" ? signedOutWords(missing) : "").toBe(
      `${made.address} could not be reached: Tend signs in to GitHub through GitHub's CLI, gh, and gh is not on the PATH Tend runs git with on Moss's bench. Install gh there, run this, then try again:\ngh auth login`,
    );
    expect(refusing.kind).toBe("unreachable");
    expect(refusing.kind === "unreachable" ? refusing.why : "").not.toContain(
      "gh auth login",
    );
  });

  test("the sign-in check is called off with the call that asked for it", async () => {
    const made = await shed((address) => address);
    const calling = new AbortController();
    const calledOff: Processes = {
      ...world.processes,
      run: (cmd, signal) => {
        const ran = world.processes.run(cmd, signal);
        if (cmd.args.join(" ").startsWith("auth status"))
          calling.abort(new Error("called off"));
        return ran;
      },
    };
    const repo = gitRepo(
      { processes: calledOff, files: world.files },
      made.under,
      () => reachWith(HANG),
      ORIGINS,
      WHERE,
    );

    await expect(
      repo.ensure(made.folder, "latest", calling.signal),
    ).rejects.toThrow("called off");
  });

  test("Fern's worktree from the folder's own clone, pushed by hand to the pull request's branch, moves onto that branch with nothing lost", async () => {
    const made = await shed((address) => address);
    const before = gitRepo(
      world,
      made.under,
      () => reachWith(SIGNED),
      { ...ORIGINS, web: "https://nowhere.invalid" },
      WHERE,
    );
    const dir = await ensured(before, made.folder);
    const at = join(made.base, "fern");
    answered(
      await before.addWorktree(dir, branch("fern"), at, "kept-or-default"),
      "added",
    );
    await benchGit(["fetch", "--quiet", made.bare, "fix-gate"], at);
    await benchGit(["reset", "--quiet", "--hard", "FETCH_HEAD"], at);
    const byHand = await commitIn(at, "BY-HAND");
    await benchGit(
      ["push", "--quiet", made.bare, "HEAD:refs/heads/fix-gate"],
      at,
    );
    const wasFolder = await remotesOf(before);
    await oldLedger(dir);

    const after = gitRepo(
      world,
      made.under,
      () => reachWith(SIGNED),
      ORIGINS,
      WHERE,
    );
    const moved = await after.move(
      at,
      branch("fix-gate"),
      "refuse",
      "open",
      null,
    );

    expect(wasFolder).toEqual([made.folder]);
    expect(moved).toEqual({ kind: "moved", from: branch("fern") });
    expect(await benchGit(["rev-parse", "HEAD"], at)).toBe(byHand);
    expect(await benchGit(["symbolic-ref", "--short", "HEAD"], at)).toBe(
      "fix-gate",
    );
    expect(await benchGit(["rev-parse", "refs/heads/fern"], at)).toBe(byHand);
    expect(await remotesOf(after)).toEqual([made.address]);
    expect((await ledgerOf(dir)).origin).toBe(made.address);
  });

  test("a plain folder inside a checkout is not followed to that checkout's origin: it fails as it did, and nothing is cloned", async () => {
    const made = await shed((address) => address);
    const notes = join(made.folder, "notes");
    await mkdir(notes, { recursive: true });
    const repo = gitRepo(
      world,
      made.under,
      () => reachWith(SIGNED),
      ORIGINS,
      WHERE,
    );
    const fault = await repo.ensure(
      parseRemote(notes) as Remote,
      "latest",
      null,
    );

    expect(fault.kind).toBe("unreachable");
    expect(JSON.stringify(fault)).not.toContain(made.address);
    expect(await remotesOf(repo)).toEqual([]);
  });

  test("a clone that has resolved to an origin keeps it when the folder's origin is changed: a push still lands on the origin, and the folder gains no branch", async () => {
    const made = await shed((address) => address);
    const repo = gitRepo(
      world,
      made.under,
      () => reachWith(SIGNED),
      ORIGINS,
      WHERE,
    );
    const dir = await ensured(repo, made.folder);
    const at = join(made.base, "fern");
    answered(
      await repo.addWorktree(dir, branch("fern"), at, "kept-or-default"),
      "added",
    );
    const mine = await commitIn(at, "ONE");
    await benchGit(
      ["remote", "set-url", "origin", "https://example.invalid/o/shed.git"],
      made.folder,
    );
    const remote = answered(await repo.checkout(at), "checkout").checkout
      .remote;
    const pushed = await repo.push(
      at,
      { to: branchRef(branch("fern")), lease: null },
      null,
    );

    expect([remote, pushed.kind, await remotesOf(repo)]).toEqual([
      made.address,
      "pushed",
      [made.address],
    ]);
    expect(await tipOf(made.bare, "fern")).toBe(mine);
    expect(await benchGit(["branch", "--list", "fern"], made.folder)).toBe("");
  });

  test("a clone made before origins were kept, whose folder is gone, is refused a move in words that say the folder could not be read, and nothing is recorded, and can still be looked at and given up: only reaching the remote needs the origin", async () => {
    const made = await shed((address) => address);
    const repo = gitRepo(
      world,
      made.under,
      () => reachWith(SIGNED),
      ORIGINS,
      WHERE,
    );
    const dir = await ensured(repo, made.folder);
    const at = join(made.base, "fern");
    answered(
      await repo.addWorktree(dir, branch("fern"), at, "kept-or-default"),
      "added",
    );
    await oldLedger(dir);
    await rm(made.folder, { recursive: true, force: true });
    const moved = await repo.move(
      at,
      branch("fix-gate"),
      "refuse",
      "open",
      null,
    );
    const unrecorded = "origin" in (await ledgerOf(dir));
    const looked = await repo.checkout(at);
    const removed = await repo.removeWorktree(
      at,
      parseRefName("refs/tend/changes/t-gate/fix-gate") as RefName,
      { bytes: 100_000_000, entries: 1_000_000 },
      "refuse",
      null,
      () => true,
    );

    expect(moved).toEqual({
      kind: "unreachable",
      why: `${made.folder} could not be read, so Tend cannot tell which repository it is a checkout of: it is not there`,
    });
    expect(unrecorded).toBe(false);
    expect([
      looked.kind,
      removed.kind,
      answered(await repo.worktrees(dir), "worktrees").worktrees,
    ]).toEqual(["checkout", "removed", []]);
  });

  test("with three folder clones on the machine, a look at the clones starts no git command and a push asks no other folder", async () => {
    const made = await shed((address) => address);
    const others = [
      join(made.base, "..", "work", "shed-two"),
      join(made.base, "..", "work", "shed-three"),
    ];
    for (const other of others) {
      await cp(TEMPLATE_WORK, other, { recursive: true });
      await benchGit(["remote", "set-url", "origin", made.address], other);
    }
    const commands: Command[] = [];
    const repo = gitRepo(
      { processes: watched(commands), files: world.files },
      made.under,
      () => reachWith(SIGNED),
      ORIGINS,
      WHERE,
    );
    const dir = await ensured(repo, made.folder);
    for (const other of others)
      await ensured(repo, parseRemote(other) as Remote);
    const at = join(made.base, "fern");
    answered(
      await repo.addWorktree(dir, branch("fern"), at, "kept-or-default"),
      "added",
    );
    await commitIn(at, "ONE");
    commands.length = 0;
    answered(await repo.clones(), "clones");
    const looked = commands.length;
    answered(
      await repo.push(at, { to: branchRef(branch("fern")), lease: null }, null),
      "pushed",
    );
    const asked = commands.filter((cmd) => cmd.args.includes("-C"));

    expect([looked, asked.length, commands.length]).toEqual([0, 0, 3]);
  });

  test("an address typed with a user and no password is worked against without the user, signed in by GitHub's CLI", async () => {
    const made = await shed((address) => address);
    const typed = parseRemote(
      made.address.replace("http://", "http://moss@"),
    ) as Remote;
    const repo = gitRepo(
      world,
      made.under,
      () => reachWith(SIGNED),
      ORIGINS,
      WHERE,
    );
    const ensuring = await repo.ensure(typed, "latest", null);

    expect([ensuring.kind, await remotesOf(repo)]).toEqual([
      "ensured",
      [made.address],
    ]);
  });
});

describe("a clone fetched only when the remote, as asked, already has one", () => {
  const pushedTo = async (got: Shed): Promise<string> => {
    const parent = await tipOf(got.bare, "main");
    const commit = await benchGit(
      [
        "--git-dir",
        got.bare,
        "commit-tree",
        `${parent}^{tree}`,
        "-p",
        parent,
        "-m",
        "later",
      ],
      "/",
    );
    await benchGit(
      ["--git-dir", got.bare, "update-ref", "refs/heads/main", commit],
      "/",
    );
    return commit;
  };
  const mainIn = (dir: RepoDir): Promise<string> =>
    benchGit(
      ["--git-dir", dir.path, "rev-parse", "refs/remotes/origin/main"],
      "/",
    );
  const fetchedBy = async (
    repo: Repo,
    remote: Remote,
  ): Promise<{ readonly answer: string; readonly started: number }> => {
    const seen = { started: 0 };
    const answer = await repo.fetchHeld(
      remote,
      new AbortController().signal,
      () => {
        seen.started += 1;
      },
    );
    return { answer: answer.kind, started: seen.started };
  };

  test("a folder that is a checkout of a GitHub repository is fetched from that repository", async () => {
    const made = await shed((address) => address);
    const repo = gitRepo(
      world,
      made.under,
      () => reachWith(SIGNED),
      ORIGINS,
      WHERE,
    );
    const dir = await ensured(repo, made.folder);
    const pushed = await pushedTo(made);
    const before = await mainIn(dir);
    expect([
      await fetchedBy(repo, made.folder),
      before === pushed,
      await mainIn(dir),
    ]).toEqual([{ answer: "fetched", started: 1 }, false, pushed]);
  });

  test("an address typed with a user is fetched by that same spelling", async () => {
    const made = await shed((address) => address);
    const typed = parseRemote(
      made.address.replace("http://", "http://moss@"),
    ) as Remote;
    const repo = gitRepo(
      world,
      made.under,
      () => reachWith(SIGNED),
      ORIGINS,
      WHERE,
    );
    const dir = await ensured(repo, typed);
    const pushed = await pushedTo(made);
    expect([await fetchedBy(repo, typed), await mainIn(dir)]).toEqual([
      { answer: "fetched", started: 1 },
      pushed,
    ]);
  });

  test("a second spelling of a repository cloned under the first is answered as not cloned, and no clone is made for it", async () => {
    const made = await shed((address) => address);
    const repo = gitRepo(
      world,
      made.under,
      () => reachWith(SIGNED),
      ORIGINS,
      WHERE,
    );
    await ensured(repo, made.folder);
    const commands: Command[] = [];
    const watching = gitRepo(
      { processes: watched(commands), files: world.files },
      made.under,
      () => reachWith(SIGNED),
      ORIGINS,
      WHERE,
    );
    expect([
      await fetchedBy(watching, made.address),
      commands.length,
      (await world.files.list(made.under)).filter((path) =>
        path.endsWith(".git"),
      ).length,
    ]).toEqual([{ answer: "uncloned", started: 1 }, 0, 1]);
  });
});

describe("the first copy of a repository whose folder is a clone", () => {
  const LOAD = 400_000;

  const loaded = async (): Promise<Shed> => {
    const made = await shed((address) => address);
    const seed = join(made.base, "seed");
    await benchGit(["clone", "--quiet", "--", made.bare, seed], "/");
    await writeFile(
      join(seed, "LOAD"),
      crypto.getRandomValues(new Uint8Array(65_536)),
    );
    for (let at = 65_536; at < LOAD; at += 65_536)
      await appendFile(
        join(seed, "LOAD"),
        crypto.getRandomValues(new Uint8Array(65_536)),
      );
    await commitIn(seed, "HEAVY");
    await benchGit(["push", "--quiet", "origin", "HEAD:main"], seed);
    await benchGit(
      ["fetch", "--quiet", made.bare, "+refs/heads/*:refs/remotes/origin/*"],
      made.folder,
    );
    return made;
  };

  const repoOf = (made: Shed): Repo =>
    gitRepo(world, made.under, () => reachWith(SIGNED), ORIGINS, WHERE);

  const inCopy = (dir: RepoDir, args: readonly string[]): Promise<string> =>
    benchGit(["--git-dir", dir.path, ...args], "/");

  const whole = (dir: RepoDir): Promise<string> =>
    inCopy(dir, ["fsck", "--connectivity-only", "--no-dangling"]);

  const filesIn = async (folder: string): Promise<readonly string[]> => {
    const names = await readdir(join(folder, ".git"), { recursive: true });
    return Promise.all(
      names.sort().map(async (name) => {
        const at = await stat(join(folder, ".git", name));
        return `${name} ${at.size} ${at.mtimeMs}`;
      }),
    );
  };

  test("takes what the clone holds from the clone, and only what is missing from the remote", async () => {
    const made = await loaded();
    const seed = join(made.base, "seed");
    const newer = await commitIn(seed, "NEWER");
    await benchGit(["push", "--quiet", "origin", "HEAD:main"], seed);
    await benchGit(["push", "--quiet", "origin", ":fix-gate"], seed);
    const before = await filesIn(made.folder);

    const dir = await ensured(repoOf(made), made.folder);

    expect(sentFrom(made.address)).toBeGreaterThan(0);
    expect(sentFrom(made.address)).toBeLessThan(LOAD / 10);
    expect(
      await inCopy(dir, ["for-each-ref", "--format=%(refname) %(objectname)"]),
    ).toBe(
      `refs/remotes/origin-head ${newer}\nrefs/remotes/origin/main ${newer}`,
    );
    expect(await filesIn(made.folder)).toEqual(before);
  });

  test("stays whole once the clone is deleted, and holds no commit the person never pushed", async () => {
    const made = await loaded();
    const mine = await benchGit(["rev-parse", "moss-wip"], made.folder);
    const repo = repoOf(made);
    const dir = await ensured(repo, made.folder);
    await rm(made.folder, { recursive: true });

    await whole(dir);
    expect(
      await inCopy(dir, ["cat-file", "-e", mine]).then(
        () => "held",
        () => "absent",
      ),
    ).toBe("absent");
    const at = join(made.base, "fern");
    answered(
      await repo.addWorktree(dir, branch("fern"), at, "kept-or-default"),
      "added",
    );
    expect(await benchGit(["rev-parse", "HEAD"], at)).toBe(
      await tipOf(made.bare, "main"),
    );
  });

  for (const [kind, how] of [
    ["shallow", ["--depth=1"]],
    ["partial", ["--filter=blob:none", "--no-checkout"]],
  ] as const)
    test(`a ${kind} clone leaves the copy whole, and nothing is written into it`, async () => {
      const made = await loaded();
      await benchGit(
        ["--git-dir", made.bare, "config", "uploadpack.allowFilter", "true"],
        "/",
      );
      const folder = join(made.base, kind);
      await benchGit(
        ["clone", "--quiet", ...how, "--", `file://${made.bare}`, folder],
        "/",
      );
      await benchGit(["remote", "set-url", "origin", made.address], folder);
      const before = await filesIn(folder);

      const dir = await ensured(repoOf(made), parseRemote(folder) as Remote);

      await whole(dir);
      expect(await inCopy(dir, ["rev-list", "--count", "origin/main"])).toBe(
        await benchGit(
          ["--git-dir", made.bare, "rev-list", "--count", "main"],
          "/",
        ),
      );
      expect(await filesIn(folder)).toEqual(before);
    });

  test("a clone that lost an object is passed over for the remote", async () => {
    const made = await loaded();
    const folder = join(made.base, "torn");
    await benchGit(["clone", "--quiet", "--", made.bare, folder], "/");
    await benchGit(["remote", "set-url", "origin", made.address], folder);
    const lost = await benchGit(["rev-parse", "origin/main:LOAD"], folder);
    await rm(join(folder, ".git/objects", lost.slice(0, 2), lost.slice(2)));

    const dir = await ensured(repoOf(made), parseRemote(folder) as Remote);

    await whole(dir);
    expect(sentFrom(made.address)).toBeGreaterThan(LOAD / 2);
  });

  test("what a first fetch that was cut off left behind is cleared by the next", async () => {
    const made = await loaded();
    await rm(made.bare, { recursive: true });
    const repo = repoOf(made);
    expect((await repo.ensure(made.folder, "latest", null)).kind).toBe(
      "unreachable",
    );
    const [copy] = (await readdir(made.under)).filter((one) =>
      one.endsWith(".git"),
    );
    const packs = join(made.under, copy!, "objects/pack");
    await writeFile(join(packs, "tmp_pack_cut"), "half");
    await repo.ensure(made.folder, "latest", null);
    expect(await readdir(packs)).not.toContain("tmp_pack_cut");
  });
});
