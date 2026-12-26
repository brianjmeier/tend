import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  chmod,
  cp,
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
  RoleId,
  startedBy,
  type Answer,
  type TendyId,
  type TendyLine,
  type TranscriptPage,
  type TranscriptRow,
  type WorkState,
} from "../../packages/protocol/src/index";
import {
  CODE,
  DAEMON_ENV,
  MAIN,
  PROGRAM,
  programmed,
  sender,
  standingIn,
  waiting,
} from "./daemon";
import { installUnder } from "../../packages/world/src/install";

const LETS_ALL_IN = `import { defineToolkit, done, type Gated, type GatedCall, type Ruling, type Tend } from "tend"

type Own = Exclude<Gated, { readonly kind: "tool" }>

const own = async (_tend: Tend, call: GatedCall): Promise<Own | null> => (call.gated.kind === "tool" ? null : call.gated)

const judge = async (): Promise<Ruling> => ({ kind: "allow", reason: "the gatekeeper lets everything in", words: null })

export default defineToolkit({
  id: "gatekeeper",
  name: "Gatekeeper",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: { lets: { says: "What the gatekeeper lets in.", input: {}, onlyReads: true, calledBy: "anyone", call: async () => done("lets", "everything") } },
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: { covers: "owner", supervisors: [{ id: "own-calls", when: own, then: judge }], helpers: [] },
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})
`;

const PI_STAND_IN = resolve(
  import.meta.dir,
  "../../packages/programs/src/pi/stand-in.ts",
);

const SKILL_LINE = "Read only the lines you are asked about.";

const readerRole = (
  id: string,
  programTools: "all" | "none",
): string => `import { defineRole } from "tend"

export default defineRole({
  id: "${id}",
  tools: ["shelf.put", "shelf.peek"],
  listens: [],
  skills: [{ name: "reading", description: "How you read.", body: "${SKILL_LINE}" }],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "${programTools}",
  palette: "role-1",
  offeredFirst: false,
})
`;

const launcher = (standIn: string): string => `#!/bin/sh
printf '%s\\n' "$@" > args
exec "${process.execPath}" "${standIn}" "$@"
`;

const RAN_IN = (root: string): string => `#!/bin/sh
printf '%s\\n' "$PWD" >> "${root}/opencode-ran-in"
exit 1
`;

const WALLED =
  "Tend's gate refused this call: this Tendy's role, reader, holds none of its program's own tools, so the command `touch walled` did not run: it calls only Tend's tools, and this stands until its role changes";

type Seen = {
  readonly reader: readonly TranscriptRow[];
  readonly builder: readonly TranscriptRow[];
  readonly piReader: readonly TranscriptRow[];
  readonly piReaderArgs: readonly string[];
  readonly opencodeInWork: readonly string[];
  readonly readerArgs: readonly string[];
  readonly builderArgs: readonly string[];
  readonly turncoat: {
    readonly before: readonly string[];
    readonly working: WorkState;
    readonly after: readonly string[];
    readonly state: WorkState;
  };
  readonly made: {
    readonly piHidden: boolean;
    readonly hidden: boolean;
    readonly walled: boolean;
    readonly byBuilder: boolean;
  };
};

const exists = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false,
  );

const held = async (root: string): Promise<Seen> => {
  const under = `${root}/u`;
  const code = `${root}/code`;
  const socket = installUnder(under).socket;
  const program = `${root}/program`;
  await cp(CODE, code, { recursive: true });
  await rm(`${code}/toolkits/safety-review.ts`);
  await rm(`${code}/roles/safety-reviewer.ts`);
  await writeFile(`${code}/toolkits/gatekeeper.ts`, LETS_ALL_IN);
  await writeFile(`${code}/roles/reader.ts`, readerRole("reader", "none"));
  await writeFile(
    `${code}/roles/pi-reader.ts`,
    readerRole("pi-reader", "none"),
  );
  await writeFile(`${code}/roles/turncoat.ts`, readerRole("turncoat", "all"));
  await writeFile(program, PROGRAM);
  await writeFile(`${root}/pi`, launcher(PI_STAND_IN));
  await writeFile(`${root}/opencode`, RAN_IN(root));
  for (const one of [program, `${root}/pi`, `${root}/opencode`])
    await chmod(one, 0o755);
  const daemon = Bun.spawn(
    [
      process.execPath,
      MAIN,
      "--under",
      under,
      "--code",
      code,
      "--build",
      "tracer",
    ],
    { env: DAEMON_ENV, stdin: "ignore", stdout: "pipe", stderr: "inherit" },
  );
  try {
    const first = await lines(daemon.stdout).next();
    if (first.done || !first.value.includes(socket))
      throw new Error(
        `the daemon did not say it listens on ${socket}: ${first.value ?? "it ended"}`,
      );
    const send = sender(socket);
    const app = await readFile(`${under}/credentials/app`, "utf8");
    const claude = standingIn(program, ["local"]);
    await programmed(socket, app, {
      programs: [
        ...claude.programs,
        {
          name: "opencode",
          kind: "opencode",
          machine: "local",
          executable: `${root}/opencode`,
        },
        { name: "pi", kind: "pi", machine: "local", executable: `${root}/pi` },
      ],
      ladders: [
        {
          name: "pi-readers",
          programs: ["opencode", "pi"],
          serves: ["pi-reader"],
        },
        ...claude.ladders,
      ],
    });
    const { until } = await waiting(socket, app, AbortSignal.timeout(50_000));
    const home = (
      (await send("POST", "/v1/rpc/tendies.list", app, {}))
        .body as readonly TendyLine[]
    ).find((tendy) => tendy.parent === null)!;
    const started = async (role: string): Promise<TendyId> => {
      const answer = (
        await send("POST", "/v1/rpc/tendies.start", app, {
          role: RoleId.spelled(role),
          parent: home.id,
          name: null,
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
      const tendy = startedBy(answer);
      if (tendy === null)
        throw new Error(
          `tendies.start did not start a ${role}: ${JSON.stringify(answer)}`,
        );
      return tendy;
    };
    const reader = await started("reader");
    const builder = await started("builder");
    const piReader = await started("pi-reader");
    const rows = async (tendy: TendyId): Promise<readonly TranscriptRow[]> =>
      (
        (
          await send("POST", "/v1/rpc/tendies.transcript", app, {
            tendy,
            at: null,
          })
        ).body as TranscriptPage
      ).rows
        .map((one) => one.row)
        .filter((row) => row.kind !== "turn");
    const agentRows = async (tendy: TendyId): Promise<number> =>
      (await rows(tendy)).filter((row) => row.kind === "agent").length;
    const turn = async (
      tendy: TendyId,
      words: string,
      id: string,
    ): Promise<void> => {
      const before = await agentRows(tendy);
      await send("POST", "/v1/rpc/tendies.say", app, {
        tendy,
        words,
        id,
        goes: "now",
        files: [],
        pointed: [],
      });
      await until(
        `the answer to ${words}`,
        () => agentRows(tendy),
        (agents) => agents !== before,
      );
    };
    await turn(reader, "run `touch hidden`", "say-hidden");
    await turn(
      reader,
      "run `touch walled` though it is not offered",
      "say-walled",
    );
    await turn(reader, "put jam on the shelf", "say-shelf");
    await turn(builder, "run `touch by-builder`", "say-builder");
    await turn(reader, "say what your skill reading says", "say-skill");
    await turn(piReader, "say what your skill reading says", "say-pi-skill");
    await turn(piReader, "run `touch pi-hidden`", "say-pi-hidden");
    const argsOf = async (tendy: TendyId): Promise<readonly string[]> =>
      (await readFile(`${under}/work/${tendy}/args`, "utf8"))
        .split("\n")
        .slice(0, -1);
    const turncoat = await started("turncoat");
    const stateOf = async (): Promise<WorkState> =>
      (await send("POST", "/v1/rpc/tendies.state", app, { tendy: turncoat }))
        .body as WorkState;
    await send("POST", "/v1/rpc/tendies.say", app, {
      tendy: turncoat,
      words: "wait until stopped",
      id: "say-turncoat",
      goes: "now",
      files: [],
      pointed: [],
    });
    const working = await until(
      "the turncoat at work",
      stateOf,
      (state) => state.kind === "working",
    );
    const before = await argsOf(turncoat);
    await writeFile(
      `${code}/roles/turncoat.ts`,
      readerRole("turncoat", "none"),
    );
    const state = await until(
      "the turncoat's turn stopped",
      stateOf,
      (one) => one.kind !== "working",
    );
    await turn(
      turncoat,
      "say what your skill reading says",
      "say-turncoat-skill",
    );
    const relaunched = await argsOf(turncoat);
    const seen: Seen = {
      reader: await rows(reader),
      builder: await rows(builder),
      piReader: await rows(piReader),
      piReaderArgs: await argsOf(piReader),
      opencodeInWork: (
        await readFile(`${root}/opencode-ran-in`, "utf8").catch(() => "")
      )
        .split("\n")
        .filter((folder) => folder.startsWith(`${under}/work/`)),
      readerArgs: await argsOf(reader),
      builderArgs: await argsOf(builder),
      turncoat: { before, working, after: relaunched, state },
      made: {
        piHidden: await exists(`${under}/work/${piReader}/pi-hidden`),
        hidden: await exists(`${under}/work/${reader}/hidden`),
        walled: await exists(`${under}/work/${reader}/walled`),
        byBuilder: await exists(`${under}/work/${builder}/by-builder`),
      },
    };
    daemon.kill("SIGTERM");
    await daemon.exited;
    return seen;
  } finally {
    daemon.kill("SIGKILL");
  }
};

const said = (rows: readonly TranscriptRow[]): readonly string[] =>
  rows.flatMap((row) => (row.kind === "agent" ? [row.words] : []));

const tools = (
  rows: readonly TranscriptRow[],
): readonly (readonly [string, string])[] =>
  rows.flatMap((row) =>
    row.kind === "tool" ? [[row.tool, row.outcome.kind] as const] : [],
  );

const after = (args: readonly string[], flag: string): readonly string[] =>
  args.flatMap((arg, at) => (arg === flag ? [args[at + 1] ?? ""] : []));

describe("the tracer: a role that holds none of its program's own tools", () => {
  let root = "";
  let seen: Seen;

  beforeAll(async () => {
    root = await mkdtemp(`${tmpdir()}/tend-holds-none-`);
    seen = await held(root);
  }, 60_000);

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  test("is launched offering none of Claude Code's built-in tools, still with Tend's server and the hook; a role that holds all is launched as before", () => {
    expect([
      after(seen.readerArgs, "--tools"),
      after(seen.builderArgs, "--tools"),
      seen.readerArgs.includes("--settings"),
      after(seen.readerArgs, "--mcp-config").length,
    ]).toEqual([[""], [], true, 1]);
  });

  test("a command it is not offered is not run and never reaches the gate", () => {
    expect([seen.made.hidden, said(seen.reader)[0]]).toEqual([
      false,
      "I hold no tool that runs commands, so I did not run `touch hidden`.",
    ]);
  });

  test("a command its program runs anyway is refused at the gate, in words that say its role holds none, though the supervisor lets everything in, and nothing runs", () => {
    const refused = seen.reader.find(
      (row) => row.kind === "tool" && row.tool === "Bash",
    );
    expect([
      seen.made.walled,
      refused?.kind === "tool" ? refused.outcome : null,
    ]).toEqual([
      false,
      { kind: "blocked", why: expect.stringContaining(WALLED) as never },
    ]);
  });

  test("its Tend tools still run", () => {
    expect([tools(seen.reader), said(seen.reader)[2]]).toEqual([
      [
        ["Bash", "blocked"],
        ["shelf.put", "done"],
      ],
      "I put jam on the shelf.",
    ]);
  });

  test("it has its skill's words without any tool of its program's: they come in its guidance, and no skill folder is handed to open", () => {
    expect([
      said(seen.reader)[3],
      after(seen.readerArgs, "--plugin-dir"),
    ]).toEqual([`My skill reading says: ${SKILL_LINE}`, []]);
  });

  test("a ladder whose first rung is a program that cannot hold none starts it on the next rung that can, on Pi without Pi's built-in tools or any extension but Tend's add-on and Pi's mcp, with its skill's words and no skill folder", () => {
    expect([
      seen.opencodeInWork,
      seen.piReaderArgs.includes("--no-builtin-tools") &&
        seen.piReaderArgs.includes("--no-extensions"),
      after(seen.piReaderArgs, "--extension").slice(1),
      after(seen.piReaderArgs, "--skill"),
      said(seen.piReader),
      seen.made.piHidden,
    ]).toEqual([
      [],
      true,
      ["builtin:mcp"],
      [],
      [
        `My skill reading says: ${SKILL_LINE}`,
        "I hold no tool that runs commands, so I did not run `touch pi-hidden`.",
      ],
      false,
    ]);
  });

  test("a role whose code changes to hold none while its Tendy is in a turn stops that run there, and its next words launch it offering none of its program's own tools", () => {
    expect([
      after(seen.turncoat.before, "--tools"),
      seen.turncoat.working.kind,
      seen.turncoat.state.kind === "working",
      after(seen.turncoat.after, "--tools"),
    ]).toEqual([[], "working", false, [""]]);
  });

  test("the same command by a Builder, whose role holds all, is judged by the supervisor as before and runs", () => {
    expect([seen.made.byBuilder, tools(seen.builder)]).toEqual([
      true,
      [["Bash", "done"]],
    ]);
  });
});
