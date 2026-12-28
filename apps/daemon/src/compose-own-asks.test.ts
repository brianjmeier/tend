import { afterEach, describe, expect, test } from "bun:test";
import { cp, rm, writeFile } from "node:fs/promises";

import {
  ProgramName,
  type GateAnswer,
  type Json,
  type ProgramCall,
  type TendyId,
} from "../../../packages/protocol/src/index";
import type { Judge } from "../../../packages/programs/src/acp/hook";
import { fakeAdapters, fakeProgram } from "../../../packages/programs/src/fake";
import { NONE, type Hook } from "../../../packages/programs/src/index";
import { fakeRepo } from "../../../packages/repo/src/fake";
import { seededRandom } from "../../../packages/world/src/fake";
import { realWorld } from "../../../packages/world/src/real";
import { HOLDS } from "../../../toolkits/commands/index";
import {
  ACCEPTANCE,
  BUILD,
  BUILT_FROM,
  HELPER,
  HOLDER,
  ISOLATE,
  ROOT,
  SDK,
  UNTOLD,
  cachedCode,
  chosen,
  cleanupScratch,
  diagnosed,
  helperStandIn,
  homeOf,
  nameOn,
  programmed,
  realBuild,
  rpc,
  running,
  scratch,
  startBuilder,
  startUnder,
  staticRealRolesCode,
  tendyToken,
  type Daemon,
  until,
} from "./test-support/compose-harness";
import { lineOf } from "./test-support/commands-line";
import { compose, NO_MODEL_SETTINGS } from "./compose";
import { fetchOver } from "./mcp-proxy/index";
import { TOKEN_VARIABLE } from "./runs/index";
import { createDaemonRuntime } from "./scope/daemon-runtime";
import { fakeSecretStore } from "./settings/fake";

afterEach(cleanupScratch);

const GATEKEEPER = `import { defineToolkit, done } from "tend"

const own = async (_tend, call) => (call.gated.kind === "tool" ? null : call.gated)

const judge = async (_tend, _call, gated) => {
  const said = gated.kind === "command" ? gated.line : gated.callKind + " " + gated.subject
  if (said.includes("slow")) await new Promise(() => {})
  if (said.includes("broken")) throw new Error("the gatekeeper fell over")
  if (said.includes("kept-out")) return { kind: "refuse", reason: "kept out: " + said + " in " + gated.cwd, stands: "until the person speaks" }
  return { kind: "allow", reason: "let in", words: null }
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

const gatekept = (): Promise<string> =>
  cachedCode("gatekeeper", async (folder) => {
    await cp(ACCEPTANCE, folder, { recursive: true });
    await rm(`${folder}/toolkits/safety-review.ts`);
    await rm(`${folder}/roles/safety-reviewer.ts`);
    await writeFile(`${folder}/toolkits/gatekeeper.ts`, GATEKEEPER);
  });

type Asking = Daemon & { readonly judge: Judge };

const daemonOn = async (
  code?: string,
  resourcePool?: Parameters<typeof compose>[0]["resourcePool"],
): Promise<Asking> => {
  const under = await scratch();
  const world = helperStandIn(realWorld());
  const runtime = createDaemonRuntime();
  const program = fakeProgram(
    "opencode",
    ProgramName.spelled("stand-in"),
    { ...NONE, ownApprovalAsks: true },
    world,
  );
  const handed: Judge[] = [];
  const fakes = fakeAdapters(() => program);
  const composed = running(
    await compose({
      world,
      mcpSecretCarrier: fetchOver(world.http),
      runtime,
      adapters: {
        ...fakes,
        opencode: {
          ...fakes.opencode,
          make: ({ judge }) => {
            if (judge !== undefined) handed.push(judge);
            return program;
          },
        },
      },
      helper: HELPER,
      isolate: ISOLATE,
      build: realBuild(`${under}/builds`, SDK),
      report: () => {},
      repo: fakeRepo(),
      worktrees: `${under}/worktrees`,
      holder: HOLDER,
      machine: UNTOLD,
      under,
      code: code ?? (await gatekept()),
      ...(resourcePool === undefined ? {} : { resourcePool }),
      home: await scratch(),
      models: NO_MODEL_SETTINGS,
      secrets: fakeSecretStore(),
      sdk: ROOT,
      buildId: BUILD,
      builtFrom: BUILT_FROM,
      diagnostics: diagnosed(world).diagnostics,
    }),
  );
  const app = new TextDecoder().decode(
    await world.files.read(composed.credential),
  );
  const daemon: Daemon = {
    under,
    socket: composed.socket,
    app,
    program,
    stop: () => runtime.dispose(),
  };
  await programmed(daemon);
  const home = await homeOf(daemon);
  await rpc(daemon, "settings.write", app, {
    tendy: home,
    id: "programs",
    path: [],
    value: [
      {
        name: "stand-in",
        kind: "opencode",
        machine: "local",
        executable: "/programs/stand-in",
        on: true,
      },
    ],
  });
  await chosen(daemon, home, "reviewing");
  return {
    ...daemon,
    judge: (hook, call, signal) => handed.at(-1)!(hook, call, signal),
  };
};

const KINDS: readonly ProgramCall["call"][] = [
  "command",
  "edit",
  "read",
  "mcp",
  "web",
  "other",
];
const SUBJECTS = [
  "ls",
  "kept-out",
  "touch kept-out",
  "broken",
  "/work/a b.ts",
  "",
  "\ud800 é \u0000\n\"'",
  null,
];
const INPUTS: readonly Json[] = [
  {},
  { command: "ls" },
  { path: "kept-out", more: [7, null, { deep: "broken" }] },
  JSON.parse('{"__proto__":{"command":"ls"}}') as Json,
];

const generated = (count: number): readonly ProgramCall[] => {
  const random = seededRandom(20261227n);
  const drawn = new Uint8Array(1);
  const pick = <T>(from: readonly T[]): T => {
    random.fill(drawn);
    return from[drawn[0]! % from.length]!;
  };
  return Array.from({ length: count }, () => ({
    tool: pick(["bash", "run_command", "linear/list"]),
    input: pick(INPUTS),
    call: pick(KINDS),
    subject: pick(SUBJECTS),
    cwd: pick(["/work", "/work/other"]),
  }));
};

const overSocket = async (
  daemon: Daemon,
  at: number,
  call: ProgramCall,
): Promise<GateAnswer> => {
  const answer = await rpc(
    daemon,
    "gate.judge",
    tendyToken(daemon, at),
    call as unknown as Json,
  );
  expect(answer.status).toBe(200);
  return answer.body as GateAnswer;
};

const inDaemon = (
  daemon: Asking,
  at: number,
  call: ProgramCall,
): Promise<GateAnswer> =>
  daemon.judge(
    daemon.program.launches()[at]!.hook!,
    call,
    new AbortController().signal,
  );

describe("the judge a program's own asks reach and gate.judge over the socket", () => {
  test("give two Tendies the same answers, in the same words, to the same calls in the same order", async () => {
    const daemon = await daemonOn();
    const names = [
      await nameOn(daemon, await startBuilder(daemon)),
      await nameOn(daemon, await startBuilder(daemon)),
    ];
    const unnamed = (answer: GateAnswer, at: number): GateAnswer =>
      answer.kind === "allow"
        ? answer
        : { ...answer, reason: answer.reason.replaceAll(names[at]!, "it") };
    const kinds = new Set<string>();
    for (const call of generated(50)) {
      const old = unnamed(await overSocket(daemon, 0, call), 0);
      const now = unnamed(await inDaemon(daemon, 1, call), 1);
      expect([call, now]).toEqual([call, old]);
      kinds.add(now.kind);
    }
    expect([...kinds].sort()).toEqual(["allow", "refuse"]);
    await daemon.stop();
  });

  test("a refusal stands for the Tendy it was given to alone, and yolo and the run's end count at once", async () => {
    const daemon = await daemonOn();
    const builders: TendyId[] = [
      await startBuilder(daemon),
      await startBuilder(daemon),
    ];
    const call: ProgramCall = {
      tool: "bash",
      input: { command: "touch kept-out" },
      call: "command",
      subject: "touch kept-out",
      cwd: "/work",
    };
    const first = await inDaemon(daemon, 0, call);
    const again = await inDaemon(daemon, 0, call);
    const others = await inDaemon(daemon, 1, call);
    expect([first.kind, again.kind, others.kind]).toEqual([
      "refuse",
      "refuse",
      "refuse",
    ]);
    expect(again).not.toEqual(first);
    expect(others).toEqual(first);
    await chosen(daemon, await homeOf(daemon), "yolo");
    expect(await inDaemon(daemon, 1, call)).toEqual({ kind: "allow" });
    await rpc(daemon, "tendies.end", daemon.app, {
      tendy: builders[1]!,
      why: "done",
    });
    expect(await inDaemon(daemon, 1, call)).toEqual({
      kind: "refuse",
      reason: "the run that asked is over, so it speaks for no one",
    });
    expect(await inDaemon(daemon, 0, call)).toEqual({ kind: "allow" });
    const hook = daemon.program.launches()[0]!.hook!;
    const speakers: readonly Hook["env"][] = [
      {},
      { [TOKEN_VARIABLE]: daemon.app },
    ];
    const { signal } = new AbortController();
    for (const env of speakers)
      expect((await daemon.judge({ ...hook, env }, call, signal)).kind).toBe(
        "refuse",
      );
    await daemon.stop();
    expect((await inDaemon(daemon, 0, call)).kind).toBe("refuse");
  });

  test("a heavy command waits in line only for a program that shows its model why", async () => {
    const line = lineOf(0);
    const daemon = await daemonOn(await staticRealRolesCode(), (toolkit) =>
      toolkit === "commands" ? line.client : undefined,
    );
    const home = await homeOf(daemon);
    await chosen(daemon, home, "yolo");
    await rpc(daemon, "settings.write", daemon.app, {
      tendy: home,
      id: HOLDS,
      path: [],
      value: true,
    });
    await startUnder(daemon, "agent", home);
    const call: ProgramCall = {
      tool: "bash",
      input: { command: "bun run build" },
      call: "command",
      subject: "bun run build",
      cwd: "/work",
    };
    const at = daemon.program.launches().length - 1;
    expect(await inDaemon(daemon, at, call)).toEqual({ kind: "allow" });
    expect(line.stands()).toEqual([]);
    const held = overSocket(daemon, at, call).catch(() => null);
    await until(
      async () => line.stands(),
      (stands) => stands.length > 0,
    );
    expect(line.stands()).toEqual(["bun run build waits"]);
    await daemon.stop();
    await held;
  });

  test("an ask that is stopped while the gate still judges it is refused at once, by its own signal alone", async () => {
    const daemon = await daemonOn();
    await startBuilder(daemon);
    const hook = daemon.program.launches()[0]!.hook!;
    const call: ProgramCall = {
      tool: "bash",
      input: { command: "slow" },
      call: "command",
      subject: "slow",
      cwd: "/work",
    };
    const stopped = new AbortController();
    const waiting = new AbortController();
    const answers = [stopped, waiting].map(({ signal }) =>
      daemon.judge(hook, call, signal),
    );
    let others: GateAnswer | null = null;
    void answers[1]!.then((answer) => {
      others = answer;
    });
    stopped.abort(new Error("the turn was stopped"));
    expect(await answers[0]!).toEqual({
      kind: "refuse",
      reason: "the call was cancelled: the turn was stopped",
    });
    expect(others).toBeNull();
    await daemon.stop();
    expect((await answers[1]!).kind).toBe("refuse");
  });
});
