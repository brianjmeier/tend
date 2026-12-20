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
  startedBy,
  type Answer,
  type MachineLink,
  type TendyLine,
  type TranscriptPage,
  type TranscriptRow,
} from "../../packages/protocol/src/index";
import {
  CODE,
  DAEMON_ENV,
  MAIN,
  PROGRAM,
  homeStarted,
  programmed,
  sender,
  standingIn,
  waiting,
  type Waiting,
} from "./daemon";
import { installUnder } from "../../packages/world/src/install";

const ALIAS = "devbox-host";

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
        PATH: `${root}/bin:${process.env.PATH ?? "/usr/bin:/bin"}`,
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
    AbortSignal.timeout(85_000),
  );
  return {
    daemon,
    app,
    waits,
    send: async (procedure, input) =>
      (await send("POST", `/v1/rpc/${procedure}`, app, input)).body,
  };
};

const stopDialing = async (): Promise<void> => {
  dialing?.daemon.kill("SIGTERM");
  await dialing?.daemon.exited;
  dialing = null;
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

const connected = (): Promise<readonly MachineLink[]> =>
  until(
    "devbox connected",
    async () =>
      (await running().send("machines.links", {})) as readonly MachineLink[],
    (links) =>
      links.find((one) => one.machine === "devbox")?.link.kind === "connected",
  );

const rowsOf = async (of: string): Promise<readonly TranscriptRow[]> =>
  (
    (await running().send("tendies.transcript", {
      tendy: of,
      at: null,
    })) as TranscriptPage
  ).rows
    .map((one) => one.row)
    .filter((row) => row.kind !== "turn");

const treeOf = (
  seen: readonly TendyLine[],
): readonly (readonly [string, string | null, string])[] =>
  seen.map(
    (one) =>
      [
        String(one.id),
        one.parent === null ? null : String(one.parent),
        one.machine,
      ] as const,
  );

type Seen = {
  readonly rootless: readonly TendyLine[];
  readonly started: Answer;
  readonly again: Answer;
  readonly home: string;
  readonly builders: readonly (readonly [string, string])[];
  readonly tree: readonly (readonly [string, string | null, string])[];
  readonly turns: readonly (readonly TranscriptRow[])[];
  readonly restarted: readonly (readonly [string, string | null, string])[];
};

const builderOn = async (home: string, machine: string): Promise<string> => {
  const answer = (await until(
    `a Builder started on ${machine}`,
    () =>
      running().send("tendies.start", {
        name: null,
        role: "builder",
        parent: home,
        brief: "",
        machine,
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
      }) as Promise<Answer>,
    (seen) => seen.kind === "done",
  )) as Answer;
  const id = startedBy(answer);
  if (id === null)
    throw new Error(
      `tendies.start did not start a Builder on ${machine}: ${JSON.stringify(answer)}`,
    );
  return id;
};

const SAID_NEAR = SayId.spelled("say-near");
const SAID_FAR = SayId.spelled("say-far");

const turnOf = async (
  of: string,
  words: string,
  id: SayId,
): Promise<readonly TranscriptRow[]> => {
  const said = (await running().send("tendies.say", {
    tendy: of,
    words,
    id,
    goes: "now",
    files: [],
    pointed: [],
  })) as Answer;
  if (said.kind !== "done")
    throw new Error(`words to ${of} were not taken: ${JSON.stringify(said)}`);
  return (
    await until(
      `${of}'s answer`,
      () => rowsOf(of),
      (rows) => rows.some((row) => row.kind === "agent"),
    )
  ).filter((row) => row.kind !== "thinking");
};

const ran = async (): Promise<Seen> => {
  dialing = await startDialing();
  const rootless = await listed();
  expect(
    (
      (await running().send("settings.writeHere", {
        id: "machines.linked",
        path: [],
        value: { devbox: ALIAS },
      })) as Answer
    ).kind,
  ).toBe("done");
  await connected();
  const started = (await until(
    "Home started once every machine answered",
    () =>
      running().send("tendies.startHome", {
        machine: "devbox",
      }) as Promise<Answer>,
    (seen) => seen.kind === "done",
  )) as Answer;
  const home = String(
    (
      await until("Home listed", listed, (seen) =>
        seen.some((one) => one.parent === null),
      )
    ).find((one) => one.parent === null)!.id,
  );
  const again = (await running().send("tendies.startHome", {
    machine: "local",
  })) as Answer;
  await homeStarted(
    installUnder(dialingUnder()).socket,
    running().app,
    "devbox",
  );
  await programmed(
    installUnder(dialingUnder()).socket,
    running().app,
    standingIn(`${root}/program`, ["local", "devbox"]),
  );
  expect(
    (
      (await running().send("settings.write", {
        tendy: home,
        id: "gate.safety",
        path: [],
        value: "yolo",
      })) as Answer
    ).kind,
  ).toBe("done");
  const near = await builderOn(home, "local");
  const far = await builderOn(home, "devbox");
  const tree = treeOf(
    await until("three Tendies listed", listed, (seen) => seen.length === 3),
  );
  const turns = [
    await turnOf(near, "hello from the machine you sit at", SAID_NEAR),
    await turnOf(far, "hello devbox", SAID_FAR),
  ];
  await stopDialing();
  dialing = await startDialing();
  await connected();
  const restarted = treeOf(
    await until(
      "three Tendies listed after the restart",
      listed,
      (seen) => seen.length === 3,
    ),
  );
  return {
    rootless,
    started,
    again,
    home,
    builders: [
      [near, "local"],
      [far, "devbox"],
    ],
    tree,
    turns,
    restarted,
  };
};

let seen: Seen;

beforeAll(async () => {
  root = await mkdtemp(`${tmpdir()}/tend-home-placed-`);
  await mkdir(`${root}/bin`);
  await writeFile(`${root}/bin/ssh`, standInSsh({ [ALIAS]: RUNS_HERE }));
  await chmod(`${root}/bin/ssh`, 0o755);
  await writeFile(`${root}/program`, PROGRAM);
  await chmod(`${root}/program`, 0o755);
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
  await stopDialing();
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

describe("the tracer: Home is started on devbox from the machine you sit at, on two real daemons", () => {
  test("a fresh dialing daemon opens with no Home: its roster lists no Tendy", () => {
    expect(seen.rootless).toEqual([]);
  });

  test("Home started from the dialing daemon's socket for devbox runs on devbox, and a second start is refused naming devbox", () => {
    expect(seen.started.kind).toBe("done");
    expect(seen.tree.find((one) => one[1] === null)).toEqual([
      seen.home,
      null,
      "devbox",
    ]);
    expect(seen.again).toMatchObject({
      kind: "refused",
      refusal: { kind: { kind: "invalid" } },
    });
  });

  test("a Builder started under Home on each machine is listed under Home where it runs, and each takes one turn", () => {
    expect([...seen.tree].sort()).toEqual(
      [
        [seen.home, null, "devbox"] as const,
        ...seen.builders.map(
          ([id, machine]) => [id, seen.home, machine] as const,
        ),
      ].sort(),
    );
    expect(seen.turns).toEqual([
      [
        {
          kind: "person",
          words: "hello from the machine you sit at",
          id: SAID_NEAR,
          files: [],
          pointed: [],
          how: { kind: "typed" },
        },
        {
          kind: "agent",
          words: "I heard: hello from the machine you sit at",
          ended: { kind: "whole" },
        },
      ],
      [
        {
          kind: "person",
          words: "hello devbox",
          id: SAID_FAR,
          files: [],
          pointed: [],
          how: { kind: "typed" },
        },
        {
          kind: "agent",
          words: "I heard: hello devbox",
          ended: { kind: "whole" },
        },
      ],
    ]);
  });

  test("the dialing daemon stopped and started again shows the whole tree, with Home still on devbox", () => {
    expect([...seen.restarted].sort()).toEqual([...seen.tree].sort());
  });
});
