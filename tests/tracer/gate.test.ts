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

import { lines } from "../../packages/programs/src/lines";
import {
  RoleId,
  startedBy,
  type Answer,
  type TendyLine,
  type TranscriptPage,
  type TranscriptRow,
  SayId,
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

const WHOLE = { kind: "whole" } as const;
const thought = (asked: string) =>
  ({
    kind: "thinking",
    words: `Reading what was asked: ${asked}`,
    cut: WHOLE,
  }) as const;
const ran = (command: string) =>
  ({
    kind: "said",
    input: { command, description: "Run what the person asked" },
  }) as const;
const REFUSED =
  "Tend's gate refused this call: gatekeeper refused it: the gatekeeper keeps kept-out out\n\nThe person did not refuse this call: they have been asked whether to let it run. Do not make it again, or a variant of it, until you are told their answer; go on with your other work meanwhile.\n\nNote: refusal 1 since the person last spoke.";

const GATEKEEPER = `import { defineToolkit, done, type Gated, type GatedCall, type Ruling, type Tend } from "tend"

type Own = Exclude<Gated, { readonly kind: "tool" }>

const own = async (_tend: Tend, call: GatedCall): Promise<Own | null> => (call.gated.kind === "tool" ? null : call.gated)

const judge = async (_tend: Tend, _call: GatedCall, gated: Own): Promise<Ruling> => {
  if (gated.kind === "program") return { kind: "refuse", reason: \`the hook judged \${gated.tool}, which Tend judges already\`, stands: "until the person speaks" }
  if (gated.line.includes("kept-out")) return { kind: "refuse", reason: "the gatekeeper keeps kept-out out", stands: "until the person speaks" }
  return { kind: "allow", reason: "the gatekeeper lets it in", words: null }
}

export default defineToolkit({
  id: "gatekeeper",
  name: "Gatekeeper",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: { lets: { says: "What the gatekeeper lets in.", input: {}, onlyReads: true, calledBy: "anyone", call: async () => done("lets", "all but kept-out") } },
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

type Seen = {
  readonly rows: readonly TranscriptRow[];
  readonly letIn: boolean;
  readonly keptOut: boolean;
};

const exists = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false,
  );

const gated = async (root: string): Promise<Seen> => {
  const under = `${root}/u`;
  const code = `${root}/code`;
  const socket = installUnder(under).socket;
  const program = `${root}/program`;
  await cp(CODE, code, { recursive: true });
  await rm(`${code}/toolkits/safety-review.ts`);
  await rm(`${code}/roles/safety-reviewer.ts`);
  await writeFile(`${code}/toolkits/gatekeeper.ts`, GATEKEEPER);
  await writeFile(program, PROGRAM);
  await chmod(program, 0o755);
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
    await programmed(socket, app, standingIn(program, ["local"]));
    const { until } = await waiting(socket, app, AbortSignal.timeout(50_000));
    const home = (
      (await send("POST", "/v1/rpc/tendies.list", app, {}))
        .body as readonly TendyLine[]
    ).find((tendy) => tendy.parent === null)!;
    const answer = (
      await send("POST", "/v1/rpc/tendies.start", app, {
        role: RoleId.spelled("builder"),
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
    const builder = startedBy(answer);
    if (builder === null)
      throw new Error(
        `tendies.start did not start a Builder: ${JSON.stringify(answer)}`,
      );

    const rows = async (): Promise<readonly TranscriptRow[]> =>
      (
        (
          await send("POST", "/v1/rpc/tendies.transcript", app, {
            tendy: builder,
            at: null,
          })
        ).body as TranscriptPage
      ).rows
        .map((one) => one.row)
        .filter((row) => row.kind !== "turn");
    const agentRows = async (): Promise<number> =>
      (await rows()).filter((row) => row.kind === "agent").length;
    const turn = async (words: string, id: string): Promise<void> => {
      const before = await agentRows();
      await send("POST", "/v1/rpc/tendies.say", app, {
        tendy: builder,
        words,
        id,
        goes: "now",
        files: [],
        pointed: [],
      });
      await until(
        `the answer to ${words}`,
        agentRows,
        (agents) => agents !== before,
      );
    };
    await turn("run `touch let-in`", "say-let-in");
    await turn("run `touch kept-out`", "say-kept-out");
    await turn("put jam on the shelf", "say-shelf");
    await turn("run `false`", "say-false");
    const work = `${under}/work/${builder}`;
    const seen = {
      rows: await rows(),
      letIn: await exists(`${work}/let-in`),
      keptOut: await exists(`${work}/kept-out`),
    };
    daemon.kill("SIGTERM");
    await daemon.exited;
    return seen;
  } finally {
    daemon.kill("SIGKILL");
  }
};

describe("the tracer: the program's own commands wait on Tend's gate through its hook", () => {
  let root = "";
  let seen: Seen;

  beforeAll(async () => {
    root = await mkdtemp(`${tmpdir()}/tend-gate-`);
    seen = await gated(root);
  }, 60_000);

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  test("a command the gatekeeper allows runs", () => {
    expect(seen.letIn).toBe(true);
    expect(seen.rows.slice(0, 4)).toEqual([
      {
        kind: "person",
        words: "run `touch let-in`",
        id: SayId.spelled("say-let-in"),
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      thought("run `touch let-in`"),
      {
        kind: "tool",
        tool: "Bash",
        called: {
          kind: "program",
          does: "shell",
          title: "Bash",
          gist: "touch let-in",
          served: null,
        },
        input: ran("touch let-in"),
        output: "",
        outcome: { kind: "done" },
        cut: WHOLE,
        edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
      },
      { kind: "agent", words: "I ran `touch let-in`.", ended: WHOLE },
    ]);
  });

  test("a command the gatekeeper refuses never runs, and its reason reaches the program", () => {
    expect(seen.keptOut).toBe(false);
    expect(seen.rows.slice(4, 7)).toEqual([
      {
        kind: "person",
        words: "run `touch kept-out`",
        id: SayId.spelled("say-kept-out"),
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      thought("run `touch kept-out`"),
      {
        kind: "tool",
        tool: "Bash",
        called: {
          kind: "program",
          does: "shell",
          title: "Bash",
          gist: "touch kept-out",
          served: null,
        },
        input: ran("touch kept-out"),
        output: REFUSED,
        outcome: { kind: "blocked", why: REFUSED },
        cut: WHOLE,
        edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
      },
    ]);
    const said = seen.rows[7];
    expect(said?.kind === "agent" && said.words).toContain(
      "gatekeeper refused it: the gatekeeper keeps kept-out out",
    );
  });

  test("a call to Tend's own MCP tool skips the hook, so it is judged once, by Tend, and runs", () => {
    expect(seen.rows.slice(8, 12)).toEqual([
      {
        kind: "person",
        words: "put jam on the shelf",
        id: SayId.spelled("say-shelf"),
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      thought("put jam on the shelf"),
      {
        kind: "tool",
        tool: "shelf.put",
        called: { kind: "tend" },
        input: { kind: "said", input: { item: "jam" } },
        output: JSON.stringify({ kind: "done", done: { items: ["jam"] } }),
        outcome: { kind: "done" },
        cut: WHOLE,
        edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
      },
      { kind: "agent", words: "I put jam on the shelf.", ended: WHOLE },
    ]);
  });

  test("a command the gatekeeper allows that runs and exits non-zero reads failed with why, not done or blocked", () => {
    expect(seen.rows.slice(12)).toEqual([
      {
        kind: "person",
        words: "run `false`",
        id: SayId.spelled("say-false"),
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      thought("run `false`"),
      {
        kind: "tool",
        tool: "Bash",
        called: {
          kind: "program",
          does: "shell",
          title: "Bash",
          gist: "false",
          served: null,
        },
        input: ran("false"),
        output: "Exit code 1\n",
        outcome: { kind: "failed", why: "Exit code 1\n" },
        cut: WHOLE,
        edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
      },
      { kind: "agent", words: "I ran `false`, and it failed.", ended: WHOLE },
    ]);
  });
});
