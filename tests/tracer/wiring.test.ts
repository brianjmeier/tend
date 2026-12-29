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

import { lines } from "../../packages/programs/src/lines";
import {
  RoleId,
  startedBy,
  TendyId,
  type Answer,
  type TendyLine,
  type TranscriptPage,
  type TranscriptRow,
  tendJobListed,
} from "../../packages/protocol/src/index";
import {
  CODE,
  DAEMON_ENV,
  MAIN,
  PROGRAM,
  programmed,
  sender,
  standingIn,
  type Sent,
  waiting,
  type Waiting,
} from "./daemon";
import { installUnder } from "../../packages/world/src/install";

let says = 0;

const nextSay = (): string => `say-${(says += 1)}`;

const exists = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false,
  );

type Running = {
  readonly daemon: Bun.Subprocess<"ignore", "pipe", "pipe">;
  readonly send: ReturnType<typeof sender>;
  readonly app: string;
  readonly under: string;
  readonly waits: Waiting;
};

const daemonOn = async (
  under: string,
  program: string,
  kept: Bun.Subprocess[],
): Promise<Running> => {
  const socket = installUnder(under).socket;
  const daemon = Bun.spawn(
    [
      process.execPath,
      MAIN,
      "--under",
      under,
      "--code",
      CODE,
      "--build",
      "tracer",
    ],
    { env: DAEMON_ENV, stdin: "ignore", stdout: "pipe", stderr: "pipe" },
  );
  kept.push(daemon);
  const first = await lines(daemon.stdout).next();
  if (first.done || !first.value.includes(socket))
    throw new Error(
      `the daemon did not say it listens on ${socket}: ${first.value ?? "it ended"}`,
    );
  const app = await readFile(`${under}/credentials/app`, "utf8");
  await programmed(socket, app, standingIn(program, ["local"]));
  return {
    daemon,
    send: sender(socket),
    app,
    under,
    waits: await waiting(socket, app, AbortSignal.timeout(80_000)),
  };
};

const stopped = async (running: Running): Promise<number> => {
  running.daemon.kill("SIGTERM");
  return running.daemon.exited;
};

const rpc = async (
  running: Running,
  procedure: string,
  credential: string,
  input: unknown,
): Promise<Sent> =>
  running.send("POST", `/v1/rpc/${procedure}`, credential, input);

const homeOf = async (running: Running): Promise<string> =>
  (
    (await rpc(running, "tendies.list", running.app, {}))
      .body as readonly TendyLine[]
  ).find((tendy) => tendy.parent === null)!.id;

const tokenAt = (running: Running, tendy: string): string =>
  `${running.under}/work/${tendy}/token`;

const freshToken = async (
  running: Running,
  tendy: string,
  old: string | null,
): Promise<string> => {
  const read = async (): Promise<string | null> =>
    (await exists(tokenAt(running, tendy)))
      ? readFile(tokenAt(running, tendy), "utf8")
      : null;
  const token = await running.waits.until(
    `a new token for ${tendy}`,
    read,
    (seen) => seen !== null && seen !== old,
  );
  if (token === null) throw new Error(`${tendy} was given no new token`);
  return token;
};

const builderUnder = async (
  running: Running,
  parent: string,
): Promise<{ readonly id: string; readonly token: string }> => {
  const answer = (
    await rpc(running, "tendies.start", running.app, {
      name: null,
      role: RoleId.spelled("builder"),
      parent,
      brief: "",
      machine: "local",
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    })
  ).body as Answer;
  const id = startedBy(answer);
  if (id === null)
    throw new Error(
      `tendies.start did not start a Builder: ${JSON.stringify(answer)}`,
    );
  return { id, token: await freshToken(running, id, null) };
};

const rowsOf = async (
  running: Running,
  tendy: string,
): Promise<readonly TranscriptRow[]> =>
  (
    (await rpc(running, "tendies.transcript", running.app, { tendy, at: null }))
      .body as TranscriptPage
  ).rows
    .map((one) => one.row)
    .filter((row) => row.kind !== "turn");

const answeredRows = async (
  running: Running,
  tendy: string,
  agents: number,
): Promise<readonly TranscriptRow[]> => {
  return running.waits.until(
    `${agents} answers from ${tendy}`,
    () => rowsOf(running, tendy),
    (rows) => rows.filter((row) => row.kind === "agent").length >= agents,
  );
};

const turn = async (
  running: Running,
  tendy: string,
  words: string,
): Promise<void> => {
  const before = (await rowsOf(running, tendy)).filter(
    (row) => row.kind === "agent",
  ).length;
  await rpc(running, "tendies.say", running.app, {
    tendy,
    words,
    id: nextSay(),
    goes: "now",
    files: [],
    pointed: [],
  });
  await answeredRows(running, tendy, before + 1);
};

const programIn = async (root: string): Promise<string> => {
  const program = `${root}/program`;
  await writeFile(program, PROGRAM);
  await chmod(program, 0o755);
  return program;
};

type Mailed = {
  readonly first: string;
  readonly firstName: string;
  readonly second: string;
  readonly sent: Sent;
  readonly rows: readonly TranscriptRow[];
  readonly launches: readonly string[];
};

const mailedAfterRestart = async (
  root: string,
  kept: Bun.Subprocess[],
): Promise<Mailed> => {
  const under = `${root}/u`;
  const program = await programIn(root);
  const before = await daemonOn(under, program, kept);
  const home = await homeOf(before);
  await rpc(before, "settings.write", before.app, {
    tendy: home,
    id: "gate.safety",
    path: [],
    value: "yolo",
    typed: "let every call through",
  });
  const first = await builderUnder(before, home);
  const second = await builderUnder(before, home);
  await turn(before, second.id, "hello");
  // The answer can arrive before the turn ends. Cutting that turn short
  // would revive it at startup and send a second message ahead of the mail.
  const idle = await before.waits.until(
    "the recipient to finish its turn before restarting",
    async () =>
      (await rpc(before, "tendies.list", before.app, {}))
        .body as readonly TendyLine[],
    (lines) =>
      lines.some((line) => line.id === second.id && line.state.kind === "idle"),
  );
  const names = idle.map((one) => [one.id, one.name] as const);
  const nameOf = (id: string): string =>
    names.find(([listed]) => listed === id)![1];
  await stopped(before);

  const after = await daemonOn(under, program, kept);
  await turn(after, first.id, "are you back?");
  const token = await freshToken(after, first.id, first.token);
  const sent = await rpc(after, "tools.call", token, {
    call: "crew.mail",
    input: { to: nameOf(second.id), body: "the shelf is ready" },
  });
  const rows = await answeredRows(after, second.id, 2);
  const launches = (
    await readFile(`${under}/work/${second.id}/conversations`, "utf8")
  )
    .trim()
    .split("\n");
  await stopped(after);
  return {
    first: first.id,
    firstName: nameOf(first.id),
    second: second.id,
    sent,
    rows,
    launches,
  };
};

type Gated = {
  readonly before: boolean;
  readonly written: Sent;
  readonly after: boolean;
  readonly inherited: boolean;
  readonly own: Sent;
  readonly other: boolean;
};

const gatedBySafety = async (
  root: string,
  kept: Bun.Subprocess[],
): Promise<Gated> => {
  const running = await daemonOn(`${root}/u`, await programIn(root), kept);
  const home = await homeOf(running);
  const outer = await builderUnder(running, home);
  const inner = await builderUnder(running, outer.id);
  const made = (tendy: string, file: string): Promise<boolean> =>
    exists(`${running.under}/work/${tendy}/${file}`);
  await turn(running, outer.id, "run `touch before`");
  const written = await rpc(running, "settings.write", running.app, {
    tendy: home,
    id: "gate.safety",
    path: [],
    value: "yolo",
    typed: "let every call through",
  });
  await turn(running, outer.id, "run `touch after`");
  await turn(running, inner.id, "run `touch inherited`");
  const own = await rpc(running, "settings.write", running.app, {
    tendy: inner.id,
    id: "gate.safety",
    path: [],
    value: "reviewing",
  });
  await turn(running, inner.id, "run `touch other`");
  const seen = {
    before: await made(outer.id, "before"),
    written,
    after: await made(outer.id, "after"),
    inherited: await made(inner.id, "inherited"),
    own,
    other: await made(inner.id, "other"),
  };
  await stopped(running);
  return seen;
};

type Kept = {
  readonly garden: string;
  readonly written: Sent;
  readonly listed: Sent;
};

const keptAcrossRestart = async (
  root: string,
  kept: Bun.Subprocess[],
): Promise<Kept> => {
  const under = `${root}/u`;
  const program = await programIn(root);
  const before = await daemonOn(under, program, kept);
  const garden = await builderUnder(before, await homeOf(before));
  const written = await rpc(before, "settings.write", before.app, {
    tendy: garden.id,
    id: "gate.safety",
    path: [],
    value: "yolo",
    typed: "let every call through",
  });
  await stopped(before);
  const after = await daemonOn(under, program, kept);
  const listed = await rpc(after, "tendies.settings", after.app, {
    tendy: garden.id,
  });
  await stopped(after);
  return { garden: garden.id, written, listed };
};

describe("the tracer: settings and mail, wired into a real daemon", () => {
  const roots: string[] = [];
  const kept: Bun.Subprocess[] = [];
  let mailed: Mailed;
  let gated: Gated;
  let held: Kept;

  beforeAll(async () => {
    const root = async (name: string): Promise<string> => {
      const made = await mkdtemp(`${tmpdir()}/tend-${name}-`);
      roots.push(made);
      return made;
    };
    try {
      mailed = await mailedAfterRestart(await root("mail"), kept);
      gated = await gatedBySafety(await root("safety"), kept);
      held = await keptAcrossRestart(await root("settings"), kept);
    } finally {
      kept.forEach((one) => one.kill("SIGKILL"));
    }
  }, 90_000);

  afterAll(async () => {
    await Promise.all(
      roots.map((root) => rm(root, { recursive: true, force: true })),
    );
  });

  test("a Builder mails a Builder that has had no run since the restart: it is launched again, resuming its conversation, and hears the mail once, as mail from the first", () => {
    const heard = `Mail from ${mailed.firstName}, another Tendy in Home; if you will not do what it asks, tell ${mailed.firstName} so with \`messages.mail\`:\n\nthe shelf is ready`;
    expect(mailed.sent).toEqual({
      status: 200,
      body: { kind: "done", done: { mailed: mailed.second } },
    });
    expect(
      mailed.rows.filter((row) => row.kind !== "thinking").slice(-2),
    ).toEqual([
      {
        kind: "mail",
        from: { kind: "tendy", tendy: TendyId.spelled(mailed.first) },
        words: "the shelf is ready",
        about: { kind: "nothing" },
      },
      { kind: "agent", words: `I heard: ${heard}`, ended: { kind: "whole" } },
    ]);
    expect(mailed.rows.filter((row) => row.kind === "mail")).toHaveLength(1);
    expect([mailed.launches.length, mailed.launches[1]]).toEqual([
      2,
      mailed.launches[0],
    ]);
  });

  test("a program's own command the supervising toolkit rules nothing on is refused; once the person sets Home's gate.safety to yolo it runs, for a Builder under Home and one under that Builder; reviewing chosen in the inner Builder's own garden refuses it again", () => {
    expect([
      gated.before,
      gated.written.body,
      gated.after,
      gated.inherited,
      gated.own.body,
      gated.other,
    ]).toEqual([
      false,
      { kind: "done", done: { written: "gate.safety" } },
      true,
      true,
      { kind: "done", done: { written: "gate.safety" } },
      false,
    ]);
  });

  test("a choice written through settings.write is listed by tendies.settings, chosen in that garden, after the daemon is stopped and started again; a setting only Home holds is not listed there", () => {
    expect(held.written.body).toEqual({
      kind: "done",
      done: { written: "gate.safety" },
    });
    const body = held.listed.body as readonly {
      readonly setting: { readonly id: string };
    }[];
    expect([held.listed.status, body.slice(0, 2) as unknown]).toEqual([
      200,
      [
        {
          setting: {
            id: "gate.safety",
            path: [],
            label: "Safety",
            value: "yolo",
            control: {
              kind: "gate",
              options: [
                { value: "reviewing", words: "Reviews each call" },
                { value: "yolo", words: "Lets every call through" },
              ],
            },
          },
          heading: "Tend",
          job: tendJobListed("safety"),
          chosen: true,
          from: { kind: "chosen", at: held.garden },
          above: { kind: "chosen", at: expect.any(String) },
          critical: {
            why: "it is the fence every call of a Tendy passes",
            runs: "never",
          },
          passes: null,
          aboveValue: "reviewing",
          default: "reviewing",
          items: null,
        },
        {
          setting: {
            id: "automations",
            path: [],
            label: "Automations",
            value: "on",
            control: {
              kind: "select",
              options: [
                { value: "off", words: "Off" },
                { value: "on", words: "On" },
              ],
            },
          },
          heading: "Tend",
          job: tendJobListed("gardens"),
          chosen: false,
          from: { kind: "default" },
          above: { kind: "default" },
          critical: {
            why: "it starts work on a clock and hands pull requests on to be fixed",
            runs: "never",
          },
          passes: null,
          aboveValue: "on",
          default: "on",
          items: null,
        },
      ],
    ]);
    expect(body.map((one) => one.setting.id)).toEqual([
      "gate.safety",
      "automations",
      "repository",
      "rebuildable.folders",
      "rebuildable.freeUnder",
      "programs",
      "models.ladders",
      "models.banned",
      "models.defaults",
      "models.matches",
      "models.spent",
      "roles.carry",
      "roles.board",
      "first-run",
      "snooze.role",
      "snooze.atOnce",
    ]);
  });
});
