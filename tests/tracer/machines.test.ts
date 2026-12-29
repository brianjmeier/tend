import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmod, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";

import { lines } from "../../packages/programs/src/lines";
import { RUNS_HERE, standInSsh } from "../../packages/pipe/src/stand-in-ssh";
import {
  startedBy,
  TendyId,
  type Answer,
  type DaemonReport,
  type MachineLink,
  type TendyLine,
  type TranscriptPage,
  type TranscriptRow,
  type WorkState,
  SayId,
} from "../../packages/protocol/src/index";
import { realWorld } from "../../packages/world/src/real";
import { readState } from "../../apps/daemon/src/state/index";
import { heldIn } from "../../apps/daemon/src/turns/held";
import { done } from "../../packages/tend/src/answers";
import {
  CODE,
  DAEMON_ENV,
  MAIN,
  PROGRAM,
  programmed,
  sender,
  standingIn,
  waiting,
  type Waiting,
} from "./daemon";
import { installUnder } from "../../packages/world/src/install";
import { WAITING } from "../../apps/daemon/src/machines/waiting";
import {
  ENDS_WITHIN_MS,
  processes,
  runningFrom,
  scratch,
  type Scratch,
  type Seen,
} from "./scratch";

const ALIAS = "devbox-host";
const LOOK_MS = 50;

type Home = {
  readonly daemon: Bun.Subprocess<"ignore", "pipe", "inherit">;
  readonly waits: Waiting;
  send(procedure: string, input: unknown): Promise<unknown>;
};

let folder: Scratch | null = null;
let root = "";
let home: Home | null = null;
let tendy = "";

const ours = (): readonly Seen[] => (root === "" ? [] : runningFrom(root));

const farDaemons = (): readonly Seen[] =>
  ours().filter(
    (one) =>
      one.command.includes(MAIN) && one.command.includes("--machine devbox"),
  );

const alive = (pid: number): boolean =>
  processes().some((one) => one.pid === pid);

const until = async <T>(
  look: () => Promise<T> | T,
  holds: (seen: T) => boolean,
  waitMs: number,
): Promise<T> => {
  const until = Date.now() + waitMs;
  let seen = await look();
  while (!holds(seen) && Date.now() < until) {
    await Bun.sleep(LOOK_MS);
    seen = await look();
  }
  return seen;
};

const homeUnder = (): string => `${root}/home`;
const farUnder = (): string => `${root}/far`;

const startHome = async (): Promise<Home> => {
  const daemon = Bun.spawn(
    [
      process.execPath,
      MAIN,
      "--under",
      homeUnder(),
      "--code",
      CODE,
      "--build",
      "home-build",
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
  if (first.done || !first.value.includes(installUnder(homeUnder()).socket))
    throw new Error(
      `Home did not say it listens: ${first.value ?? "it ended"}`,
    );
  const app = await readFile(`${homeUnder()}/credentials/app`, "utf8");
  await programmed(
    installUnder(homeUnder()).socket,
    app,
    standingIn(`${root}/program`, ["local", "devbox"]),
  );
  const send = sender(installUnder(homeUnder()).socket);
  const waits = await waiting(
    installUnder(homeUnder()).socket,
    app,
    AbortSignal.timeout(600_000),
  );
  return {
    daemon,
    waits,
    send: async (procedure, input) =>
      (await send("POST", `/v1/rpc/${procedure}`, app, input)).body,
  };
};

const stopHome = async (): Promise<void> => {
  home?.daemon.kill("SIGTERM");
  await home?.daemon.exited;
  home = null;
};

const running = (): Home => {
  if (home === null) throw new Error("Home is not running");
  return home;
};

const heard = <T>(
  what: string,
  look: () => Promise<T>,
  holds: (seen: T) => boolean,
): Promise<T> => running().waits.until(what, look, holds);

const links = async (): Promise<readonly MachineLink[]> =>
  (await running().send("machines.links", {})) as readonly MachineLink[];

const linkOf = async (): Promise<string> =>
  (await links()).find((one) => one.machine === "devbox")?.link.kind ?? "none";

const writeLinked = async (value: unknown): Promise<Answer> =>
  (await running().send("settings.writeHere", {
    id: "machines.linked",
    path: [],
    value,
  })) as Answer;

const whyOf = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.why : "";

const exists = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false,
  );

const listed = async (): Promise<readonly TendyLine[]> =>
  (await running().send("tendies.list", {})) as readonly TendyLine[];

const rowsOf = async (of: string): Promise<readonly TranscriptRow[]> =>
  (
    (await running().send("tendies.transcript", {
      tendy: of,
      at: null,
    })) as TranscriptPage
  ).rows
    .map((one) => one.row)
    .filter((row) => row.kind !== "turn");

const waitingAtHome = async (): Promise<unknown> =>
  (await readState(realWorld(), `${homeUnder()}/state`))?.values.get(WAITING) ??
  null;

const answeredBy = (
  of: string,
  holds: (rows: readonly TranscriptRow[]) => boolean,
): Promise<readonly TranscriptRow[]> =>
  heard(`${of}'s answer`, () => rowsOf(of), holds);

const builderOn = async (machine: string): Promise<string> => {
  const answer = (await running().send("tendies.start", {
    name: null,
    role: "builder",
    parent: tendy,
    brief: "",
    machine,
    route: null,
    works: { kind: "garden" },
    once: null,
    reads: { kind: "tip" },
    tells: "nobody",
    reach: "all",
  })) as Answer;
  const id = startedBy(answer);
  if (id === null)
    throw new Error(
      `tendies.start did not start a Builder on ${machine}: ${JSON.stringify(answer)}`,
    );
  if (machine === "local") return id;
  await heard(
    `the safety of the Builder on ${machine} written`,
    async () =>
      (
        (await running().send("settings.write", {
          tendy: id,
          id: "gate.safety",
          path: [],
          value: "yolo",
          typed: "let every call through",
        })) as Answer
      ).kind,
    (kind) => kind === "done",
  );
  return id;
};

const tokenOf = async (under: string, of: string): Promise<string> => {
  const path = `${under}/work/${of}/token`;
  await heard(
    path,
    () => exists(path),
    (there) => there,
  );
  return readFile(path, "utf8");
};

let farTendy = "";

beforeAll(async () => {
  folder = await scratch(`${tmpdir()}/tend-machines-`);
  root = folder.root;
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
        "devbox-build",
      ],
      log: `${root}/far.log`,
      socket: installUnder(farUnder()).linkSocket,
    }),
  );
  home = await startHome();
  tendy = (
    (await running().send("tendies.list", {})) as readonly TendyLine[]
  ).find((one) => one.parent === null)!.id;
  await running().send("settings.write", {
    tendy,
    id: "gate.safety",
    path: [],
    value: "yolo",
    typed: "let every call through",
  });
}, 30_000);

afterAll(async () => {
  await stopHome();
  await folder?.end();
}, ENDS_WITHIN_MS);

describe("the tracer: Home links a second daemon on this Mac, starts it and keeps it started", () => {
  let first = 0;

  const press = (verb: string): Promise<Answer> =>
    running().send("machines.press", {
      machine: "devbox",
      verb,
    }) as Promise<Answer>;

  test("Home told by --far links devbox when machines.linked names it: devbox reads connected, a daemon runs under the far folder as devbox, and no process shows a credential on its command line", async () => {
    expect((await writeLinked({ devbox: ALIAS })).kind).toBe("done");
    expect(
      await heard("devbox connected", linkOf, (kind) => kind === "connected"),
    ).toBe("connected");
    const daemons = farDaemons();
    expect(
      daemons.map((one) => one.command.includes(`--under ${farUnder()}`)),
    ).toEqual([true]);
    expect(daemons[0]?.pgid).toBe(daemons[0]?.pid ?? -1);
    expect(
      ours().filter((one) => /\b[0-9a-f]{64}\b/.test(one.command)),
    ).toEqual([]);
    first = daemons[0]?.pid ?? 0;
  }, 60_000);

  test("the machine you sit ats.links names the build devbox's daemon was given, which is not Home's, and Home's report logs the difference once", async () => {
    const seen = await heard("devbox's build", links, (all) =>
      all.some((one) => one.build !== null),
    );
    const report = (await running().send("daemon.report", {
      machine: "local",
    })) as DaemonReport;
    expect(seen.map((one) => [one.machine, one.link.kind, one.build])).toEqual([
      ["devbox", "connected", "devbox-build"],
    ]);
    expect([
      report.build as string,
      report.groups
        .filter((group) => group.kind === "link")
        .map((group) => [
          group.reason === "start" ? "start" : group.words,
          group.count,
        ]),
    ]).toEqual([
      "home-build",
      [
        [
          "devbox runs build devbox-build, and the machine you sit at runs home-build",
          1,
        ],
        ["start", 1],
      ],
    ]);
  }, 60_000);

  test("a Builder started on devbox through Home is listed by Home on devbox under Home's Tendy, and its program runs in the far folder alone", async () => {
    farTendy = await builderOn("devbox");
    const lines = await heard("the far Builder listed", listed, (seen) =>
      seen.some((one) => one.id === farTendy),
    );
    expect(lines.map((one) => [one.id, one.parent, one.machine])).toEqual([
      [tendy, null, "local"],
      [farTendy, tendy, "devbox"],
    ]);
    await tokenOf(farUnder(), farTendy);
    expect([
      await exists(`${farUnder()}/work/${farTendy}/pid`),
      await exists(`${homeUnder()}/work/${farTendy}`),
    ]).toEqual([true, false]);
  }, 60_000);

  test("words said through Home are answered on devbox, and the transcript read through Home holds them", async () => {
    expect(
      (
        (await running().send("tendies.say", {
          tendy: farTendy,
          words: "hello devbox",
          id: "say-171",
          goes: "now",
          files: [],
          pointed: [],
        })) as Answer
      ).kind,
    ).toBe("done");
    const rows = await answeredBy(farTendy, (seen) =>
      seen.some((row) => row.kind === "agent"),
    );
    expect(rows.filter((row) => row.kind !== "thinking")).toEqual([
      {
        kind: "person",
        words: "hello devbox",
        id: SayId.spelled("say-171"),
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      {
        kind: "agent",
        words: "I heard: hello devbox",
        ended: { kind: "whole" },
      },
    ]);
  }, 30_000);

  test("mail from a Builder on Home reaches the Builder on devbox as mail from it, and its answer comes back in its transcript read through Home", async () => {
    const near = await builderOn("local");
    const nearToken = await tokenOf(homeUnder(), near);
    const nearName = (await listed()).find((one) => one.id === near)!.name;
    const mailed = (
      await sender(installUnder(homeUnder()).socket)(
        "POST",
        "/v1/rpc/tools.call",
        nearToken,
        {
          call: "crew.mail",
          input: { to: farTendy, body: "the shelf is ready" },
        },
      )
    ).body;
    const there = await answeredBy(
      farTendy,
      (seen) => seen.filter((row) => row.kind === "agent").length >= 2,
    );
    const ended = (await running().send("tendies.end", {
      tendy: near,
      why: "done",
    })) as Answer;
    const heard = `Mail from ${nearName}, another Tendy in Home; if you will not do what it asks, tell ${nearName} so with \`messages.mail\`:\n\nthe shelf is ready`;
    expect([mailed, ended.kind]).toEqual([
      { kind: "done", done: { mailed: farTendy } },
      "done",
    ]);
    expect(there.filter((row) => row.kind !== "thinking").slice(-2)).toEqual([
      {
        kind: "mail",
        from: { kind: "tendy", tendy: TendyId.spelled(near) },
        words: "the shelf is ready",
        about: { kind: "nothing" },
      },
      { kind: "agent", words: `I heard: ${heard}`, ended: { kind: "whole" } },
    ]);
  }, 60_000);

  test("a tool call the Builder on devbox makes through its program runs on devbox: devbox keeps what it shelves, and a Builder at Home reads Home's own empty shelf", async () => {
    expect(
      (
        (await running().send("tendies.say", {
          tendy: farTendy,
          words: "put jam on the shelf",
          id: "say-189",
          goes: "now",
          files: [],
          pointed: [],
        })) as Answer
      ).kind,
    ).toBe("done");
    const there = await answeredBy(
      farTendy,
      (seen) =>
        seen.at(-1)?.kind === "agent" &&
        seen.some(
          (row) =>
            row.kind === "person" && row.words === "put jam on the shelf",
        ),
    );
    const near = await builderOn("local");
    const nearToken = await tokenOf(homeUnder(), near);
    const peek = (
      await sender(installUnder(homeUnder()).socket)(
        "POST",
        "/v1/rpc/tools.call",
        nearToken,
        { call: "shelf.peek", input: {} },
      )
    ).body;
    const ended = (await running().send("tendies.end", {
      tendy: near,
      why: "done",
    })) as Answer;
    const keptOn = async (under: string): Promise<boolean> =>
      [
        ...((await readState(realWorld(), `${under}/state`))?.values.keys() ??
          []),
      ].some((key) => key.includes("shelf"));
    expect([there.at(-1), peek, ended.kind]).toEqual([
      {
        kind: "agent",
        words: "I put jam on the shelf.",
        ended: { kind: "whole" },
      },
      { kind: "done", done: { items: [] } },
      "done",
    ]);
    expect([await keptOn(homeUnder()), await keptOn(farUnder())]).toEqual([
      false,
      true,
    ]);
  }, 60_000);

  test("tendies.end through Home ends the Builder on devbox, and words to it later read gone", async () => {
    expect(
      (
        (await running().send("tendies.end", {
          tendy: farTendy,
          why: "done",
        })) as Answer
      ).kind,
    ).toBe("done");
    const later = (await running().send("tendies.say", {
      tendy: farTendy,
      words: "still there?",
      id: "say-202",
      goes: "now",
      files: [],
      pointed: [],
    })) as Answer;
    expect(
      later.kind === "refused" ? later.refusal.kind.kind : later.kind,
    ).toBe("gone");
    expect(
      await heard(
        "the far Builder gone from the list",
        listed,
        (seen) => !seen.some((one) => one.id === farTendy),
      ),
    ).toHaveLength(1);
    farTendy = await builderOn("devbox");
    await heard("the far Builder listed", listed, (seen) =>
      seen.some((one) => one.id === farTendy),
    );
  }, 60_000);

  test("the far daemon killed reads down: words to its Builder wait for the link to devbox and Home still lists it; then Restart connects devbox again, with a new daemon running there, and the words that waited reach the Builder and wait no more", async () => {
    process.kill(first, "SIGKILL");
    expect(await heard("devbox down", linkOf, (kind) => kind === "down")).toBe(
      "down",
    );
    const said = (await running().send("tendies.say", {
      tendy: farTendy,
      words: "are you there?",
      id: "say-212",
      goes: "now",
      files: [],
      pointed: [],
    })) as { readonly waits: { readonly machine: string } };
    expect([
      said.waits.machine,
      (await listed()).map((one) => String(one.id)),
    ]).toEqual(["devbox", [tendy, farTendy]]);
    expect(await press("restart")).toEqual(done("started", "devbox"));
    expect(
      await heard("devbox connected", linkOf, (kind) => kind === "connected"),
    ).toBe("connected");
    const daemons = farDaemons();
    expect([daemons.length, daemons[0]?.pid === first, alive(first)]).toEqual([
      1,
      false,
      false,
    ]);
    first = daemons[0]?.pid ?? 0;
    expect(
      await heard(
        "the words kept for devbox asked again",
        waitingAtHome,
        (calls) => calls === null,
      ),
    ).toBeNull();
    expect(
      (await rowsOf(farTendy)).flatMap((row) =>
        row.kind === "person" ? [row.words] : [],
      ),
    ).toContain("are you there?");
  }, 60_000);

  test("Home stopped leaves the far daemon running; Home started again on its folder replaces it, and devbox reads connected on the new credential", async () => {
    await stopHome();
    expect(alive(first)).toBe(true);
    home = await startHome();
    expect(
      await heard("devbox connected", linkOf, (kind) => kind === "connected"),
    ).toBe("connected");
    const daemons = farDaemons();
    expect([daemons.length, daemons[0]?.pid === first, alive(first)]).toEqual([
      1,
      false,
      false,
    ]);
    first = daemons[0]?.pid ?? 0;
  }, 60_000);

  test("machines.press Reconnect answers done; Reload and Sync are refused in their words", async () => {
    const [reconnect, reload, sync] = [
      await press("reconnect"),
      await press("reload"),
      await press("sync"),
    ];
    expect([reconnect.kind, whyOf(reload), whyOf(sync)]).toEqual([
      "done",
      "devbox's daemon cannot be reloaded: a daemon on another machine has no reload call yet; Restart starts it again",
      "devbox cannot be synced: this Tend stages no builds on other machines yet",
    ]);
  });

  const lockFree = async (): Promise<boolean> => {
    const taken = await realWorld().files.lock(
      `${farUnder()}/state/writer.lock`,
      "the tracer's look",
    );
    if (taken.kind === "held") return false;
    await taken.lock.release();
    return true;
  };

  const startOf = async (): Promise<MachineLink["start"] | null> =>
    (await links()).find((one) => one.machine === "devbox")?.start ?? null;

  test("Stop through Home ends devbox's daemon through the helper there: its folder's lock is free, no daemon runs there, and its row reads down and steady", async () => {
    expect(
      (
        (await running().send("settings.write", {
          tendy,
          id: "automations",
          path: [],
          value: "on",
        })) as Answer
      ).kind,
    ).toBe("done");
    expect(
      await running().send("tendies.say", {
        tendy: farTendy,
        words: "wait until stopped",
        id: "say-stop-1",
        goes: "now",
        files: [],
        pointed: [],
      }),
    ).toMatchObject({ kind: "done" });
    expect(
      (
        await heard(
          "the far Builder at work",
          async () =>
            (await running().send("tendies.state", {
              tendy: farTendy,
            })) as WorkState,
          (state) => state.kind === "working",
        )
      ).kind,
    ).toBe("working");
    // A working state precedes the program's first event. This test
    // exercises continuation after that event. An earlier interruption
    // must instead stay paused as an unconfirmed handoff.
    // Persisting the receipt need not publish another board update.
    const acknowledged = await until(
      async () => {
        const saved = heldIn(
          await readFile(
            farUnder() + "/conversations/" + farTendy + "/held.json",
          ),
        );
        return (
          saved.kind === "read" &&
          !saved.held.stopped &&
          saved.held.unseen === null &&
          saved.held.words.every((word) => word.id !== "say-stop-1")
        );
      },
      (ready) => ready,
      5000,
    );
    expect(acknowledged).toBe(true);
    expect(await press("stop")).toEqual(done("stopped", "devbox"));
    expect([
      alive(first),
      await lockFree(),
      await heard(
        "devbox no longer connected",
        linkOf,
        (kind) => kind !== "connected",
      ),
    ]).toEqual([false, true, "down"]);
    expect([farDaemons(), await linkOf(), await startOf()]).toEqual([
      [],
      "down",
      { kind: "steady" },
    ]);
  }, 60_000);

  test("Home restarted while devbox is stopped keeps it stopped: nothing is being started there, and a second Stop answers that nothing runs", async () => {
    await stopHome();
    home = await startHome();
    expect([
      farDaemons(),
      await linkOf(),
      await startOf(),
      await press("stop"),
    ]).toEqual([
      [],
      "down",
      { kind: "steady" },
      done("nothingRunning", "devbox"),
    ]);
  }, 60_000);

  test("Start through Home starts devbox again, and the Builder whose turn the stop cut is revived as a restart revives it", async () => {
    expect(await press("start")).toEqual(done("started", "devbox"));
    expect(
      await heard("devbox connected", linkOf, (kind) => kind === "connected"),
    ).toBe("connected");
    const rows = await answeredBy(farTendy, (seen) =>
      seen.some(
        (row) =>
          row.kind === "mail" && row.words === "Continue the interrupted work.",
      ),
    );
    expect(
      rows
        .filter((row) => row.kind === "mail")
        .map((row) => (row as { readonly words: string }).words),
    ).toContain("Continue the interrupted work.");
    const daemons = farDaemons();
    expect(daemons).toHaveLength(1);
    first = daemons[0]?.pid ?? 0;
  }, 60_000);

  test("Force stop is refused while no stop failed", async () => {
    expect(whyOf(await press("forceStop"))).toBe(
      "Force stop ends a daemon that would not stop when asked, and devbox's was not refused a stop: press Stop first",
    );
  });

  test("devbox taken out of the setting reads none, its daemon keeps running, and once that daemon is gone none runs there", async () => {
    expect((await writeLinked({})).kind).toBe("done");
    expect(await links()).toEqual([]);
    expect(alive(first)).toBe(true);
    process.kill(first, "SIGKILL");
    await until(
      () => alive(first),
      (up) => !up,
      5_000,
    );
    expect(farDaemons()).toEqual([]);
  }, 30_000);

  test("a daemon given --machine without --link-credential-on-input, or handed a line that is no credential, ends saying so", async () => {
    const lone = Bun.spawn(
      [
        process.execPath,
        MAIN,
        "--under",
        `${root}/lone`,
        "--code",
        CODE,
        "--build",
        "tracer",
        "--machine",
        "devbox",
      ],
      { env: DAEMON_ENV, stdin: "ignore", stdout: "pipe", stderr: "pipe" },
    );
    const handed = Bun.spawn(
      [
        process.execPath,
        MAIN,
        "--under",
        `${root}/lone`,
        "--code",
        CODE,
        "--build",
        "tracer",
        "--machine",
        "devbox",
        "--link-credential-on-input",
      ],
      {
        env: DAEMON_ENV,
        stdin: new TextEncoder().encode("not a credential\n"),
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const said = await Promise.all(
      [lone, handed].map(
        async (one) =>
          [
            await one.exited,
            await new Response(one.stderr).text(),
            await new Response(one.stdout).text(),
          ] as const,
      ),
    );
    expect(said.map(([exit]) => exit)).toEqual([2, 2]);
    expect(said[0]?.[1]).toContain(
      "--machine and --link-credential-on-input are given together or not at all",
    );
    expect(said[1]?.[1]).toContain(
      "reads the link's credential as the first line of the input, and the first line is not one",
    );
    expect(said.map(([, , out]) => out)).toEqual(["", ""]);
  });
});
