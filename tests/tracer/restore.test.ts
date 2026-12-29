import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  chmod,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import { lines } from "../../packages/programs/src/lines";
import {
  startedBy,
  type Answer,
  type ArchivedLine,
  type TendyLine,
} from "../../packages/protocol/src/index";
import {
  DAEMON_ENV,
  MAIN,
  PROGRAM,
  programmed,
  sender,
  type Sent,
  standingIn,
  waiting,
  type Waiting,
} from "./daemon";
import { installUnder } from "../../packages/world/src/install";

const ROOT = resolve(import.meta.dir, "../..");
const STAND_IN_FILES = [
  "token",
  "token.writing",
  "pid",
  "args",
  "conversations",
  "*-seen",
];

const GIT_ENV = {
  PATH: process.env.PATH ?? "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "Bench",
  GIT_AUTHOR_EMAIL: "bench@example.invalid",
  GIT_COMMITTER_NAME: "Bench",
  GIT_COMMITTER_EMAIL: "bench@example.invalid",
};

const git = async (args: readonly string[], cwd: string): Promise<string> => {
  const child = Bun.spawn(["git", "-c", "core.hooksPath=/dev/null", ...args], {
    cwd,
    env: GIT_ENV,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0) throw new Error(`git ${args.join(" ")} failed: ${err}`);
  return out.trim();
};

const seededRemote = async (root: string): Promise<string> => {
  const bare = `${root}/remote.git`;
  const seed = `${root}/seed`;
  await git(
    ["init", "--quiet", "--bare", "--initial-branch=main", "--", bare],
    root,
  );
  await git(["init", "--quiet", "--initial-branch=main", "--", seed], root);
  await writeFile(`${seed}/README`, "the shelf\n");
  await writeFile(`${seed}/.gitignore`, `${STAND_IN_FILES.join("\n")}\n`);
  await git(["add", "README", ".gitignore"], seed);
  await git(["commit", "--quiet", "-m", "first"], seed);
  await git(["push", "--quiet", bare, "main"], seed);
  return bare;
};

const exists = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false,
  );

const appeared = (running: Running, path: string): Promise<boolean> =>
  running.waits.until(
    path,
    () => exists(path),
    (there) => there,
  );

const said = (running: Running, path: string): Promise<string> =>
  running.waits.until(
    `words in ${path}`,
    () =>
      readFile(path, "utf8").then(
        (text) => text.trim(),
        () => "",
      ),
    (text) => text !== "",
  );

type Running = {
  readonly daemon: Bun.Subprocess<"ignore", "pipe", "inherit">;
  readonly rpc: (procedure: string, input: unknown) => Promise<Sent>;
  readonly waits: Waiting;
};

const daemonOn = async (under: string, program: string): Promise<Running> => {
  const socket = installUnder(under).socket;
  const daemon = Bun.spawn(
    [
      process.execPath,
      MAIN,
      "--under",
      under,
      "--code",
      ROOT,
      "--build",
      "tracer",
    ],
    { env: DAEMON_ENV, stdin: "ignore", stdout: "pipe", stderr: "inherit" },
  );
  const first = await lines(daemon.stdout).next();
  if (first.done || !first.value.includes(socket)) {
    daemon.kill("SIGKILL");
    throw new Error(
      `the daemon did not say it listens on ${socket}: ${first.value ?? "it ended"}`,
    );
  }
  const send = sender(socket);
  const app = await readFile(`${under}/credentials/app`, "utf8");
  await programmed(socket, app, standingIn(program, ["local"]));
  return {
    daemon,
    rpc: (procedure, input) => send("POST", `/v1/rpc/${procedure}`, app, input),
    waits: await waiting(socket, app, AbortSignal.timeout(50_000)),
  };
};

const stopped = async (running: Running): Promise<number> => {
  running.daemon.kill("SIGTERM");
  return running.daemon.exited;
};

type Seen = {
  readonly builder: string;
  readonly worktree: string;
  readonly committed: string;
  readonly firstConversation: string;
  readonly ended: Sent;
  readonly goneAtEnd: boolean;
  readonly forgotten: Sent;
  readonly other: string;
  readonly firstExit: number;
  readonly restored: Sent;
  readonly head: string;
  readonly shelf: string;
  readonly heard: string;
  readonly conversations: readonly string[];
  readonly listed: readonly TendyLine[];
  readonly archived: readonly ArchivedLine[];
  readonly otherTranscript: number;
  readonly home: string;
};

const ran = async (root: string): Promise<Seen> => {
  const under = `${root}/u`;
  const program = `${root}/program`;
  await writeFile(program, PROGRAM);
  await chmod(program, 0o755);
  const bare = await seededRemote(root);
  const first = await daemonOn(under, program);
  const started: Running[] = [first];
  try {
    const listedOn = async (running: Running): Promise<readonly TendyLine[]> =>
      (await running.rpc("tendies.list", {})).body as readonly TendyLine[];
    const home = (await listedOn(first)).find(
      (tendy) => tendy.parent === null,
    )!.id;
    await first.rpc("settings.write", {
      tendy: home,
      id: "repository",
      path: [],
      value: `file://${bare}`,
    });
    await first.rpc("settings.write", {
      tendy: home,
      id: "gate.safety",
      path: [],
      value: "yolo",
      typed: "let every call through",
    });
    const startOn = async (running: Running): Promise<string> => {
      const id = startedBy(
        (
          await running.rpc("tendies.start", {
            name: null,
            role: "builder",
            parent: home,
            brief: "keep the shelf",
            machine: "local",
            route: null,
            works: { kind: "garden" },
            once: null,
            reads: { kind: "tip" },
            tells: "nobody",
            reach: "all",
          })
        ).body as Answer,
      );
      if (id === null) throw new Error("the Builder did not start");
      return id;
    };
    const builder = await startOn(first);
    const worktree = `${under}/worktrees/${builder}`;
    await appeared(first, `${worktree}/token`);
    await first.rpc("tendies.say", {
      tendy: builder,
      words: "run `git rev-parse --abbrev-ref HEAD > head-seen`",
      id: "say-121",
      goes: "now",
      files: [],
      pointed: [],
    });
    await said(first, `${worktree}/head-seen`);
    const firstConversation = (
      await readFile(`${worktree}/conversations`, "utf8")
    )
      .trim()
      .split("\n")[0]!;
    await writeFile(`${worktree}/shelf.txt`, "jam\n");
    await git(["add", "shelf.txt"], worktree);
    await git(["commit", "--quiet", "-m", "jam on the shelf"], worktree);
    const committed = await git(["rev-parse", "HEAD"], worktree);
    const ended = await first.rpc("tendies.end", {
      tendy: builder,
      why: "Archived from its row's menu.",
    });
    const goneAtEnd = !(await exists(worktree));
    const other = await startOn(first);
    await appeared(first, `${under}/worktrees/${other}/token`);
    await first.rpc("tendies.end", { tendy: other, why: "not needed" });
    const forgotten = await first.rpc("tendies.forget", { tendy: other });
    const firstExit = await stopped(first);

    const second = await daemonOn(under, program);
    started.push(second);
    const restored = await second.rpc("tendies.restore", { tendy: builder });
    await appeared(second, `${worktree}/shelf.txt`);
    const head = await git(["rev-parse", "HEAD"], worktree);
    const shelf = await readFile(`${worktree}/shelf.txt`, "utf8").then(
      (text) => text.trim(),
      () => "",
    );
    await second.rpc("tendies.say", {
      tendy: builder,
      words: "run `cat shelf.txt > again-seen`",
      id: "say-142",
      goes: "now",
      files: [],
      pointed: [],
    });
    const heard = await said(second, `${worktree}/again-seen`);
    const conversations = (await readFile(`${worktree}/conversations`, "utf8"))
      .trim()
      .split("\n");
    const listed = await listedOn(second);
    const archived = (await second.rpc("tendies.archived", {}))
      .body as readonly ArchivedLine[];
    const otherTranscript = (
      await second.rpc("tendies.transcript", { tendy: other, at: null })
    ).status;
    await stopped(second);
    return {
      builder,
      worktree,
      committed,
      firstConversation,
      ended,
      goneAtEnd,
      forgotten,
      other,
      firstExit,
      restored,
      head,
      shelf,
      heard,
      conversations,
      listed,
      archived,
      otherTranscript,
      home,
    };
  } finally {
    started.forEach((one) => one.daemon.kill("SIGKILL"));
  }
};

describe("the tracer: an ended Builder is restored with its work and its conversation, and another is forgotten, on the real code folder", () => {
  let root = "";
  let seen: Seen;

  beforeAll(async () => {
    root = await mkdtemp(`${tmpdir()}/tend-restore-`);
    seen = await ran(root);
  }, 60_000);

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  test("ended with a commit it never pushed, its worktree is given up", () => {
    expect([seen.ended.body, seen.goneAtEnd]).toEqual([
      {
        kind: "done",
        done: {
          ended: seen.builder,
          work: `${seen.listed.find((one) => one.id === seen.builder)?.name}'s folder is gone, and its commits that were on no pushed branch are kept in this machine's clone: restoring ${seen.listed.find((one) => one.id === seen.builder)?.name} brings them back, unless its own branch there has other commits that were never pushed.`,
          ref: `refs/tend/commits/${seen.builder}/${seen.committed}`,
        },
      },
      true,
    ]);
  });

  test("after the daemon is stopped and started, it is restored under Home with its committed file in its worktree again, on its branch's commit", () => {
    expect([seen.firstExit, seen.restored.body, seen.shelf, seen.head]).toEqual(
      [
        0,
        { kind: "done", done: { restored: seen.builder } },
        "jam",
        seen.committed,
      ],
    );
    expect(seen.listed.find((one) => one.id === seen.builder)).toMatchObject({
      parent: seen.home,
      role: "builder",
    });
  });

  test("its next words are heard by a program that continues the conversation it had before it ended", () => {
    expect([seen.heard, seen.conversations]).toEqual([
      "jam",
      [seen.firstConversation],
    ]);
  });

  test("the second Builder, ended and forgotten, is listed nowhere and its transcript reads as unknown", () => {
    expect(seen.forgotten.body).toEqual({
      kind: "done",
      done: { forgotten: seen.other },
    });
    expect([
      seen.listed.some((one) => one.id === seen.other),
      seen.archived.some((one) => one.id === seen.other),
      seen.archived.some((one) => one.id === seen.builder),
      seen.otherTranscript,
    ]).toEqual([false, false, false, 404]);
  });
});
