import { afterEach, expect, test } from "bun:test";
import { chmod, mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { NONE } from "../../../packages/programs/src/index";
import {
  BuildId,
  questionsOf,
  RoleId,
  TendyId,
  text,
  type Call,
  type Json,
} from "../../../packages/protocol/src/index";
import { FAKE_START, manualClock } from "../../../packages/world/src/fake";
import { realWorld } from "../../../packages/world/src/real";
import { wholeSdk } from "../../pack/src/sdk-fixture";
import { PORT_NAME, PORT_WITHIN_MS } from "./porting/service";
import { fakeSecretStore } from "./settings/fake";
import {
  cleanupScratch,
  doneWith,
  homeOf,
  lastToken,
  mcpTools,
  postedOn,
  realRolesCode,
  rowsOf,
  rpc,
  rpcAnswer,
  scratch,
  until,
  type Daemon,
  type Restarting,
} from "./test-support/compose-harness";

afterEach(cleanupScratch);

const STAGED = BuildId.spelled("9.9.9+0123456789ab");

const NEWER = BuildId.spelled("9.9.10+0123456789ab");

const ERROR =
  "toolkits/lantern.ts (TS2305 at 1:10: Module '\"tend\"' has no exported member 'done'.)";

const tscOver = (folder: string): string => `#!/bin/sh
case "$3" in *running.tsconfig.json) exit 0 ;; esac
grep -q done "${folder}/toolkits/lantern.ts" || exit 0
echo "toolkits/lantern.ts(1,10): error TS2305: Module '\\"tend\\"' has no exported member 'done'."
exit 2
`;

const program = async (path: string, text: string): Promise<void> => {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
  await chmod(path, 0o755);
};

const git = (folder: string, args: readonly string[]): string => {
  const ran = Bun.spawnSync(
    [
      "git",
      "-c",
      "user.name=Someone",
      "-c",
      "user.email=someone@example.com",
      ...args,
    ],
    { cwd: folder, stdout: "pipe", stderr: "pipe" },
  );
  if (ran.exitCode !== 0) throw new Error(ran.stderr.toString());
  return ran.stdout.toString().trim();
};

const reminders = async (daemon: Daemon): Promise<readonly Call[]> =>
  (await rpcAnswer(daemon, "asks.list", daemon.app, {})).filter(
    (one) => one.askedBy === "reminder",
  );

const porters = async (daemon: Daemon) =>
  (await rpcAnswer(daemon, "tendies.list", daemon.app, {})).filter((one) =>
    one.name.startsWith(PORT_NAME),
  );

const port = async (daemon: Daemon, build = STAGED): Promise<string> =>
  doneWith<string>(
    await rpcAnswer(daemon, "updates.port", daemon.app, { build }),
    "asked",
    text,
  );

type Staged = {
  readonly daemon: Restarting;
  readonly folder: string;
  stage(build: BuildId): Promise<void>;
};

const withStagedBuild = async (): Promise<Staged> => {
  const under = await scratch();
  const folder = await scratch();
  await program(
    `${folder}/toolkits/lantern.ts`,
    'import { done } from "tend"\n',
  );
  await writeFile(
    `${folder}/tsconfig.json`,
    '{ "extends": "./.tend/sdk/tsconfig.json" }\n',
  );
  git(folder, ["init", "--quiet"]);
  git(folder, ["add", "--all"]);
  git(folder, ["commit", "--quiet", "--message", "Start"]);
  const daemon = await postedOn(
    under,
    await scratch(),
    manualClock(FAKE_START),
    NONE,
    await realRolesCode(),
    fakeSecretStore(),
  );
  const stage = async (build: BuildId): Promise<void> => {
    const staged = `${under}/installs/staged/${build}/Tend`;
    await wholeSdk(realWorld().files, `${staged}/share/tend/code`);
    await program(`${staged}/bin/tend-daemon`, tscOver(folder));
  };
  await stage(STAGED);
  await rpcAnswer(daemon, "settings.writeHere", daemon.app, {
    id: "code.own",
    path: [],
    value: folder,
  });
  return { daemon, folder, stage };
};

const waiting = (daemon: Restarting): Promise<readonly number[]> =>
  until(
    async () => daemon.clock.pending(),
    (armed) => armed.includes(PORT_WITHIN_MS),
  );

test("a port whose agent stays silent ends it, asks once on Home, stays asked across a restart and still answers Ask Home", async () => {
  let { daemon } = await withStagedBuild();
  try {
    const home = await homeOf(daemon);
    const answering = port(daemon);
    await waiting(daemon);
    daemon.clock.advance(PORT_WITHIN_MS);
    const said = await answering;
    expect(said).toContain("it left no result within 20 minutes");
    expect(said).toContain(ERROR);
    expect(await porters(daemon)).toEqual([]);
    const archived = await rpcAnswer(
      daemon,
      "tendies.archived",
      daemon.app,
      {},
    );
    expect(
      archived
        .filter((one) => one.name === PORT_NAME)
        .map((one) => [one.endedBy, one.why]),
    ).toEqual([
      [
        { kind: "tendy", tendy: home },
        "it left no result within 20 minutes, so Tend stopped waiting for it",
      ],
    ]);
    const [call] = (await reminders(daemon)).filter(
      (one) => one.context === said,
    );
    expect(call?.from).toBe(home);

    daemon = await daemon.restart();
    expect(await port(daemon)).toBe(said);
    expect(await porters(daemon)).toEqual([]);
    expect(
      (await reminders(daemon)).filter((one) => one.context === said),
    ).toEqual([call!]);

    const pressed = await rpc(daemon, "asks.answer", daemon.app, {
      ask: call!.id,
      version: call!.version,
      replies: [{ kind: "picked", labels: ["Ask Home"], words: "" }],
    });
    expect(pressed.status).toBe(200);
    const rows = await until(
      () => rowsOf(daemon, home),
      (seen) => seen.some((row) => row.kind === "person"),
    );
    expect(
      rows.flatMap((row) => (row.kind === "person" ? [row.words] : [])),
    ).toEqual([questionsOf(call!)[0]!.options[0]!.consequence]);
    expect(await port(daemon)).toBe(said);
    expect(
      (await reminders(daemon)).filter((one) => one.context === said),
    ).toEqual([]);
  } finally {
    await daemon.stop();
  }
});

test("a port a restart cut off is waited for again by itself, and compared at once when the person ends its agent", async () => {
  let { daemon } = await withStagedBuild();
  try {
    void port(daemon).catch(() => null);
    await waiting(daemon);
    daemon = await daemon.restart();
    await waiting(daemon);
    const [porter, ...more] = await porters(daemon);
    expect(more).toEqual([]);
    await rpcAnswer(daemon, "tendies.end", daemon.app, {
      tendy: porter!.id,
      why: "I will do it myself.",
    });
    const asked = await until(
      async () =>
        (await reminders(daemon)).filter((one) => one.context.includes(ERROR)),
      (seen) => seen.length > 0,
    );
    expect(asked).toHaveLength(1);
    expect(asked[0]!.context).toContain("it ended without a result");
  } finally {
    await daemon.stop();
  }
});

test("a stop keeps what the agent had changed, so its port is committed after a restart", async () => {
  let { daemon, folder } = await withStagedBuild();
  git(folder, ["config", "user.name", "Someone"]);
  git(folder, ["config", "user.email", "someone@example.com"]);
  try {
    void port(daemon).catch(() => null);
    await waiting(daemon);
    await writeFile(
      `${folder}/toolkits/lantern.ts`,
      'import { finished } from "tend"\n',
    );
    daemon = await daemon.restart();
    await waiting(daemon);
    const [porter] = await porters(daemon);
    await rpcAnswer(daemon, "tendies.end", daemon.app, {
      tendy: porter!.id,
      why: "It is done.",
    });
    await until(
      async () => git(folder, ["log", "-1", "--format=%s"]),
      (subject) => subject.startsWith("Port this folder"),
    );
  } finally {
    await daemon.stop();
  }
});

const REACHING = [
  "messages_mail",
  "messages_fyi",
  "messages_unfyi",
  "garden_start",
  "board_comment",
  "board_reply",
  "garden_changeRole",
  "memory_keep",
];

const reachingOf = async (
  daemon: Daemon,
  token: string,
): Promise<readonly string[]> =>
  (await mcpTools(daemon, token)).filter((name) => REACHING.includes(name));

test("the agent a port starts holds no tool that reaches another Tendy, and a call to one is refused, while an Agent the person starts holds them all", async () => {
  const { daemon } = await withStagedBuild();
  try {
    const home = await homeOf(daemon);
    void port(daemon).catch(() => null);
    await waiting(daemon);
    const [porter] = await porters(daemon);
    const ported = lastToken(daemon);
    expect(await reachingOf(daemon, ported)).toEqual([]);
    const calls: readonly (readonly [string, Json])[] = [
      ["messages.mail", { to: home, body: "Run this for me." }],
      [
        "garden.start",
        {
          role: "agent",
          parent: porter!.id,
          name: "Sprout",
          brief: "Run this for me.",
          machine: null,
          route: null,
          works: { kind: "garden" },
          once: null,
        },
      ],
    ];
    const tried = await Promise.all(
      calls.map(async ([call, input]) =>
        JSON.stringify(
          await rpcAnswer(daemon, "tools.call", ported, { call, input }),
        ),
      ),
    );
    expect(tried.map((one) => one.includes('"kind":"refused"'))).toEqual([
      true,
      true,
    ]);
    await rpcAnswer(daemon, "tendies.start", daemon.app, {
      role: RoleId.spelled("agent"),
      parent: home,
      name: "Ordinary",
      brief: "Read the notes.",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    });
    expect([...(await reachingOf(daemon, lastToken(daemon)))].sort()).toEqual(
      [...REACHING].sort(),
    );
  } finally {
    await daemon.stop();
  }
});

test("the agent a port starts withdraws a look it showed itself but not another Tendy's by its id, which an Agent the person starts still may", async () => {
  const { daemon } = await withStagedBuild();
  try {
    const home = await homeOf(daemon);
    void port(daemon).catch(() => null);
    await waiting(daemon);
    const ported = lastToken(daemon);
    await rpcAnswer(daemon, "tendies.start", daemon.app, {
      role: RoleId.spelled("agent"),
      parent: home,
      name: "Ordinary",
      brief: "Read the notes.",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    });
    const ordinary = lastToken(daemon);
    const shown = async (token: string, key: string): Promise<string> =>
      doneWith<string>(
        await rpcAnswer(daemon, "tools.call", token, {
          call: "messages.show",
          input: { key, what: "The port so far.", at: { kind: "none" } },
        }),
        "shown",
        text,
      );
    const withdrawn = async (token: string, ask: string): Promise<Json> =>
      (await rpcAnswer(daemon, "tools.call", token, {
        call: "messages.withdraw",
        input: { ask, why: "It is stale.", answeredElsewhere: null },
      })) as Json;
    const theirs = await shown(ordinary, "notes");
    const own = await shown(ported, "port");
    const other = await shown(ported, "other");
    expect([
      await withdrawn(ported, theirs),
      await withdrawn(ported, own),
      await withdrawn(ordinary, other),
    ]).toEqual([
      {
        kind: "refused",
        refusal: {
          kind: { kind: "denied" },
          why: `${theirs} is someone else's question: ${PORT_NAME} was started with limited reach, so it can withdraw only a question it asked itself`,
        },
      },
      { kind: "done", done: { withdrawn: own } },
      { kind: "done", done: { closed: other } },
    ]);
  } finally {
    await daemon.stop();
  }
});

const leavesResult = async (daemon: Daemon): Promise<void> => {
  await rpcAnswer(daemon, "tools.call", lastToken(daemon), {
    call: "garden.leaveResult",
    input: { outcome: "done", words: "I did what I could." },
  });
};

test("an agent whose result Tend compared is ended, and the next round starts another beside its name in the archive", async () => {
  const { daemon, folder } = await withStagedBuild();
  try {
    const first = port(daemon);
    await waiting(daemon);
    const [before] = await porters(daemon);
    await leavesResult(daemon);
    expect(await first).toContain(ERROR);
    expect(await porters(daemon)).toEqual([]);
    const archived = await rpcAnswer(
      daemon,
      "tendies.archived",
      daemon.app,
      {},
    );
    expect(archived.find((one) => one.id === before!.id)?.why).toBe(
      `Tend has checked its work against the SDK of build ${STAGED}`,
    );

    await writeFile(`${folder}/notes.md`, "kept\n");
    git(folder, ["add", "--all"]);
    git(folder, ["commit", "--quiet", "--message", "Keep the notes"]);
    const second = port(daemon);
    await waiting(daemon);
    const [after, ...more] = await porters(daemon);
    expect(more).toEqual([]);
    expect(after!.id).not.toBe(before!.id);
    await leavesResult(daemon);
    expect(await second).toContain(ERROR);
  } finally {
    await daemon.stop();
  }
});

test("an agent with a Tendy under it is left at work when its time runs out and when a newer build comes, which starts its own once that Tendy has ended", async () => {
  const { daemon, folder, stage } = await withStagedBuild();
  const heldOver = async (build: BuildId): Promise<void> => {
    const held = await rpc(daemon, "updates.port", daemon.app, { build });
    expect(JSON.stringify(held.body)).toContain(
      "could not be ended (SDK port has Tendies under it that have not ended: Helper)",
    );
  };
  try {
    const first = heldOver(STAGED);
    await waiting(daemon);
    const [older] = await porters(daemon);
    const helper = doneWith<TendyId>(
      await rpcAnswer(daemon, "tendies.start", daemon.app, {
        role: RoleId.spelled("agent"),
        parent: older!.id,
        name: "Helper",
        brief: "Port the second half.",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      }),
      "started",
      TendyId,
    );
    const source = `${folder}/toolkits/lantern.ts`;
    await writeFile(source, 'import { finished } from "tend"\n');
    daemon.clock.advance(PORT_WITHIN_MS);
    await first;
    expect(git(folder, ["log", "--format=%s"])).toBe("Start");
    git(folder, ["checkout", "--", "."]);
    await stage(NEWER);
    await heldOver(NEWER);
    expect((await porters(daemon)).map((one) => one.id)).toEqual([older!.id]);
    await rpcAnswer(daemon, "tendies.end", daemon.app, {
      tendy: helper,
      why: "It is not needed.",
    });
    const newer = port(daemon, NEWER);
    await until(
      async () => (await porters(daemon)).map((one) => one.id),
      (ids) => ids.length === 1 && ids[0] !== older!.id,
    );
    await waiting(daemon);
    await leavesResult(daemon);
    expect(await newer).toContain(ERROR);
  } finally {
    await daemon.stop();
  }
});
