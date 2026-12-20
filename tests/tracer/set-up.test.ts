import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";

import { lines } from "../../packages/programs/src/lines";
import { RUNS_HERE, standInSsh } from "../../packages/pipe/src/stand-in-ssh";
import {
  SayId,
  type Answer,
  type MachineLink,
  type ProgramFound,
  type SshHosts,
  type TendyLine,
  type TranscriptPage,
  type TranscriptRow,
} from "../../packages/protocol/src/index";
import { programEntryOf, programsWith } from "../../packages/view/src/fill";
import { installUnder } from "../../packages/world/src/install";
import {
  CODE,
  DAEMON_ENV,
  MAIN,
  PROGRAM,
  sender,
  waiting,
  type Waiting,
} from "./daemon";

const HOST = "devbox";
const SAID = SayId.spelled("say-set-up");

type Dialing = {
  readonly daemon: Bun.Subprocess<"ignore", "pipe", "inherit">;
  readonly app: string;
  readonly waits: Waiting;
  send(procedure: string, input: unknown): Promise<unknown>;
};

let root = "";
let dialing: Dialing | null = null;

const dialingUnder = (): string => `${root}/dialing`;
const farUnder = (): string => `${root}/far`;

const startDialing = async (): Promise<Dialing> => {
  const daemon = Bun.spawn(
    [
      process.execPath,
      MAIN,
      "--under",
      dialingUnder(),
      "--code",
      CODE,
      "--build",
      "tracer",
      "--far",
      `${root}/far.json`,
    ],
    {
      stdin: "ignore",
      stdout: "pipe",
      stderr: "inherit",
      env: {
        ...DAEMON_ENV,
        HOME: `${root}/home`,
        PATH: `${root}/bin:/usr/bin:/bin`,
      },
    },
  );
  const first = await lines(daemon.stdout).next();
  if (first.done || !first.value.includes(installUnder(dialingUnder()).socket))
    throw new Error(
      `the dialing daemon did not say it listens: ${first.value ?? "it ended"}`,
    );
  const app = await readFile(`${dialingUnder()}/credentials/app`, "utf8");
  const send = sender(installUnder(dialingUnder()).socket);
  const waits = await waiting(
    installUnder(dialingUnder()).socket,
    app,
    AbortSignal.timeout(170_000),
  );
  return {
    daemon,
    app,
    waits,
    send: async (procedure, input) =>
      (await send("POST", `/v1/rpc/${procedure}`, app, input)).body,
  };
};

const running = (): Dialing => {
  if (dialing === null) throw new Error("the dialing daemon is not running");
  return dialing;
};

const until = <T>(
  what: string,
  look: () => Promise<T>,
  holds: (seen: T) => boolean,
): Promise<T> => running().waits.until(what, look, holds);

const listed = async (): Promise<readonly TendyLine[]> =>
  (await running().send("tendies.list", {})) as readonly TendyLine[];

const done = async (procedure: string, input: unknown): Promise<void> => {
  const answer = (await running().send(procedure, input)) as Answer;
  if (answer.kind !== "done")
    throw new Error(`${procedure} was not done: ${JSON.stringify(answer)}`);
};

type Seen = {
  readonly hosts: SshHosts;
  readonly home: TendyLine;
  readonly found: readonly ProgramFound[];
  readonly entry: unknown;
  readonly turn: readonly TranscriptRow[];
};

const ran = async (): Promise<Seen> => {
  dialing = await startDialing();
  const hosts = (await running().send("machines.hosts", {})) as SshHosts;
  await done("settings.writeHere", {
    id: "machines.linked",
    path: [],
    value: { [HOST]: HOST },
  });
  await until(
    `${HOST} connected`,
    async () =>
      (await running().send("machines.links", {})) as readonly MachineLink[],
    (links) =>
      links.find((one) => one.machine === HOST)?.link.kind === "connected",
  );
  await until(
    "Home started once every machine answered",
    () =>
      running().send("tendies.startHome", { machine: HOST }) as Promise<Answer>,
    (seen) => seen.kind === "done",
  );
  const home = (
    await until("Home listed", listed, (seen) =>
      seen.some((one) => one.parent === null),
    )
  ).find((one) => one.parent === null)!;
  const found = (await running().send("machines.programs", {
    machine: HOST,
  })) as readonly ProgramFound[];
  const claude = found.find(
    (one): one is Extract<ProgramFound, { readonly kind: "found" }> =>
      one.kind === "found" && one.adapter === "claude-code",
  );
  if (claude === undefined)
    throw new Error(
      `no claude-code was found on ${HOST}: ${JSON.stringify(found)}`,
    );
  const entry = programEntryOf([], claude.adapter, HOST, claude.path);
  await done("settings.write", {
    tendy: home.id,
    id: "programs",
    path: [],
    value: programsWith([], entry),
  });
  await done("settings.write", {
    tendy: home.id,
    id: "gate.safety",
    path: [],
    value: "yolo",
  });
  await done("tendies.pin", {
    tendy: home.id,
    on: {
      kind: "route",
      route: {
        program: "claude-code",
        credential: { kind: "own" },
        model: null,
        effort: null,
      },
    },
  });
  await done("tendies.say", {
    tendy: home.id,
    words: "hello from set-up",
    id: SAID,
    goes: "now",
    files: [],
    pointed: [],
  });
  const rowsOf = async (): Promise<readonly TranscriptRow[]> =>
    (
      (await running().send("tendies.transcript", {
        tendy: home.id,
        at: null,
      })) as TranscriptPage
    ).rows
      .map((one) => one.row)
      .filter((row) => row.kind !== "turn");
  const turn = (
    await until("Home's answer", rowsOf, (rows) =>
      rows.some((row) => row.kind === "agent"),
    )
  ).filter((row) => row.kind !== "thinking");
  return { hosts, home, found, entry, turn };
};

let seen: Seen;

beforeAll(async () => {
  root = await mkdtemp(`${tmpdir()}/tend-set-up-`);
  await mkdir(`${root}/bin`);
  await mkdir(`${root}/home/.ssh`, { recursive: true });
  await writeFile(
    `${root}/home/.ssh/config`,
    `Host ${HOST}\n  HostName 10.0.0.9\n  User someone\nHost *\n  ServerAliveInterval 30\nInclude extra.conf\n`,
  );
  await writeFile(`${root}/home/.ssh/extra.conf`, "Host studio !bastion\n");
  await writeFile(`${root}/bin/ssh`, standInSsh({ [HOST]: RUNS_HERE }));
  await chmod(`${root}/bin/ssh`, 0o755);
  await writeFile(`${root}/bin/claude`, PROGRAM);
  await chmod(`${root}/bin/claude`, 0o755);
  await writeFile(
    `${root}/far.json`,
    JSON.stringify({
      helper: [process.execPath, MAIN, "helper"],
      daemon: [
        process.execPath,
        MAIN,
        "--under",
        farUnder(),
        "--code",
        CODE,
        "--build",
        "tracer",
      ],
      log: `${root}/far.log`,
      socket: installUnder(farUnder()).linkSocket,
    }),
  );
  seen = await ran();
}, 180_000);

afterAll(async () => {
  dialing?.daemon.kill("SIGTERM");
  await dialing?.daemon.exited;
  dialing = null;
  const left = Bun.spawnSync([
    Bun.which("ps") ?? "/bin/ps",
    "-ax",
    "-o",
    "pgid=,command=",
  ])
    .stdout.toString()
    .split("\n")
    .flatMap((one) => {
      const found = /^\s*(\d+)\s+(.*)$/.exec(one);
      return found !== null && found[2]!.includes(root)
        ? [Number(found[1])]
        : [];
    });
  for (const group of new Set(left)) {
    try {
      process.kill(-group, "SIGKILL");
    } catch {
      expect(group).toBeGreaterThan(0);
    }
  }
  await rm(root, { recursive: true, force: true });
});

describe("the tracer: set up from the ssh hosts the Mac knows, on two real daemons", () => {
  test("the dialing daemon reads the plain aliases of its own scratch HOME's ssh config and the file it includes, and nothing else of them", () => {
    expect(seen.hosts).toEqual({ hosts: [HOST, "studio"], notes: [] });
  });

  test("the host linked under its own alias, through the stand-in for ssh, takes Home", () => {
    expect([seen.home.parent, seen.home.machine]).toEqual([null, HOST]);
  });

  test("the programs found on devbox name the stand-in on its launch PATH, and none other is assumed", () => {
    expect(seen.found.find((one) => one.adapter === "claude-code")).toEqual({
      kind: "found",
      adapter: "claude-code",
      called: "Claude Code",
      path: `${root}/bin/claude`,
    });
    expect(seen.entry).toEqual({
      name: "claude-code",
      kind: "claude-code",
      machine: HOST,
      executable: `${root}/bin/claude`,
      on: true,
    });
  });

  test("the stand-in program, added as the page adds it, takes one turn for Home", () => {
    expect(seen.turn).toEqual([
      {
        kind: "person",
        words: "hello from set-up",
        id: SAID,
        files: [],
        pointed: [],
        how: { kind: "typed" },
      },
      {
        kind: "agent",
        words: "I heard: hello from set-up",
        ended: { kind: "whole" },
      },
    ]);
  });
});
