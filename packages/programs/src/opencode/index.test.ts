import { describe, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import {
  ModelId,
  SkillName,
  type Skill,
  type GateAnswer,
  type ProgramCall,
} from "../../../protocol/src/index";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
  type PipedProgram,
} from "../../../world/src/fake";
import type { Output } from "../../../world/src/index";
import { localMachine } from "../../../world/src/index";
import { installUnder } from "../../../world/src/install";
import { realWorld } from "../../../world/src/real";
import { ADAPTERS, programOf } from "../adapters";
import { programContract } from "../contract";
import { noJudge } from "../fake";
import {
  askedId,
  CredentialName,
  Effort,
  itemRef,
  prompt,
  resumeToken,
  type Delivery,
  type Hook,
  type LaunchPlan,
  type ProgramEvent,
  type Route,
  type Running,
} from "../index";
import { lineBytes, lines } from "../lines";
import { MODELS_BYTES_AT_MOST, MODELS_WITHIN_MS, UNSAID } from "../models";
import { TAPE } from "./fixtures";
import { NO_SIGNS } from "../spent";
import { DEEPEST_INPUT, type Judge } from "../acp/hook";
import { OPENCODE, opencode } from "./index";
import { ASK_PATIENCE_MS } from "./running";

type Fields = { readonly [key: string]: unknown };

const EXECUTABLE = "/opt/opencode/bin/opencode";
const BUN = "/tend/bin/bun";
const SECRET = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const STAND_IN = resolve(import.meta.dir, "stand-in.ts");
const HOOK = {
  command: BUN,
  args: [
    "/tend/helper/main.ts",
    "hook",
    "--socket",
    installUnder("/under").socket,
    "--kind",
    "opencode",
  ],
  env: { TEND_TENDY_TOKEN: SECRET },
};
const OPENED = "ses_11110000000000tendfixture1";
const GATED = {
  edit: "ask",
  bash: "ask",
  webfetch: "ask",
  external_directory: "ask",
};

const route = (model: string | null): Route => ({
  program: OPENCODE,
  credential: { kind: "own" },
  model: model === null ? null : ModelId.spelled(model),
  effort: null,
});

const skill = (name: string): Skill => ({
  name: SkillName.spelled(name),
  body: `---\nname: ${name}\n---\nRead it all.`,
});

type Judged = {
  readonly hook: Hook;
  readonly call: ProgramCall;
  readonly signal: AbortSignal;
};

const ALLOWS: Judge = async () => ({ kind: "allow" });

const judging = (
  answer: Judge,
): { readonly judge: Judge; readonly judged: Judged[] } => {
  const judged: Judged[] = [];
  return {
    judged,
    judge: (hook, call, signal) => {
      judged.push({ hook, call, signal });
      return answer(hook, call, signal);
    },
  };
};

const never: Judge = () => new Promise(() => {});

const plan = (change: Partial<LaunchPlan>): LaunchPlan => ({
  cwd: "/work/tendy",
  folder: "/runs/run-1",
  guidance: { items: ["Your brief: read the shelf"] },
  skills: [skill("review")],
  route: route("stand-in/large"),
  mcp: {
    command: BUN,
    args: [
      "/tend/helper/main.ts",
      "mcp",
      "--socket",
      installUnder("/under").socket,
    ],
    env: { TEND_TENDY_TOKEN: SECRET },
  },
  hook: HOOK,
  resume: null,
  server: "tend_0123456789abcdef",
  withoutMcp: [],
  valuesAt: "/secrets/run-1.env",
  programTools: "all",
  project: null,
  ...change,
});

const fake = (config: Fields | string | null = null): FakeWorld => {
  const w = fakeWorld(FAKE_START);
  const env: readonly (readonly [string, string])[] = [
    ["PATH", "/usr/bin"],
    ["HOME", "/Users/ana"],
    ["GITHUB_TOKEN", "not-named-for-opencode"],
  ];
  for (const [name, value] of env) w.env.set(name, value);
  if (config !== null)
    w.env.set(
      "OPENCODE_CONFIG_CONTENT",
      typeof config === "string" ? config : JSON.stringify(config),
    );
  w.processes.script(EXECUTABLE, { kind: "runs" });
  return w;
};

type Reply =
  | { readonly result: Fields }
  | { readonly error: { readonly code: number; readonly message: string } }
  | null;

const HANDSHAKE: Readonly<Record<string, (params: Fields) => Reply>> = {
  initialize: () => ({
    result: {
      protocolVersion: 1,
      agentInfo: { name: "OpenCode", version: "1.18.31" },
    },
  }),
  "session/new": () => ({ result: { sessionId: OPENED, configOptions: [] } }),
  "session/load": () => ({ result: { configOptions: [] } }),
};

type Talk = {
  readonly sent: Fields[];
  readonly program: PipedProgram;
  sentWith(match: (frame: Fields) => boolean): Promise<Fields>;
  say(frame: Fields): Promise<void>;
};

const talking = (
  program: PipedProgram,
  answers: Readonly<Record<string, (params: Fields) => Reply>>,
): Talk => {
  const sent: Fields[] = [];
  const taken = new Set<Fields>();
  const waiters: (() => void)[] = [];
  const say = (frame: Fields): Promise<void> =>
    program.says.write(lineBytes(JSON.stringify({ jsonrpc: "2.0", ...frame })));
  void (async () => {
    for await (const line of lines(program.sent)) {
      const frame = JSON.parse(line) as Fields;
      sent.push(frame);
      for (const woken of waiters.splice(0)) woken();
      const method = typeof frame.method === "string" ? frame.method : null;
      const answer =
        method !== null &&
        Object.hasOwn(frame, "id") &&
        Object.hasOwn(answers, method)
          ? answers[method]!((frame.params ?? {}) as Fields)
          : null;
      if (answer !== null) await say({ id: frame.id, ...answer });
    }
  })().catch(() => null);
  const sentWith = async (
    match: (frame: Fields) => boolean,
  ): Promise<Fields> => {
    for (;;) {
      const found = sent.find((frame) => !taken.has(frame) && match(frame));
      if (found !== undefined) {
        taken.add(found);
        return found;
      }
      await new Promise<void>((resolve) => {
        waiters.push(resolve);
      });
    }
  };
  return { sent, program, sentWith, say };
};

type Bench = {
  readonly w: FakeWorld;
  readonly running: Running;
  readonly events: AsyncIterator<ProgramEvent>;
  readonly talk: Talk;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
};

const made = (w: FakeWorld, judge: Judge = noJudge) =>
  programOf(
    ADAPTERS,
    { world: w.world, homes: "/tend/homes", spent: NO_SIGNS, judge },
    {
      kind: "opencode",
      name: OPENCODE,
      machine: localMachine(),
      executable: EXECUTABLE,
      on: true,
    },
  );

const opening = async (
  w: FakeWorld,
  launching: LaunchPlan,
  answers: Readonly<Record<string, (params: Fields) => Reply>> = HANDSHAKE,
  judge?: Judge,
) => {
  const launch = made(w, judge).launch(launching, new AbortController().signal);
  const talk = talking(await w.processes.piped(), answers);
  return { launch: await launch, talk };
};

const launchedOn = async (
  w: FakeWorld,
  launching: LaunchPlan = plan({}),
  answers: Readonly<Record<string, (params: Fields) => Reply>> = HANDSHAKE,
  judge?: Judge,
): Promise<Bench> => {
  const { launch, talk } = await opening(w, launching, answers, judge);
  if (launch.kind !== "running")
    throw new Error(`refused: ${JSON.stringify(launch)}`);
  const ran = w.processes
    .ran()
    .filter((one) => one.program === EXECUTABLE)
    .at(-1)!;
  return {
    w,
    running: launch.running,
    events: launch.running.events()[Symbol.asyncIterator](),
    talk,
    args: ran.args,
    env: Object.fromEntries(ran.env),
  };
};

const launched = (launching: LaunchPlan = plan({})): Promise<Bench> =>
  launchedOn(fake(), launching);

const nextEvent = async (bench: Bench): Promise<ProgramEvent> => {
  const got = await bench.events.next();
  if (got.done === true) throw new Error("the events ended");
  return got.value;
};

const eventsUntil = async (
  bench: Bench,
  kind: ProgramEvent["kind"],
): Promise<readonly ProgramEvent[]> => {
  const seen: ProgramEvent[] = [];
  for (let event = await nextEvent(bench); ; event = await nextEvent(bench)) {
    seen.push(event);
    if (event.kind === kind) return seen;
  }
};

const settled = async (done: () => boolean): Promise<void> => {
  while (!done())
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
};

const methods = (talk: Talk): readonly unknown[] =>
  talk.sent
    .filter((frame) => typeof frame.method === "string")
    .map((frame) => frame.method);

const said = (stdout: string, code = 0): Output => ({
  exit: { kind: "code", code },
  stdout: new TextEncoder().encode(stdout),
  stderr: new Uint8Array(),
});

const words = (text: string, mode: Delivery["mode"]): Delivery => ({
  text,
  mode,
  attachments: [],
  pointed: [],
});

const configOf = (bench: Bench): Fields =>
  JSON.parse(bench.env.OPENCODE_CONFIG_CONTENT ?? "null") as Fields;

describe("OpenCode launched through the world", () => {
  test("runs as `opencode acp` in the working folder, with the daemon's whole environment and its configuration layered in it, never the MCP server's token", async () => {
    const bench = await launchedOn(
      fake({ provider: { local: {} } }),
      plan({
        hook: {
          ...HOOK,
          env: { TEND_TENDY_TOKEN: SECRET, TEND_HOOK_ONLY: "hook's own" },
        },
      }),
    );
    expect(bench.args).toEqual(["acp"]);
    expect(bench.w.processes.ran()[0]?.cwd).toBe("/work/tendy");
    expect(Object.keys(bench.env).sort()).toEqual([
      "GITHUB_TOKEN",
      "HOME",
      "OPENCODE_CONFIG_CONTENT",
      "PATH",
    ]);
    expect([bench.env.PATH, bench.env.HOME]).toEqual([
      "/usr/bin",
      "/Users/ana",
    ]);
    expect(bench.env.OPENCODE_CONFIG_CONTENT).not.toContain(SECRET);
  });

  test("its configuration keeps the person's layer whole, appends Tend's guidance to its instructions and Tend's skills to its paths, names the route's model, and asks before every edit, command, fetch and folder outside", async () => {
    const person = {
      permission: { bash: "allow", edit: "allow", read: "allow" },
      permissions: [{ action: "shell", decision: "allow" }],
      instructions: ["/Users/ana/notes.md"],
      model: "person/own-model",
      default_agent: "person-agent",
      agent: {
        build: { model: "a/b", permission: { bash: "allow" } },
        reviewer: { description: "Reviews" },
      },
      agents: {
        build: {
          model: "a/b",
          permissions: [{ action: "shell", decision: "allow" }],
        },
      },
      mode: { plan: { permission: { edit: "allow" }, prompt: "p" } },
      skills: { paths: ["/Users/ana/skills"] },
      plugin: ["@person/plugin"],
      provider: { local: { options: { baseURL: "http://localhost:1234" } } },
    };
    const bench = await launchedOn(fake(person));
    const { permissions: _stripped, ...kept } = person;
    expect(configOf(bench)).toEqual({
      ...kept,
      instructions: ["/Users/ana/notes.md", "/runs/run-1/tend-opencode.md"],
      model: "stand-in/large",
      skills: { paths: ["/Users/ana/skills", "/runs/run-1/skills"] },
      permission: GATED,
      agent: { build: { model: "a/b" }, reviewer: { description: "Reviews" } },
      agents: { build: { model: "a/b" } },
      mode: { plan: { prompt: "p" } },
    });
  });

  test("preserves 2.x skills list format when the person's layer uses a list of skill folders", async () => {
    const bench = await launchedOn(fake({ skills: ["/Users/ana/skills"] }));
    expect(configOf(bench)).toEqual({
      instructions: ["/runs/run-1/tend-opencode.md"],
      model: "stand-in/large",
      skills: ["/Users/ana/skills", "/runs/run-1/skills"],
      permission: GATED,
    });
  });

  test("with no layer of the person's, or one that is blank, it starts from nothing; a route with no model leaves the person's", async () => {
    const empty = {
      instructions: ["/runs/run-1/tend-opencode.md"],
      model: "stand-in/large",
      skills: { paths: ["/runs/run-1/skills"] },
      permission: GATED,
    };
    expect(configOf(await launchedOn(fake()))).toEqual(empty);
    expect(configOf(await launchedOn(fake("   ")))).toEqual(empty);
    const unpassed = fake({ model: "person/own" });
    const bench = await launchedOn(
      unpassed,
      plan({ route: route(null), skills: [] }),
    );
    expect(configOf(bench)).toEqual({
      model: "person/own",
      instructions: ["/runs/run-1/tend-opencode.md"],
      permission: GATED,
    });
  });

  test("a layer of the person's it cannot keep whole is refused in words that never repeat it, before anything runs", async () => {
    const secret = "sk-never-print-this";
    const refusals: readonly (readonly [string, string])[] = [
      [
        `{"permission":{"bash":"ask"}`,
        "the OPENCODE_CONFIG_CONTENT OpenCode is given does not read as JSON, so Tend did not replace your configuration",
      ],
      [
        JSON.stringify(["permission"]),
        "the OPENCODE_CONFIG_CONTENT OpenCode is given is not a JSON object, so Tend did not replace your configuration",
      ],
      [
        JSON.stringify(null),
        "the OPENCODE_CONFIG_CONTENT OpenCode is given is not a JSON object, so Tend did not replace your configuration",
      ],
      [
        JSON.stringify({
          permission: { token: secret },
          instructions: "notes",
        }),
        "the instructions in the OPENCODE_CONFIG_CONTENT OpenCode is given are not a list of strings, so Tend did not replace your configuration",
      ],
      [
        JSON.stringify({ instructions: [secret, 7] }),
        "the instructions in the OPENCODE_CONFIG_CONTENT OpenCode is given are not a list of strings, so Tend did not replace your configuration",
      ],
      [
        JSON.stringify({ skills: [secret, 7] }),
        "the skills in the OPENCODE_CONFIG_CONTENT OpenCode is given are not a list of strings or an object, so Tend did not replace your configuration",
      ],
      [
        JSON.stringify({ skills: 7 }),
        "the skills in the OPENCODE_CONFIG_CONTENT OpenCode is given are not a list of strings or an object, so Tend did not replace your configuration",
      ],
      [
        JSON.stringify({ skills: { paths: secret } }),
        "the skills.paths in the OPENCODE_CONFIG_CONTENT OpenCode is given are not a list of strings, so Tend did not replace your configuration",
      ],
    ];
    for (const [raw, why] of refusals) {
      const w = fake(raw);
      const launch = await made(w).launch(
        plan({}),
        new AbortController().signal,
      );
      expect([raw, launch]).toEqual([raw, { kind: "missing", why }]);
      expect(w.processes.ran()).toEqual([]);
    }
  });

  test("opens its conversation inside the launch: initialize as the old app did, then a new one in the working folder carrying Tend's MCP server with its environment's values", async () => {
    const bench = await launched();
    expect(methods(bench.talk)).toEqual(["initialize", "session/new"]);
    expect(bench.talk.sent.every((frame) => frame.jsonrpc === "2.0")).toBe(
      true,
    );
    expect(bench.talk.sent[0]?.params).toEqual({
      protocolVersion: 1,
      clientCapabilities: {
        fs: { readTextFile: false, writeTextFile: false },
        terminal: false,
        session: { compaction: {} },
      },
      clientInfo: { name: "tend", version: "0.1.0" },
    });
    const opened = (bench.talk.sent[1]?.params ?? {}) as Fields;
    const [server] = opened.mcpServers as readonly Fields[];
    expect(opened.cwd).toBe("/work/tendy");
    expect(server).toEqual({
      name: expect.stringMatching(/^tend_[0-9a-f]{16}$/),
      command: BUN,
      args: plan({}).mcp.args,
      env: [{ name: "TEND_TENDY_TOKEN", value: SECRET }],
    });
  });

  test("its first events say what was launched and then the conversation it opened", async () => {
    const bench = await launched();
    const first = await nextEvent(bench);
    if (first.kind !== "launched")
      throw new Error(`not launched first: ${JSON.stringify(first)}`);
    expect([first.launched.hook, first.launched.mcp]).toEqual([
      HOOK,
      plan({}).mcp,
    ]);
    expect(first.launched.toolsAt).toMatch(
      /^`tools\.(tend_[0-9a-f]{16})\.<tool>` in Code Mode or `\1_<tool>` for direct calls$/,
    );
    expect(first.launched.guidance).toContain(first.launched.toolsAt);
    expect(await nextEvent(bench)).toEqual({
      kind: "resumable",
      token: resumeToken(OPENED),
    });
  });

  test("a resume reopens the conversation it names, and the history OpenCode replays before it answers is not reported again", async () => {
    const replaying = { ...HANDSHAKE, "session/load": () => null };
    const { launch, talk } = await (async () => {
      const w = fake();
      const launching = made(w).launch(
        plan({ resume: { kind: "continue", token: resumeToken(OPENED) } }),
        new AbortController().signal,
      );
      const t = talking(await w.processes.piped(), replaying);
      const load = await t.sentWith((frame) => frame.method === "session/load");
      for (const line of [TAPE.replayed, TAPE.said])
        await t.program.says.write(lineBytes(line));
      await t.say({ id: load.id, result: { configOptions: [] } });
      return { launch: await launching, talk: t };
    })();
    if (launch.kind !== "running") throw new Error(JSON.stringify(launch));
    expect((talk.sent.at(-1)?.params as Fields).sessionId).toBe(OPENED);
    const events = launch.running.events()[Symbol.asyncIterator]();
    expect((await events.next()).value?.kind).toBe("launched");
    expect((await events.next()).value).toEqual({
      kind: "resumable",
      token: resumeToken(OPENED),
    });
    await launch.running.deliver(prompt("after the load"));
    await talk.program.says.write(lineBytes(TAPE.said));
    expect((await events.next()).value).toEqual({ kind: "turn-started" });
  });

  test("a resume aligns the conversation's model with the route when OpenCode reopened on a different one, and refuses if switching fails", async () => {
    const modelOption = (currentValue: string) => [
      {
        id: "model",
        name: "Model",
        category: "model",
        type: "select",
        currentValue,
        options: [],
      },
    ];
    const answers: Readonly<Record<string, (params: Fields) => Reply>> = {
      ...HANDSHAKE,
      "session/load": () => ({
        result: { configOptions: modelOption("other/old") },
      }),
      "session/set_config_option": () => ({
        result: { configOptions: modelOption("stand-in/large") },
      }),
    };
    const bench = await launchedOn(
      fake(),
      plan({ resume: { kind: "continue", token: resumeToken(OPENED) } }),
      answers,
    );
    expect(methods(bench.talk)).toEqual([
      "initialize",
      "session/load",
      "session/set_config_option",
    ]);
    expect(bench.talk.sent.at(-1)?.params).toEqual({
      sessionId: OPENED,
      configId: "model",
      value: "stand-in/large",
    });

    const failing: Readonly<Record<string, (params: Fields) => Reply>> = {
      ...answers,
      "session/set_config_option": () => ({
        error: { code: -32602, message: "Unknown model" },
      }),
    };
    const w = fake();
    const { launch } = await opening(
      w,
      plan({ resume: { kind: "continue", token: resumeToken(OPENED) } }),
      failing,
    );
    expect(launch).toEqual({
      kind: "missing",
      why: "OpenCode 1.18.31 could not use model stand-in/large: Unknown model",
    });
    expect(w.processes.live()).toEqual([]);
  });

  test("a resume OpenCode refuses is a launch refusal, never a new conversation, and the program is ended", async () => {
    const w = fake();
    const lost = {
      ...HANDSHAKE,
      "session/load": () => ({
        error: {
          code: -32603,
          message: "Internal error: OpenCode service failure",
        },
      }),
    };
    const { launch, talk } = await opening(
      w,
      plan({ resume: { kind: "continue", token: resumeToken("ses_lost") } }),
      lost,
    );
    expect(launch).toEqual({
      kind: "missing",
      why: "OpenCode 1.18.31 could not reopen its conversation ses_lost: Internal error: OpenCode service failure",
    });
    expect(methods(talk)).not.toContain("session/new");
    expect(w.processes.live()).toEqual([]);
  });

  test("a step of the opening OpenCode refuses, or an OpenCode that ends first, is missing in words, naming the build once it has said which", async () => {
    const refusing = {
      ...HANDSHAKE,
      initialize: () => ({ error: { code: -32603, message: "bad config" } }),
    };
    expect((await opening(fake(), plan({}), refusing)).launch).toEqual({
      kind: "missing",
      why: "OpenCode would not start: bad config",
    });
    const unopened = {
      ...HANDSHAKE,
      "session/new": () => ({
        error: { code: -32000, message: "Authentication required" },
      }),
    };
    expect((await opening(fake(), plan({}), unopened)).launch).toEqual({
      kind: "missing",
      why: "OpenCode 1.18.31 would not open a conversation: Authentication required",
    });
    const nameless = { ...HANDSHAKE, "session/new": () => ({ result: {} }) };
    expect((await opening(fake(), plan({}), nameless)).launch).toEqual({
      kind: "missing",
      why: "OpenCode 1.18.31 opened a conversation it did not name",
    });
    const unversioned = {
      ...HANDSHAKE,
      initialize: () => ({ result: {} }),
      "session/new": () => ({ result: {} }),
    };
    expect((await opening(fake(), plan({}), unversioned)).launch).toEqual({
      kind: "missing",
      why: "OpenCode opened a conversation it did not name",
    });
    const w = fake();
    const launch = made(w).launch(plan({}), new AbortController().signal);
    const program = await w.processes.piped();
    await program.says.close();
    w.processes.end(program.group, { kind: "code", code: 1 });
    expect(await launch).toEqual({
      kind: "missing",
      why: "OpenCode ended before it would start",
    });
  });

  test("is missing when the program is not there", async () => {
    const launch = await opencode(fakeWorld(FAKE_START).world, {
      name: OPENCODE,
      executable: EXECUTABLE,
      judge: noJudge,
    }).launch(plan({}), new AbortController().signal);
    expect(launch).toEqual({
      kind: "missing",
      why: `OpenCode is not at ${EXECUTABLE}`,
    });
  });
});

const listing = (names: readonly string[]): Fields => ({
  method: "session/update",
  params: {
    sessionId: OPENED,
    update: {
      sessionUpdate: "available_commands_update",
      availableCommands: names.map((name) => ({
        name,
        description: `${name} it`,
      })),
    },
  },
});

describe("OpenCode's commands and compaction (from opencode-transport.ts)", () => {
  test("the commands OpenCode lists before its conversation opens come right after it opens, and a later list replaces them", async () => {
    const opensLate: Readonly<Record<string, (params: Fields) => Reply>> = {
      ...HANDSHAKE,
      "session/new": () => null,
    };
    const w = fake();
    const { launch, talk } = await (async () => {
      const launching = made(w).launch(plan({}), new AbortController().signal);
      const held = talking(await w.processes.piped(), opensLate);
      const opened = await held.sentWith(
        (frame) => frame.method === "session/new",
      );
      await held.say(listing(["init", "review"]));
      await held.say({
        id: opened.id,
        result: { sessionId: OPENED, configOptions: [] },
      });
      return { launch: await launching, talk: held };
    })();
    if (launch.kind !== "running")
      throw new Error(`refused: ${JSON.stringify(launch)}`);
    const events = launch.running.events()[Symbol.asyncIterator]();
    const kinds: ProgramEvent[] = [];
    for (
      let got = await events.next();
      got.done !== true && kinds.push(got.value) < 3;
      got = await events.next()
    ) {}
    expect(kinds.map((event) => event.kind)).toEqual([
      "launched",
      "resumable",
      "commands",
    ]);
    expect(kinds[2]).toEqual({
      kind: "commands",
      commands: [
        { name: "init", description: "init it", kind: "unsaid" },
        { name: "review", description: "review it", kind: "unsaid" },
      ],
    });
    await talk.say(listing(["review"]));
    expect((await events.next()).value).toEqual({
      kind: "commands",
      commands: [{ name: "review", description: "review it", kind: "unsaid" }],
    });
  });

  test("a compaction asked of it is a prompt of /compact; it is compacting at once, its end is the reset, and the turn's words are the reset's summary, never a reply", async () => {
    const bench = await launched();
    expect(await bench.running.compact(null)).toEqual({ kind: "taken" });
    const asked = await bench.talk.sentWith(
      (frame) => frame.method === "session/prompt",
    );
    expect(asked.params).toEqual({
      sessionId: OPENED,
      prompt: [{ type: "text", text: "/compact" }],
    });
    expect(await bench.running.compact(null)).toEqual({ kind: "busy" });
    expect(await bench.running.deliver(prompt("meanwhile"))).toEqual({
      kind: "busy",
    });
    await bench.talk.say({
      method: "session/update",
      params: {
        sessionId: OPENED,
        update: {
          sessionUpdate: "agent_message_chunk",
          messageId: "msg_summary",
          content: { type: "text", text: "Summary: kept the plan." },
        },
      },
    });
    await bench.talk.say({
      id: asked.id,
      result: {
        stopReason: "end_turn",
        usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
      },
    });
    const seen = await eventsUntil(bench, "context-reset");
    expect(seen.map((event) => event.kind)).toEqual([
      "launched",
      "resumable",
      "compacting",
      "context-reset",
    ]);
    expect(seen.at(-1)).toEqual({
      kind: "context-reset",
      summary: "Summary: kept the plan.",
    });
    expect(await bench.running.deliver(prompt("after"))).toEqual({
      kind: "taken",
    });
    await bench.talk.program.says.write(lineBytes(TAPE.said));
    expect((await nextEvent(bench)).kind).toBe("turn-started");
  });

  test("a compaction that ends with no words said resets with no summary, and the words of one compaction are not the next one's", async () => {
    const bench = await launched();
    await bench.running.compact(null);
    const first = await bench.talk.sentWith(
      (frame) => frame.method === "session/prompt",
    );
    await bench.talk.say({
      method: "session/update",
      params: {
        sessionId: OPENED,
        update: {
          sessionUpdate: "agent_message_chunk",
          messageId: "msg_summary",
          content: { type: "text", text: "Summary: first." },
        },
      },
    });
    await bench.talk.say({
      id: first.id,
      result: {
        stopReason: "end_turn",
        usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
      },
    });
    expect((await eventsUntil(bench, "context-reset")).at(-1)).toEqual({
      kind: "context-reset",
      summary: "Summary: first.",
    });
    await bench.running.compact(null);
    const second = await bench.talk.sentWith(
      (frame) => frame.method === "session/prompt" && frame.id !== first.id,
    );
    await bench.talk.say({
      id: second.id,
      result: {
        stopReason: "end_turn",
        usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
      },
    });
    expect((await eventsUntil(bench, "context-reset")).at(-1)).toEqual({
      kind: "context-reset",
      summary: null,
    });
  });

  test("a compaction OpenCode answers with an error is a failed compaction, and the next prompt is taken", async () => {
    const bench = await launched();
    await bench.running.compact(null);
    const asked = await bench.talk.sentWith(
      (frame) => frame.method === "session/prompt",
    );
    await bench.talk.say({
      id: asked.id,
      error: { code: -32603, message: "nothing to compact" },
    });
    const seen = await eventsUntil(bench, "compaction-failed");
    expect(seen.map((event) => event.kind)).toEqual([
      "launched",
      "resumable",
      "compacting",
      "compaction-failed",
    ]);
    expect(await bench.running.deliver(prompt("after"))).toEqual({
      kind: "taken",
    });
  });

  test("a compaction mid-turn is busy", async () => {
    const bench = await launched();
    await bench.running.deliver(prompt("hello"));
    expect(await bench.running.compact(null)).toEqual({ kind: "busy" });
  });

  test("2.x manual compaction uses compaction_update and compaction_summary_chunk without duplicating compacting or context-reset, and reports failed even on end_turn", async () => {
    const bench = await launched();
    expect(await bench.running.compact(null)).toEqual({ kind: "taken" });
    const asked = await bench.talk.sentWith(
      (frame) => frame.method === "session/prompt",
    );
    await bench.talk.say({
      method: "session/update",
      params: {
        sessionId: OPENED,
        update: { sessionUpdate: "compaction_update", status: "in_progress" },
      },
    });
    await bench.talk.say({
      method: "session/update",
      params: {
        sessionId: OPENED,
        update: {
          sessionUpdate: "compaction_summary_chunk",
          content: { type: "text", text: "Kept " },
        },
      },
    });
    await bench.talk.say({
      method: "session/update",
      params: {
        sessionId: OPENED,
        update: {
          sessionUpdate: "compaction_update",
          status: "completed",
          summary: [{ type: "text", text: "Kept the plan." }],
        },
      },
    });
    await bench.talk.say({
      id: asked.id,
      result: {
        stopReason: "end_turn",
        usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
      },
    });
    const seen = await eventsUntil(bench, "context-reset");
    expect(seen.map((event) => event.kind)).toEqual([
      "launched",
      "resumable",
      "compacting",
      "context-reset",
    ]);
    expect(seen.at(-1)).toEqual({
      kind: "context-reset",
      summary: "Kept the plan.",
    });

    expect(await bench.running.compact(null)).toEqual({ kind: "taken" });
    const second = await bench.talk.sentWith(
      (frame) => frame.method === "session/prompt" && frame.id !== asked.id,
    );
    await bench.talk.say({
      method: "session/update",
      params: {
        sessionId: OPENED,
        update: { sessionUpdate: "compaction_update", status: "in_progress" },
      },
    });
    await bench.talk.say({
      method: "session/update",
      params: {
        sessionId: OPENED,
        update: { sessionUpdate: "compaction_update", status: "failed" },
      },
    });
    await bench.talk.say({
      id: second.id,
      result: {
        stopReason: "end_turn",
        usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      },
    });
    const failed = await eventsUntil(bench, "compaction-failed");
    expect(failed.map((event) => event.kind)).toEqual([
      "compacting",
      "compaction-failed",
    ]);
    expect(await bench.running.deliver(prompt("after"))).toEqual({
      kind: "taken",
    });
  });

  test("2.x auto-compaction outside manual compact emits compacting and context-reset directly", async () => {
    const bench = await launched();
    await nextEvent(bench);
    await nextEvent(bench);
    await bench.talk.say({
      method: "session/update",
      params: {
        sessionId: OPENED,
        update: { sessionUpdate: "compaction_update", status: "in_progress" },
      },
    });
    await bench.talk.say({
      method: "session/update",
      params: {
        sessionId: OPENED,
        update: {
          sessionUpdate: "compaction_update",
          status: "completed",
          summary: [{ type: "text", text: "Auto summary." }],
        },
      },
    });
    expect(await nextEvent(bench)).toEqual({ kind: "compacting" });
    expect(await nextEvent(bench)).toEqual({
      kind: "context-reset",
      summary: "Auto summary.",
    });
  });
});

describe("what a launch writes", () => {
  test("goes only into the run's own folder, cleared first: Tend's guidance naming where its tools are, and each skill one folder deep under its name", async () => {
    const w = fake();
    await w.files.writeAtomic(
      "/runs/run-1/skills/stale/SKILL.md",
      new TextEncoder().encode("left by an earlier launch"),
    );
    const bench = await launchedOn(
      w,
      plan({ skills: [skill("review"), skill("a.b_c-2")] }),
    );
    expect(await w.files.list("/")).toEqual(["//runs"]);
    expect(await w.files.list("/runs/run-1")).toEqual([
      "/runs/run-1/skills",
      "/runs/run-1/tend-opencode.md",
    ]);
    expect(await w.files.list("/runs/run-1/skills")).toEqual([
      "/runs/run-1/skills/a.b_c-2",
      "/runs/run-1/skills/review",
    ]);
    const guidance = new TextDecoder().decode(
      await w.files.read("/runs/run-1/tend-opencode.md"),
    );
    for (const item of plan({}).guidance.items)
      expect(guidance).toContain(item);
    const first = await nextEvent(bench);
    expect(first.kind === "launched" ? first.launched.guidance : null).toBe(
      guidance,
    );
  });

  test("is refused before anything is written or run when the plan carries no hook, a fork, an account home, a key tag, an effort, a relative or overlapping folder, or a server or hook not named by absolute path", async () => {
    const overlap =
      "Tend can clear the run folder at launch. The run and working folders must be separate, with neither inside the other. Ask Home to check the assigned folders.";
    const refused: readonly (readonly [Partial<LaunchPlan>, string])[] = [
      [
        { hook: null },
        "OpenCode is gated by its own permission asks, which Tend's hook answers, so every launch takes a hook",
      ],
      [
        { resume: { kind: "fork", token: resumeToken(OPENED) } },
        "OpenCode has no fork before a message: it copies a whole conversation, so a branch is a new conversation",
      ],
      [
        {
          route: {
            ...route("stand-in/large"),
            credential: { kind: "home", name: CredentialName.spelled("work") },
          },
        },
        "OpenCode signs in in its own home, so it runs on its own sign-in, not on the account home work",
      ],
      [
        {
          route: {
            ...route("stand-in/large"),
            credential: { kind: "tag", name: CredentialName.spelled("work") },
          },
        },
        "OpenCode signs in in its own home, so it runs on its own sign-in, not on the key tag work",
      ],
      [
        {
          route: { ...route("stand-in/large"), effort: Effort.spelled("high") },
        },
        "OpenCode takes no effort level over its protocol, so its route names none, not high",
      ],
      [
        { hook: { ...HOOK, command: "bun" } },
        "Tend's hook is named by absolute path, not bun",
      ],
      [
        { mcp: { ...plan({}).mcp, command: "bun" } },
        "Tend's MCP server is named by absolute path, not bun",
      ],
      [
        { folder: "runs/run-1" },
        "the run's folder and the working folder are absolute paths free of `..`",
      ],
      [
        { folder: "/data/../work/tendy" },
        "the run's folder and the working folder are absolute paths free of `..`",
      ],
      [{ folder: "/work/tendy/.tend" }, overlap],
      [{ cwd: "/runs/run-1/work" }, overlap],
    ];
    for (const [change, why] of refused) {
      const w = fake();
      const launch = await made(w).launch(
        plan(change),
        new AbortController().signal,
      );
      expect([change, launch]).toEqual([change, { kind: "invalid", why }]);
      expect(w.processes.ran()).toEqual([]);
      expect(await w.files.list("/").catch(() => [])).toEqual([]);
    }
  });
});

const asked = async (
  bench: Bench,
  id: number,
  params: Fields,
  method = "session/request_permission",
): Promise<unknown> => {
  await bench.talk.say({ id, method, params });
  const reply = await bench.talk.sentWith(
    (frame) => frame.id === id && frame.method === undefined,
  );
  return reply.result ?? reply.error;
};

const OPTIONS = [
  { optionId: "once", kind: "allow_once", name: "Allow once" },
  { optionId: "always", kind: "allow_always", name: "Always allow" },
  { optionId: "reject", kind: "reject_once", name: "Reject" },
];

const permission = (change: Fields): Fields => ({
  sessionId: OPENED,
  toolCall: {
    toolCallId: "call_fake_1",
    title: "printf hi",
    kind: "execute",
    status: "pending",
    locations: [],
    rawInput: { command: "printf hi" },
  },
  options: OPTIONS,
  ...change,
});

const ONCE = { outcome: { outcome: "selected", optionId: "once" } };
const REJECT = { outcome: { outcome: "selected", optionId: "reject" } };
const CANCELLED = { outcome: { outcome: "cancelled" } };

describe("OpenCode's own permission asks, answered by Tend's judge", () => {
  test("a command is judged with its line and the working folder, starting no process, and allowed once when the gate allows it", async () => {
    const { judge, judged } = judging(ALLOWS);
    const bench = await launchedOn(fake(), plan({}), HANDSHAKE, judge);
    expect(await asked(bench, 0, permission({}))).toEqual(ONCE);
    expect(judged.map((one) => one.call)).toEqual([
      {
        tool: "printf hi",
        input: { command: "printf hi" },
        call: "command",
        subject: "printf hi",
        cwd: "/work/tendy",
      },
    ]);
    expect(judged[0]!.hook).toEqual(HOOK);
    expect(bench.w.processes.ran().map((one) => one.program)).toEqual([
      EXECUTABLE,
    ]);
  });

  test("the taped ask for a file write is judged as an edit of that file", async () => {
    const { judge, judged } = judging(ALLOWS);
    const bench = await launchedOn(fake(), plan({}), HANDSHAKE, judge);
    const frame = JSON.parse(TAPE.writeAsked) as Fields;
    expect(await asked(bench, 2, frame.params as Fields)).toEqual(ONCE);
    expect(judged.map((one) => one.call)).toMatchObject([
      {
        tool: "/work/app/note.txt",
        call: "edit",
        input: { filepath: "/work/app/note.txt" },
        subject: "/work/app/note.txt",
      },
    ]);
  });

  test("a command the gate refuses, a judge that fails, answers nothing Tend knows or is missing is rejected, and its tool then closes blocked", async () => {
    const judges: readonly (readonly [string, Judge])[] = [
      ["refuses", async () => ({ kind: "refuse", reason: "not today" })],
      ["rejects", () => Promise.reject(new Error("the gate fell over"))],
      [
        "throws",
        () => {
          throw new Error("the gate fell over");
        },
      ],
      ...[undefined, null, true, "allow", {}, { kind: "allowed" }].map(
        (answer): readonly [string, Judge] => [
          `answers ${JSON.stringify(answer)}`,
          async () => answer as never,
        ],
      ),
      ["is missing", undefined as unknown as Judge],
    ];
    for (const [how, judge] of judges) {
      const bench = await launchedOn(fake(), plan({}), HANDSHAKE, judge);
      await bench.running.deliver(prompt("deny it"));
      expect([how, await asked(bench, 1, permission({}))]).toEqual([
        how,
        REJECT,
      ]);
      await bench.talk.program.says.write(lineBytes(TAPE.rejected));
      const closed = (await eventsUntil(bench, "item-closed")).at(-1);
      expect(closed).toEqual({
        kind: "item-closed",
        item: itemRef("call_fake_1"),
        outcome: {
          kind: "blocked",
          why: "Tend's gate declined OpenCode's ask for it",
        },
      });
    }
  });

  test("a judge that has not answered within its patience is told to stop and the ask is rejected, though it answers later", async () => {
    const late = Promise.withResolvers<GateAnswer>();
    const { judge, judged } = judging(() => late.promise);
    const bench = await launchedOn(fake(), plan({}), HANDSHAKE, judge);
    const answer = asked(bench, 101, permission({}));
    await settled(() => judged.length === 1);
    bench.w.clock.advance(ASK_PATIENCE_MS - 1);
    expect(judged[0]!.signal.aborted).toBe(false);
    expect(bench.talk.sent.some((frame) => frame.id === 101)).toBe(false);
    bench.w.clock.advance(1);
    expect(judged[0]!.signal.aborted).toBe(true);
    late.resolve({ kind: "allow" });
    expect(await answer).toEqual(REJECT);
  });

  test("an allow that meets the end of patience lets the call run only when it was acted on first", async () => {
    const seen = new Set<boolean>();
    for (let ticks = 0; ticks < 16; ticks += 1) {
      const allow = Promise.withResolvers<GateAnswer>();
      const { judge, judged } = judging(() => allow.promise);
      const bench = await launchedOn(fake(), plan({}), HANDSHAKE, judge);
      const answer = asked(bench, 1, permission({}));
      await settled(() => judged.length === 1);
      allow.resolve({ kind: "allow" });
      for (let tick = 0; tick < ticks; tick += 1) await Promise.resolve();
      bench.w.clock.advance(ASK_PATIENCE_MS);
      const { aborted } = judged[0]!.signal;
      expect([ticks, await answer]).toEqual([ticks, aborted ? REJECT : ONCE]);
      seen.add(aborted);
    }
    expect(seen.size).toBe(2);
  });

  test("an answer in time leaves no patience running", async () => {
    const { judge, judged } = judging(ALLOWS);
    const bench = await launchedOn(fake(), plan({}), HANDSHAKE, judge);
    expect(await asked(bench, 1, permission({}))).toEqual(ONCE);
    bench.w.clock.advance(ASK_PATIENCE_MS);
    expect(judged[0]!.signal.aborted).toBe(false);
  });

  test("a Stop cancels every ask that waits and tells its judge, and an allow that comes after says nothing more", async () => {
    const late = Promise.withResolvers<GateAnswer>();
    const { judge, judged } = judging(() => late.promise);
    const bench = await launchedOn(fake(), plan({}), HANDSHAKE, judge);
    await bench.running.deliver(prompt("two at once"));
    const waiting = [
      asked(bench, 1, permission({})),
      asked(bench, 2, permission({})),
    ];
    await settled(() => judged.length === 2);
    expect(await bench.running.stop()).toEqual({ kind: "accepted" });
    late.resolve({ kind: "allow" });
    expect(await Promise.all(waiting)).toEqual([CANCELLED, CANCELLED]);
    expect(judged.map((one) => one.signal.aborted)).toEqual([true, true]);
    expect(await asked(bench, 3, permission({ options: [] }))).toEqual(
      CANCELLED,
    );
    expect(
      bench.talk.sent
        .filter((frame) => frame.method === undefined)
        .map((frame) => frame.id),
    ).toEqual([1, 2, 3]);
  });

  test("asks nobody can read, met by a Stop at any moment, are answered and leave no rejection behind", async () => {
    const unheard: unknown[] = [];
    const hear = (error: unknown): void => void unheard.push(error);
    process.on("unhandledRejection", hear);
    try {
      for (let ticks = 0; ticks < 40; ticks += 1) {
        const { judge, judged } = judging(ALLOWS);
        const bench = await launchedOn(fake(), plan({}), HANDSHAKE, judge);
        await bench.running.deliver(prompt("run it"));
        const unread = { toolCallId: "call_unread", title: "", kind: "" };
        const ids = [1, 2, 3, 4, 5];
        const answers = ids.map((id) =>
          bench.talk.sentWith(
            (frame) => frame.id === id && frame.method === undefined,
          ),
        );
        const lines = ids.map((id) =>
          JSON.stringify({
            jsonrpc: "2.0",
            id,
            method: "session/request_permission",
            params: permission({ toolCall: unread }),
          }),
        );
        const written = bench.talk.program.says.write(
          lineBytes(lines.join("\n")),
        );
        for (let tick = 0; tick < ticks; tick += 1) await Promise.resolve();
        await bench.running.stop();
        await written;
        for (const answer of answers)
          expect([REJECT, CANCELLED]).toContainEqual(
            (await answer).result as typeof REJECT,
          );
        expect(judged).toEqual([]);
      }
      await settled(() => true);
      expect(unheard).toEqual([]);
    } finally {
      process.off("unhandledRejection", hear);
    }
  });

  test("a judge still asked when OpenCode ends, or when Tend ends the run, is told to stop", async () => {
    for (const how of ["exits", "ended"] as const) {
      const { judge, judged } = judging(never);
      const w = fake();
      const life = new AbortController();
      const launch = made(w, judge).launch(plan({}), life.signal);
      const talk = talking(await w.processes.piped(), HANDSHAKE);
      expect((await launch).kind).toBe("running");
      await talk.say({
        id: 1,
        method: "session/request_permission",
        params: permission({}),
      });
      await settled(() => judged.length === 1);
      if (how === "ended") life.abort();
      else await talk.program.says.close();
      await settled(() => judged[0]!.signal.aborted);
      expect(
        talk.sent.some(
          (frame) => JSON.stringify(frame.result) === JSON.stringify(ONCE),
        ),
      ).toBe(false);
    }
  });

  test("asks that wait together each hear their own answer, whichever comes first", async () => {
    const answers = new Map<string, (answer: GateAnswer) => void>();
    const { judge, judged } = judging((_hook, call) => {
      const one = Promise.withResolvers<GateAnswer>();
      answers.set(call.subject!, one.resolve);
      return one.promise;
    });
    const bench = await launchedOn(fake(), plan({}), HANDSHAKE, judge);
    const ask = (id: number, command: string): Promise<unknown> =>
      asked(
        bench,
        id,
        permission({
          toolCall: {
            toolCallId: `call_${id}`,
            title: command,
            kind: "execute",
            rawInput: { command },
          },
        }),
      );
    const waiting = [ask(1, "first"), ask(2, "second")];
    await settled(() => judged.length === 2);
    answers.get("second")!({ kind: "allow" });
    expect(await waiting[1]).toEqual(ONCE);
    answers.get("first")!({ kind: "refuse", reason: "no" });
    expect(await waiting[0]).toEqual(REJECT);
  });

  test("an ask Tend cannot read is rejected without asking, and one that offers no way to reject is cancelled, never allowed", async () => {
    const cases: readonly (readonly [Fields, unknown])[] = [
      [{ toolCall: "printf hi" }, REJECT],
      [
        { toolCall: { toolCallId: "call_unnamed", title: "", kind: "" } },
        REJECT,
      ],
      [{ options: OPTIONS.slice(1) }, REJECT],
      [{ options: OPTIONS.slice(0, 2) }, CANCELLED],
      [{ options: [] }, CANCELLED],
    ];
    for (const [change, answer] of cases) {
      const { judge, judged } = judging(ALLOWS);
      const bench = await launchedOn(fake(), plan({}), HANDSHAKE, judge);
      expect([change, await asked(bench, 1, permission(change))]).toEqual([
        change,
        answer,
      ]);
      expect(judged).toEqual([]);
    }
  });

  test("an ask whose input is nested too deep to write is rejected and no judge is asked", async () => {
    const deep = "[".repeat(200_000) + "]".repeat(200_000);
    for (const kind of ["other", "edit"]) {
      const { judge, judged } = judging(ALLOWS);
      const bench = await launchedOn(fake(), plan({}), HANDSHAKE, judge);
      const frame = JSON.stringify({
        jsonrpc: "2.0",
        id: 5,
        method: "session/request_permission",
        params: permission({
          toolCall: {
            toolCallId: "call_deep",
            title: "todo",
            kind,
            rawInput: { path: "/work/a.ts", deep: "DEEP" },
          },
        }),
      });
      await bench.talk.program.says.write(
        lineBytes(frame.replace('"DEEP"', deep)),
      );
      expect(await replyTo(bench, 5)).toEqual(REJECT);
      expect(judged).toEqual([]);
    }
  });

  test("an ask nested deeper than the gate's own door could read is rejected before it reaches the judge, and one at the bound is judged", async () => {
    for (const [extra, answer] of [
      [0, ONCE],
      [1, REJECT],
    ] as const) {
      const { judge, judged } = judging(ALLOWS);
      const bench = await launchedOn(fake(), plan({}), HANDSHAKE, judge);
      const nested = DEEPEST_INPUT - 1 + extra;
      const deep = "[".repeat(nested) + "]".repeat(nested);
      const frame = JSON.stringify({
        jsonrpc: "2.0",
        id: 6,
        method: "session/request_permission",
        params: permission({
          toolCall: {
            toolCallId: "call_nested",
            title: "todo",
            kind: "edit",
            rawInput: { path: "/work/a.ts", deep: "DEEP" },
          },
        }),
      });
      await bench.talk.program.says.write(
        lineBytes(frame.replace('"DEEP"', deep)),
      );
      expect(await replyTo(bench, 6)).toEqual(answer);
      expect(judged.length).toBe(extra === 0 ? 1 : 0);
    }
  });

  test("a reject-always is taken when it is the only way to reject", async () => {
    const bench = await launched();
    const options = [
      OPTIONS[0],
      { optionId: "never", kind: "reject_always", name: "Always reject" },
    ];
    expect(await asked(bench, 1, permission({ options }))).toEqual({
      outcome: { outcome: "selected", optionId: "never" },
    });
  });

  test("a file or terminal request, a capability Tend never declared, is refused at once as the old app did", async () => {
    const bench = await launched();
    const frame = JSON.parse(TAPE.fileAsked) as Fields;
    expect(
      await asked(bench, 3, frame.params as Fields, "fs/write_text_file"),
    ).toEqual({
      code: -32601,
      message: "Tend does not serve fs/write_text_file",
    });
    expect(await asked(bench, 7, { command: "ls" }, "terminal/create")).toEqual(
      { code: -32601, message: "Tend does not serve terminal/create" },
    );
  });
});

const raisedOn = async (bench: Bench): Promise<ProgramEvent[]> => {
  const seen: ProgramEvent[] = [];
  for (;;) {
    const event = await nextEvent(bench);
    seen.push(event);
    if (event.kind === "asked") return seen;
  }
};

const backOn = async (bench: Bench): Promise<ProgramEvent[]> => {
  const seen: ProgramEvent[] = [];
  for (;;) {
    const event = await nextEvent(bench);
    seen.push(event);
    if (event.kind === "ask-taken-back" || event.kind === "exited") return seen;
  }
};

const replyTo = async (bench: Bench, id: number): Promise<unknown> => {
  const reply = await bench.talk.sentWith(
    (frame) => frame.id === id && frame.method === undefined,
  );
  return reply.result ?? reply.error;
};

describe("what OpenCode asks that Tend cannot show is the person's to dismiss (from opencode-transport.test.ts)", () => {
  test("it is an ask with nothing to pick, titled with what OpenCode asked for, and its dismissal declines on its id as the old app did", async () => {
    const bench = await launched();
    await bench.talk.say({
      id: 8,
      method: "session/elicitation",
      params: { message: "Which repo?" },
    });
    expect((await raisedOn(bench)).at(-1)).toEqual({
      kind: "asked",
      asked: {
        id: askedId("8"),
        title:
          'OpenCode raised "session/elicitation", which Tend cannot show. Dismiss it here; OpenCode hears that you declined.',
        questions: [],
        deadlineMs: null,
      },
    });
    expect(bench.talk.sent.some((frame) => frame.id === 8)).toBe(false);
    expect(
      await bench.running.answer(askedId("8"), {
        kind: "replies",
        replies: [],
      }),
    ).toEqual({
      kind: "refused",
      why: "this question cannot be shown, so it can only be dismissed",
    });
    expect(
      await bench.running.answer(askedId("8"), { kind: "dismissed" }),
    ).toEqual({ kind: "taken" });
    expect(await replyTo(bench, 8)).toEqual({
      code: -32601,
      message:
        "The person declined session/elicitation, which Tend could not show them.",
    });
    expect(
      await bench.running.answer(askedId("8"), { kind: "dismissed" }),
    ).toEqual({
      kind: "not-waiting",
      why: "OpenCode no longer waits on the question 8",
    });
  });

  test("the turn's end takes it back before the turn ends, declining it on its id", async () => {
    const bench = await launched();
    await bench.running.deliver(prompt("hello there"));
    const turn = await bench.talk.sentWith(
      (frame) => frame.method === "session/prompt",
    );
    await bench.talk.say({ id: 9, method: "session/elicitation", params: {} });
    await raisedOn(bench);
    await bench.talk.say({
      id: turn.id,
      result: {
        stopReason: "end_turn",
        usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
      },
    });
    const seen = await eventsUntil(bench, "turn-ended");
    expect(
      seen
        .map((event) => event.kind)
        .filter((kind) => kind === "ask-taken-back" || kind === "turn-ended"),
    ).toEqual(["ask-taken-back", "turn-ended"]);
    expect(await replyTo(bench, 9)).toEqual({
      code: -32601,
      message:
        "The person declined session/elicitation, which Tend could not show them.",
    });
  });

  test("cards the person picked reach OpenCode in the text block under [tend selection]", async () => {
    const bench = await launched();
    await bench.running.deliver({
      ...prompt("what are these?"),
      pointed: ["Plan"],
    });
    const turn = await bench.talk.sentWith(
      (frame) => frame.method === "session/prompt",
    );
    expect(
      (turn.params as { readonly prompt: readonly unknown[] }).prompt,
    ).toEqual([
      { type: "text", text: "what are these?\n\n[tend selection]\n- Plan" },
    ]);
  });

  test("a stop and the exit take it back", async () => {
    const bench = await launched();
    await bench.running.deliver(prompt("hello there"));
    await bench.talk.sentWith((frame) => frame.method === "session/prompt");
    await bench.talk.say({ id: 10, method: "session/elicitation", params: {} });
    await raisedOn(bench);
    await bench.running.stop();
    expect((await backOn(bench)).at(-1)).toEqual({
      kind: "ask-taken-back",
      id: askedId("10"),
      because: "stopped",
    });
    await bench.talk.say({ id: 11, method: "session/elicitation", params: {} });
    await raisedOn(bench);
    bench.w.processes.end(bench.talk.program.group, { kind: "code", code: 0 });
    expect((await backOn(bench)).at(-1)).toEqual({
      kind: "ask-taken-back",
      id: askedId("11"),
      because: "exited",
    });
  });
});

describe("words delivered to a running OpenCode", () => {
  test("a prompt is a turn on the conversation, which starts at the first thing OpenCode sends for it and not at what it sends of its own accord; mid-turn a prompt is busy, and a steer, a queue or a follow-up is not taken", async () => {
    const bench = await launched();
    await nextEvent(bench);
    await nextEvent(bench);
    expect(await bench.running.deliver(prompt("hello there"))).toEqual({
      kind: "taken",
    });
    for (const line of [TAPE.commands, TAPE.usage, TAPE.said])
      await bench.talk.program.says.write(lineBytes(line));
    expect(
      (await eventsUntil(bench, "text-delta")).map((event) => event.kind),
    ).toEqual([
      "commands",
      "facts",
      "turn-started",
      "item-opened",
      "text-delta",
    ]);
    const turn = await bench.talk.sentWith(
      (frame) => frame.method === "session/prompt",
    );
    expect(turn.params).toEqual({
      sessionId: OPENED,
      prompt: [{ type: "text", text: "hello there" }],
    });
    expect(await bench.running.deliver(prompt("again"))).toEqual({
      kind: "busy",
    });
    for (const mode of ["steer", "queue", "followUp"] as const)
      expect(await bench.running.deliver(words("then", mode))).toEqual({
        kind: "unsupported",
        mode,
      });
  });

  test("a prompt OpenCode sent nothing for before it ended starts no turn, so its words are known to be unread", async () => {
    const bench = await launched();
    await bench.running.deliver(prompt("hello there"));
    await bench.talk.program.says.write(lineBytes(TAPE.commands));
    await bench.talk.program.says.close();
    bench.w.processes.end(bench.talk.program.group, { kind: "code", code: 1 });
    expect(
      (await eventsUntil(bench, "exited")).map((event) => event.kind),
    ).toEqual(["launched", "resumable", "commands", "exited"]);
  });

  test("the taped turn is the reply's words growing, closed when OpenCode answers the prompt, with its usage, then the end; the next prompt is taken", async () => {
    const bench = await launched();
    await nextEvent(bench);
    await nextEvent(bench);
    await bench.running.deliver(prompt("hello there"));
    const turn = await bench.talk.sentWith(
      (frame) => frame.method === "session/prompt",
    );
    for (const line of [TAPE.commands, TAPE.said, TAPE.saidMore, TAPE.usage])
      await bench.talk.program.says.write(lineBytes(line));
    await bench.talk.say({
      id: turn.id,
      result: {
        stopReason: "end_turn",
        usage: { inputTokens: 120, outputTokens: 12, totalTokens: 132 },
      },
    });
    const message = itemRef("msg_0aacc952c001XDoO0QYo1LLV4h.message");
    expect(await eventsUntil(bench, "turn-ended")).toEqual([
      {
        kind: "commands",
        commands: [
          {
            name: "customize-opencode",
            description:
              "Use ONLY when the user is editing or creating opencode's own configura",
            kind: "unsaid",
          },
          {
            name: "init",
            description: "guided AGENTS.md setup",
            kind: "unsaid",
          },
          {
            name: "review",
            description:
              "review changes [commit|branch|pr], defaults to uncommitted",
            kind: "unsaid",
          },
        ],
      },
      { kind: "turn-started" },
      { kind: "item-opened", item: message, what: { kind: "message" } },
      { kind: "text-delta", item: message, text: "You said: " },
      { kind: "item-opened", item: message, what: { kind: "message" } },
      { kind: "text-delta", item: message, text: "hello there" },
      {
        kind: "facts",
        facts: [
          {
            id: "context",
            label: "context",
            value: "120 / 128k (0%)",
            gauge: { used: 120, size: 128_000, percent: 0 },
          },
        ],
      },
      { kind: "item-closed", item: message, outcome: { kind: "done" } },
      { kind: "usage", inputTokens: 120, outputTokens: 12 },
      { kind: "turn-ended" },
    ]);
    expect(await bench.running.deliver(prompt("next"))).toEqual({
      kind: "taken",
    });
  });

  test("images go as OpenCode's own image blocks after the words, other files as resource links with no manifest, and files alone ask it to look", async () => {
    const image = {
      name: "dot.png",
      mimeType: "image/png",
      sizeBytes: 68,
      path: "/work/app/dot.png",
      base64: "AQID",
    };
    const note = {
      name: "note.txt",
      mimeType: "text/plain",
      sizeBytes: 7,
      path: "/work/app/note.txt",
      base64: null,
    };
    const bench = await launched();
    await bench.running.deliver({
      text: "look at this",
      mode: "prompt",
      pointed: [],
      attachments: [image, note],
    });
    expect(
      (
        (
          await bench.talk.sentWith(
            (frame) => frame.method === "session/prompt",
          )
        ).params as Fields
      ).prompt,
    ).toEqual([
      { type: "text", text: "look at this" },
      { type: "image", data: "AQID", mimeType: "image/png" },
      {
        type: "resource_link",
        uri: "file:///work/app/note.txt",
        name: "note.txt",
        mimeType: "text/plain",
        size: 7,
      },
    ]);
    const alone = await launched();
    await alone.running.deliver({
      text: "",
      mode: "prompt",
      pointed: [],
      attachments: [note],
    });
    expect(
      (
        (
          await alone.talk.sentWith(
            (frame) => frame.method === "session/prompt",
          )
        ).params as Fields
      ).prompt,
    ).toEqual([
      { type: "text", text: "Please inspect the attached files." },
      {
        type: "resource_link",
        uri: "file:///work/app/note.txt",
        name: "note.txt",
        mimeType: "text/plain",
        size: 7,
      },
    ]);
  });

  test("more than eight files or a fifth image is refused in words, and OpenCode says its limits", async () => {
    const bench = await launched();
    const image = {
      name: "dot.png",
      mimeType: "image/png",
      sizeBytes: 68,
      path: "/work/app/dot.png",
      base64: "AQID",
    };
    expect(
      await bench.running.deliver({
        text: "x",
        mode: "prompt",
        pointed: [],
        attachments: Array.from({ length: 9 }, (_, at) => ({
          ...image,
          name: `f${at}`,
          mimeType: "text/plain",
          base64: null,
        })),
      }),
    ).toEqual({
      kind: "refused",
      why: "A prompt can carry at most 8 attachments.",
    });
    expect(
      await bench.running.deliver({
        text: "x",
        mode: "prompt",
        pointed: [],
        attachments: Array.from({ length: 5 }, () => image),
      }),
    ).toEqual({
      kind: "refused",
      why: "A prompt can carry at most four images of at most 8 MiB each.",
    });
    expect(made(fake()).limits()).toEqual({ attachments: 8, images: 4 });
  });

  test("a turn OpenCode answers with an error ends in its words, and an ask still standing is answered cancelled", async () => {
    const { judge, judged } = judging(never);
    const bench = await launchedOn(fake(), plan({}), HANDSHAKE, judge);
    await nextEvent(bench);
    await nextEvent(bench);
    await bench.running.deliver(prompt("run it"));
    const turn = await bench.talk.sentWith(
      (frame) => frame.method === "session/prompt",
    );
    await bench.talk.say({
      id: 0,
      method: "session/request_permission",
      params: permission({}),
    });
    await settled(() => judged.length === 1);
    await bench.talk.say({
      id: turn.id,
      error: {
        code: -32603,
        message: "Internal error: the provider went away",
      },
    });
    const events = await eventsUntil(bench, "turn-ended");
    expect(events.slice(-2)).toEqual([
      {
        kind: "item-closed",
        item: itemRef("turn-1.failed"),
        outcome: {
          kind: "failed",
          why: "Internal error: the provider went away",
        },
      },
      { kind: "turn-ended" },
    ]);
    expect(
      (await bench.talk.sentWith((frame) => frame.id === 0)).result,
    ).toEqual(CANCELLED);
  });
});

describe("a stop", () => {
  test("between turns says nothing was running; mid-turn it cancels the conversation's turn, answers a standing ask cancelled, and the turn ends with what was open stopped", async () => {
    const { judge, judged } = judging(never);
    const bench = await launchedOn(fake(), plan({}), HANDSHAKE, judge);
    await nextEvent(bench);
    await nextEvent(bench);
    expect(await bench.running.stop()).toEqual({ kind: "nothing-running" });
    await bench.running.deliver(prompt("run it"));
    const turn = await bench.talk.sentWith(
      (frame) => frame.method === "session/prompt",
    );
    for (const line of [TAPE.said, TAPE.bashOpened])
      await bench.talk.program.says.write(lineBytes(line));
    await bench.talk.say({
      id: 4,
      method: "session/request_permission",
      params: permission({}),
    });
    await settled(() => judged.length === 1);
    expect(await bench.running.stop()).toEqual({ kind: "accepted" });
    expect(
      (await bench.talk.sentWith((frame) => frame.method === "session/cancel"))
        .params,
    ).toEqual({ sessionId: OPENED });
    expect(
      (await bench.talk.sentWith((frame) => frame.id === 4)).result,
    ).toEqual(CANCELLED);
    await bench.talk.program.says.write(lineBytes(TAPE.aborted));
    await bench.talk.say({
      id: turn.id,
      result: {
        stopReason: "cancelled",
        usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      },
    });
    const closed = (await eventsUntil(bench, "turn-ended")).filter(
      (event) => event.kind === "item-closed",
    );
    expect(closed).toEqual([
      {
        kind: "item-closed",
        item: itemRef("msg_0aacc952c001XDoO0QYo1LLV4h.message"),
        outcome: { kind: "done" },
      },
      {
        kind: "item-closed",
        item: itemRef("call_fake_1"),
        outcome: { kind: "stopped" },
      },
    ]);
    expect(bench.talk.sent.filter((frame) => frame.id === 4)).toHaveLength(1);
    expect(await bench.running.stop()).toEqual({ kind: "nothing-running" });
  });
});

describe("an OpenCode that ends", () => {
  test("has exited with its code, and takes nothing more", async () => {
    const bench = await launched();
    await bench.running.deliver(prompt("go"));
    await bench.talk.sentWith((frame) => frame.method === "session/prompt");
    await bench.talk.program.says.close();
    bench.w.processes.end(bench.talk.program.group, { kind: "code", code: 3 });
    expect((await eventsUntil(bench, "exited")).at(-1)).toEqual({
      kind: "exited",
      code: 3,
    });
    expect(await bench.running.deliver(prompt("hello?"))).toEqual({
      kind: "gone",
      beforeSend: true,
    });
    expect(await bench.running.stop()).toEqual({ kind: "nothing-running" });
  });
});

const listingOn = async (
  w: FakeWorld,
  signal: AbortSignal = new AbortController().signal,
  version: string | null = "1.18.32",
  versionCode = 0,
) => {
  const asking = made(w).models(signal);
  const probe = await w.processes.piped();
  if (version !== null)
    await probe.says.write(new TextEncoder().encode(`${version}\n`));
  await probe.says.close();
  w.processes.end(probe.group, { kind: "code", code: versionCode });
  const program = await w.processes.piped();
  return { asking, program };
};

const listed = async (
  w: FakeWorld,
  text: string,
  code = 0,
  version: string | null = "1.18.32",
  versionCode = 0,
) => {
  const { asking, program } = await listingOn(
    w,
    new AbortController().signal,
    version,
    versionCode,
  );
  await program.says.write(new TextEncoder().encode(text));
  await program.says.close();
  w.processes.end(program.group, { kind: "code", code });
  return asking;
};

describe("OpenCode's models", () => {
  test("probes --version and runs `--pure models` on 1.x, `models --standalone` on 2.x, and `models` when unknown; one provider/model a line with the person's configured model preferred", async () => {
    const w1 = fake({ model: "anthropic/claude-sonnet-4-5" });
    expect<unknown>(
      await listed(
        w1,
        "anthropic/claude-sonnet-4-5\nopenai/gpt-5\n\nopencode/big-pickle\n",
        0,
        "1.18.32",
      ),
    ).toEqual({
      kind: "listed",
      models: [
        {
          id: "anthropic/claude-sonnet-4-5",
          name: "anthropic/claude-sonnet-4-5",
          efforts: [],
          defaultEffort: null,
          preferred: true,
          ...UNSAID,
          route: "anthropic",
        },
        {
          id: "openai/gpt-5",
          name: "openai/gpt-5",
          efforts: [],
          defaultEffort: null,
          preferred: false,
          ...UNSAID,
          route: "openai",
        },
        {
          id: "opencode/big-pickle",
          name: "opencode/big-pickle",
          efforts: [],
          defaultEffort: null,
          preferred: false,
          ...UNSAID,
          route: "opencode",
        },
      ],
    });
    const [probe1, ran1] = w1.processes.ran();
    expect(probe1?.args).toEqual(["--version"]);
    expect([
      ran1?.program,
      ran1?.args,
      ran1?.cwd,
      Object.keys(Object.fromEntries(ran1!.env)).sort(),
    ]).toEqual([
      EXECUTABLE,
      ["--pure", "models"],
      "/",
      ["GITHUB_TOKEN", "HOME", "OPENCODE_CONFIG_CONTENT", "PATH"],
    ]);
    expect(w1.processes.live()).toEqual([]);

    const w2 = fake({
      model: { providerID: "opencode", model: "deepseek-v4.1-flash-free" },
    });
    expect<unknown>(
      await listed(
        w2,
        "opencode/deepseek-v4.1-flash-free\nopenai/gpt-5\n",
        0,
        "opencode v2.4.2",
      ),
    ).toEqual({
      kind: "listed",
      models: [
        {
          id: "opencode/deepseek-v4.1-flash-free",
          name: "opencode/deepseek-v4.1-flash-free",
          efforts: [],
          defaultEffort: null,
          preferred: true,
          ...UNSAID,
          route: "opencode",
        },
        {
          id: "openai/gpt-5",
          name: "openai/gpt-5",
          efforts: [],
          defaultEffort: null,
          preferred: false,
          ...UNSAID,
          route: "openai",
        },
      ],
    });
    expect(w2.processes.ran().map((one) => one.args)).toEqual([
      ["--version"],
      ["models", "--standalone"],
    ]);

    const wUnknown = fake();
    expect<unknown>(await listed(wUnknown, "a/b\n", 0, null, 1)).toMatchObject({
      kind: "listed",
      models: [{ id: "a/b", preferred: false }],
    });
    expect(wUnknown.processes.ran().map((one) => one.args)).toEqual([
      ["--version"],
      ["models"],
    ]);
  });

  test("a line that is not a provider/model, a model listed twice, an empty list, a list past the bound, or an OpenCode that fails is unavailable in words", async () => {
    expect(await listed(fake(), "a/b\nnot a model\n")).toEqual({
      kind: "unavailable",
      why: "OpenCode's list of models does not read: line 2 is not a provider/model",
    });
    expect(await listed(fake(), "a/b\na/b\n")).toEqual({
      kind: "unavailable",
      why: "OpenCode's list of models does not read: OpenCode listed a/b twice",
    });
    expect(await listed(fake(), "\n")).toEqual({
      kind: "unavailable",
      why: "OpenCode listed no models",
    });
    const many = Array.from({ length: 513 }, (_, at) => `p/m${at}`).join("\n");
    expect(await listed(fake(), many)).toEqual({
      kind: "unavailable",
      why: "OpenCode listed 513 models, more than the 512 Tend keeps",
    });
    expect(await listed(fake(), "a/b\n", 1)).toEqual({
      kind: "unavailable",
      why: "OpenCode did not list its models (exit status 1)",
    });
  });

  test("an OpenCode that is not there, says too much, is too slow, or is no longer wanted is unavailable in words", async () => {
    expect(
      await opencode(fakeWorld(FAKE_START).world, {
        name: OPENCODE,
        executable: EXECUTABLE,
        judge: noJudge,
      }).models(new AbortController().signal),
    ).toEqual({ kind: "unavailable", why: `OpenCode is not at ${EXECUTABLE}` });
    const loud = await listingOn(fake());
    await loud.program.says.write(
      new Uint8Array(MODELS_BYTES_AT_MOST + 1).fill(0x61),
    );
    expect(await loud.asking).toEqual({
      kind: "unavailable",
      why: "OpenCode said more than 1 MiB without listing its models",
    });
    const slowly = fake();
    const slow = await listingOn(slowly);
    await settled(() => true);
    slowly.clock.advance(MODELS_WITHIN_MS);
    expect(await slow.asking).toEqual({
      kind: "unavailable",
      why: "OpenCode did not list its models within 15 s",
    });
    const cancel = new AbortController();
    const cancelled = await listingOn(fake(), cancel.signal);
    cancel.abort();
    expect(await cancelled.asking).toEqual({
      kind: "unavailable",
      why: "the ask for OpenCode's models was cancelled",
    });
  });
});

const world = realWorld();
const base = (world.env.var("TMPDIR") ?? "/tmp").replace(/\/+$/, "");

const worldWith = (extra: Readonly<Record<string, string>>) => ({
  ...world,
  env: {
    var: (name: string) =>
      Object.hasOwn(extra, name) ? extra[name]! : world.env.var(name),
    vars: () => ({ ...world.env.vars(), ...extra }),
  },
});

const onStandIn = (version: "1" | "2" = "1") =>
  opencode(worldWith({ OPENCODE_STAND_IN_VERSION: version }), {
    name: OPENCODE,
    executable: STAND_IN,
    judge: noJudge,
  });

for (const [version, agentVersion] of [
  ["1", "1.18.31"],
  ["2", "2.4.2"],
] as const) {
  describe(`OpenCode ${version}.x on the stand-in`, () => {
    test("a conversation that ran a turn is reopened by its token, and one OpenCode never kept is refused as missing", async () => {
      const root = `${base}/tend-opencode-resume-${world.ids.mint()}`;
      await world.files.createDirAll(`${root}/work`);
      const end = new AbortController();
      const resuming = (resume: LaunchPlan["resume"]): LaunchPlan => ({
        ...plan({}),
        cwd: `${root}/work`,
        folder: `${root}/run`,
        skills: [],
        mcp: {
          command: "/nonexistent/tend-helper",
          args: ["mcp"],
          env: { TEND_TENDY_TOKEN: SECRET },
        },
        hook: { command: "/nonexistent/tend-helper", args: ["hook"], env: {} },
        resume,
      });
      let token = "";
      try {
        const first = await onStandIn(version).launch(
          resuming(null),
          end.signal,
        );
        if (first.kind !== "running") throw new Error(JSON.stringify(first));
        const events = first.running.events()[Symbol.asyncIterator]();
        expect(await first.running.deliver(prompt("hello"))).toEqual({
          kind: "taken",
        });
        for (
          let event = await events.next();
          event.done !== true && event.value.kind !== "turn-ended";
          event = await events.next()
        ) {
          if (event.value.kind === "resumable") token = event.value.token;
        }
        const again = await onStandIn(version).launch(
          resuming({ kind: "continue", token: resumeToken(token) }),
          end.signal,
        );
        expect(again.kind).toBe("running");
        const lost = await onStandIn(version).launch(
          resuming({
            kind: "continue",
            token: resumeToken(`ses_${"0".repeat(32)}`),
          }),
          end.signal,
        );
        expect(lost).toEqual({
          kind: "missing",
          why: `OpenCode ${agentVersion} could not reopen its conversation ses_${"0".repeat(32)}: Internal error: OpenCode service failure`,
        });
      } finally {
        end.abort();
        await world.files.remove(root);
        if (token !== "")
          await rm(`${tmpdir()}/tend-opencode-stand-in/${token}`, {
            force: true,
          });
      }
    }, 30_000);

    test("lists its models", async () => {
      expect<unknown>(
        await onStandIn(version).models(new AbortController().signal),
      ).toMatchObject({
        kind: "listed",
        models: [
          { id: "stand-in/large" },
          { id: "stand-in/small" },
          { id: "other/echo" },
        ],
      });
    });
  });

  programContract(`OpenCode ${version}.x on the stand-in`, () => ({
    program: onStandIn(version),
    routes: [route("stand-in/large"), route("stand-in/small")],
    world,
    base,
  }));
}

const filteredLaunch = async (w: FakeWorld, version: string) => {
  w.processes.scriptArgs(EXECUTABLE, ["--version"], {
    kind: "ends",
    output: said(version),
  });
  return launchedOn(
    w,
    plan({ withoutMcp: [{ name: "alias", host: "notes.example" }] }),
  );
};

test("OpenCode 1.x keeps its existing inline servers beside a launch-only disabled entry", async () => {
  const w = fake({
    mcp: { other: { type: "remote", url: "https://other.example" } },
  });
  const bench = await filteredLaunch(w, "1.18.32");
  expect(configOf(bench).mcp).toEqual({
    alias: { enabled: false },
    other: { type: "remote", url: "https://other.example" },
  });
});

test("OpenCode receives the approved host in its private layer, keeping unrelated inline servers", async () => {
  const w = fake();
  w.env.set(
    "OPENCODE_CONFIG_CONTENT",
    JSON.stringify({
      mcp: {
        servers: { other: { type: "remote", url: "https://other.example" } },
      },
    }),
  );
  const bench = await filteredLaunch(w, "opencode v2.5.1");
  expect(configOf(bench).mcp).toEqual({
    servers: {
      alias: { type: "remote", url: "https://notes.example/", disabled: true },
      other: { type: "remote", url: "https://other.example" },
    },
  });
});

test("OpenCode 2.x keeps a legacy server named servers when another connection is turned off", async () => {
  const other = { type: "remote", url: "https://other.example" };
  const w = fake({
    mcp: {
      servers: other,
      alias: { type: "remote", url: "https://notes.example" },
    },
  });
  const bench = await filteredLaunch(w, "opencode v2.5.1");
  expect(configOf(bench).mcp).toEqual({
    servers: {
      servers: other,
      alias: { type: "remote", url: "https://notes.example/", disabled: true },
    },
  });
});
