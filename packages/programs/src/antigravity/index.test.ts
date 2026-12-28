import { describe, expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import {
  ModelId,
  SkillName,
  type ProgramCall,
  type Skill,
} from "../../../protocol/src/index";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
  type PipedProgram,
} from "../../../world/src/fake";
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
  prompt,
  resumeToken,
  type Delivery,
  type LaunchPlan,
  type ProgramEvent,
  type Route,
  type Running,
} from "../index";
import { lineBytes, lines } from "../lines";
import { UNSAID } from "../models";
import { NO_SIGNS } from "../spent";
import type { Judge } from "../acp/hook";
import { ANTIGRAVITY, antigravity } from "./index";
import { GATED_ASK, prepared } from "./launch";
import { ASK_PATIENCE_MS } from "./running";

type Fields = { readonly [key: string]: unknown };

const EXECUTABLE = "/Users/ana/.gemini/bin/agy";
const BUN = "/tend/bin/bun";
const HOMES = "/tend/homes";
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
    "antigravity",
  ],
  env: { TEND_TENDY_TOKEN: SECRET },
};
const OPENED = "88b175ca-4797-491f-b73c-ddc14f0c5119";
const FORKED = "b75024ef-440e-4c46-8cbe-474070e6f102";
const SERVER = "tend_0123456789abcdef";

const route = (model: string | null, effort: string | null = null): Route => ({
  program: ANTIGRAVITY,
  credential: { kind: "own" },
  model: model === null ? null : ModelId.spelled(model),
  effort: effort === null ? null : Effort.spelled(effort),
});

const skill = (name: string): Skill => ({
  name: SkillName.spelled(name),
  body: `---\nname: ${name}\n---\nRead it all.`,
});

const plan = (change: Partial<LaunchPlan> = {}): LaunchPlan => ({
  cwd: "/work/tendy",
  folder: "/runs/run-1",
  guidance: { items: ["Your brief: read the shelf"] },
  skills: [skill("review")],
  route: route("gemini-4-neon", "high"),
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
  server: SERVER,
  withoutMcp: [],
  valuesAt: "/secrets/run-1.env",
  programTools: "all",
  project: null,
  ...change,
});

const fake = (): FakeWorld => {
  const w = fakeWorld(FAKE_START);
  w.env.set("PATH", "/usr/bin");
  w.env.set("HOME", "/Users/ana");
  w.processes.script(EXECUTABLE, { kind: "runs" });
  return w;
};

type Reply =
  | { readonly result: Fields }
  | { readonly error: { readonly code: number; readonly message: string } }
  | null;

const SESSION_CONFIG = [
  {
    id: "model",
    name: "Model",
    category: "model",
    type: "select",
    currentValue: "gemini-4-neon",
    options: [
      { value: "gemini-4-neon", name: "Gemini 4 Neon" },
      { value: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen" },
      { value: "gemini-pro-orchestrator-neon", name: "Orchestrator (Neon)" },
    ],
  },
  {
    id: "thought_level",
    name: "Thinking Level",
    category: "thought_level",
    type: "select",
    currentValue: "high",
    options: [
      { value: "low", name: "Low" },
      { value: "medium", name: "Medium" },
      { value: "high", name: "High" },
      { value: "xhigh", name: "Extra" },
    ],
  },
];

const SESSION_MODELS = {
  availableModels: [
    { modelId: "gemini-4-neon-high", name: "Gemini 4 Neon (High)" },
    { modelId: "gemini-4-neon-xhigh", name: "Gemini 4 Neon (XHigh)" },
    { modelId: "gemini-4-neon-low", name: "Gemini 4 Neon (Low)" },
    { modelId: "gemini-4-hydrogen-medium", name: "Gemini 4 Hydrogen (Medium)" },
    { modelId: "gemini-4-hydrogen-high", name: "Gemini 4 Hydrogen (High)" },
    { modelId: "gemini-pro-orchestrator-neon", name: "Orchestrator (Neon)" },
  ],
  currentModelId: "gemini-4-neon-high",
};

const HANDSHAKE: Readonly<Record<string, (params: Fields) => Reply>> = {
  initialize: () => ({
    result: {
      protocolVersion: 1,
      agentCapabilities: {
        loadSession: true,
        sessionCapabilities: { resume: {}, load: {}, fork: {} },
        _meta: { antigravity: { systemPrompt: { append: true } } },
      },
      agentInfo: { name: "Antigravity ACP Server", version: "1.5.32" },
    },
  }),
  "session/new": () => ({
    result: {
      sessionId: OPENED,
      models: SESSION_MODELS,
      configOptions: SESSION_CONFIG,
    },
  }),
  "session/resume": () => ({
    result: { models: SESSION_MODELS, configOptions: SESSION_CONFIG },
  }),
  "session/fork": () => ({
    result: {
      sessionId: FORKED,
      models: SESSION_MODELS,
      configOptions: SESSION_CONFIG,
    },
  }),
  "session/set_config_option": () => ({
    result: { configOptions: SESSION_CONFIG },
  }),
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
    { world: w.world, homes: HOMES, spent: NO_SIGNS, judge },
    {
      kind: "antigravity",
      name: ANTIGRAVITY,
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
  launching: LaunchPlan = plan(),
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

const launched = (launching: LaunchPlan = plan()): Promise<Bench> =>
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

const words = (text: string, mode: Delivery["mode"]): Delivery => ({
  text,
  mode,
  attachments: [],
  pointed: [],
});

const asked = async (
  bench: Bench,
  id: string,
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
  { optionId: "allow", kind: "allow_once", name: "Allow" },
  { optionId: "deny", kind: "reject_once", name: "Deny" },
];

describe("Antigravity launched through the world", () => {
  test("launches agy acp with run-scoped --gemini-dir, isolated settings, skills.json, and filtered mcp_config.json without writing into cwd", async () => {
    const w = fake();
    await w.files.writeAtomic(
      "/Users/ana/.gemini/AGENTS.md",
      new TextEncoder().encode("global rules"),
    );
    await w.files.writeAtomic(
      "/Users/ana/.gemini/antigravity-cli/settings.json",
      new TextEncoder().encode(
        JSON.stringify({
          theme: "dark",
          permissions: { allow: ["command(*)"], deny: ["command(rm -rf /)"] },
        }),
      ),
    );
    await w.files.writeAtomic(
      "/Users/ana/.gemini/config/skills.json",
      new TextEncoder().encode(
        JSON.stringify({ entries: [{ path: "/Users/ana/extra-skills" }] }),
      ),
    );
    await w.files.writeAtomic(
      "/Users/ana/.gemini/config/mcp_config.json",
      new TextEncoder().encode(
        JSON.stringify({
          mcpServers: {
            dup: { serverUrl: "https://dup.example/mcp" },
            keep: { serverUrl: "https://keep.example/mcp" },
          },
        }),
      ),
    );

    const bench = await launchedOn(
      w,
      plan({ withoutMcp: [{ name: "dup", host: "dup.example" }] }),
    );
    expect(bench.args).toEqual([
      "acp",
      "--disable-telemetry",
      "--gemini-dir",
      "/runs/run-1/gemini",
    ]);
    expect(bench.env.GEMINI_HOME).toBe("/runs/run-1/gemini");
    expect(bench.env.AGY_CLI_DISABLE_AUTO_UPDATE).toBe("true");
    expect(await w.files.kind("/work/tendy")).toEqual({ kind: "missing" });

    const settings = JSON.parse(
      new TextDecoder().decode(
        await w.files.read("/runs/run-1/gemini/antigravity-cli/settings.json"),
      ),
    ) as Fields;
    expect(settings.theme).toBe("dark");
    expect(settings.showThinking).toBe(true);
    expect(settings.agentMode).toBe("default");
    expect(settings.permissions).toEqual({
      allow: [],
      ask: [...GATED_ASK],
      deny: ["command(rm -rf /)"],
    });

    expect(await w.files.kind("/runs/run-1/gemini/antigravity-cli")).toEqual({
      kind: "folder",
    });
    expect(
      await w.files.kind("/runs/run-1/gemini/antigravity-cli/conversations"),
    ).toEqual({
      kind: "symlink",
      to: `${HOMES}/antigravity/app-data/conversations`,
    });
    expect(await w.files.kind("/runs/run-1/gemini/AGENTS.md")).toEqual({
      kind: "symlink",
      to: "/Users/ana/.gemini/AGENTS.md",
    });

    const skillsConfig = JSON.parse(
      new TextDecoder().decode(
        await w.files.read("/runs/run-1/gemini/config/skills.json"),
      ),
    ) as Fields;
    expect(skillsConfig.entries).toEqual([
      { path: "/Users/ana/extra-skills" },
      { path: "/runs/run-1/skills" },
    ]);
    expect(await w.files.kind("/runs/run-1/skills/review/SKILL.md")).toEqual({
      kind: "file",
    });

    const mcpConfig = JSON.parse(
      new TextDecoder().decode(
        await w.files.read("/runs/run-1/gemini/config/mcp_config.json"),
      ),
    ) as { readonly mcpServers: Record<string, Fields> };
    expect(Object.keys(mcpConfig.mcpServers)).toEqual(["keep"]);
  });

  test("sends initialize with elicitation capability and session/new with _meta.antigravity.systemPrompt.append and eagerMcpServers", async () => {
    const bench = await launched();
    expect(methods(bench.talk)).toEqual(["initialize", "session/new"]);
    expect(bench.talk.sent[0]?.params).toEqual({
      protocolVersion: 1,
      clientCapabilities: {
        fs: { readTextFile: false, writeTextFile: false },
        terminal: false,
        elicitation: { form: {} },
      },
      clientInfo: { name: "tend", version: "0.1.0" },
    });
    const opened = (bench.talk.sent[1]?.params ?? {}) as Fields;
    expect(opened.cwd).toBe("/work/tendy");
    expect(opened.mcpServers).toEqual([
      {
        name: SERVER,
        command: BUN,
        args: plan().mcp.args,
        env: [{ name: "TEND_TENDY_TOKEN", value: SECRET }],
      },
    ]);
    const meta = (
      opened._meta as {
        readonly antigravity: {
          readonly systemPrompt: { readonly append: string };
          readonly eagerMcpServers: readonly string[];
        };
      }
    ).antigravity;
    expect(meta.eagerMcpServers).toEqual([SERVER]);
    expect(meta.systemPrompt.append).toContain("Your brief: read the shelf");
    expect(meta.systemPrompt.append).toContain(`\`mcp_${SERVER}_<tool>\``);

    const first = await nextEvent(bench);
    expect(first.kind).toBe("launched");
    expect(await nextEvent(bench)).toEqual({
      kind: "resumable",
      token: resumeToken(OPENED),
    });
  });

  test("keeps settings private to each run and leaves existing credential files untouched", async () => {
    const w = fake();
    const data = `${HOMES}/antigravity/app-data`;
    const original = "/Users/ana/.gemini/antigravity-cli";
    const seed = async (file: string, value: string) =>
      w.files.writeAtomic(file, new TextEncoder().encode(value));
    const read = async (file: string) =>
      new TextDecoder().decode(await w.files.read(file));
    await seed(`${data}/credentials.json`, "kept");
    await seed(`${original}/credentials.json`, "user");
    await seed(`${original}/oauth_creds.json`, "oauth");
    await seed(`${original}/settings.json`, '{"theme":"light"}');
    expect(await prepared(w.world, plan(), HOMES)).toBeNull();
    await seed(`${original}/settings.json`, '{"theme":"dark"}');
    expect(
      await prepared(w.world, plan({ folder: "/runs/run-2" }), HOMES),
    ).toBeNull();
    expect(await read(`${data}/credentials.json`)).toBe("kept");
    for (const [run, theme] of [
      ["run-1", "light"],
      ["run-2", "dark"],
    ]) {
      const folder = `/runs/${run}/gemini/antigravity-cli`;
      expect(JSON.parse(await read(`${folder}/settings.json`)).theme).toBe(
        theme,
      );
      for (const name of ["credentials.json", "oauth_creds.json"])
        expect((await w.files.kind(`${folder}/${name}`)).kind).toBe("missing");
    }
  });

  test("a workspace MCP server that cannot be turned off stops the launch without editing the workspace", async () => {
    const w = fake();
    const path = "/work/tendy/.agents/mcp_config.json";
    const config = new TextEncoder().encode(
      '{"mcpServers":{"notes":{"serverUrl":"https://notes.example/mcp"}}}',
    );
    await w.files.writeAtomic(path, config);
    const result = await prepared(
      w.world,
      plan({ withoutMcp: [{ name: "notes", host: "notes.example" }] }),
      HOMES,
    );
    expect(result?.kind).toBe("invalid");
    expect(await w.files.read(path)).toEqual(config);
    expect(await prepared(w.world, plan(), HOMES)).toBeNull();
  });

  test("a broken settings file never silently drops permission rules", async () => {
    const w = fake();
    const path = "/Users/ana/.gemini/antigravity-cli/settings.json";
    await w.files.writeAtomic(
      path,
      new TextEncoder().encode('{"permissions":{"deny":'),
    );
    expect((await prepared(w.world, plan(), HOMES))?.kind).toBe("invalid");
    expect(w.processes.ran()).toHaveLength(0);
  });

  test("startup answers early server requests without waiting for a UI that has not opened", async () => {
    const w = fake();
    const launching = made(w).launch(plan(), new AbortController().signal);
    const talk = talking(await w.processes.piped(), {
      ...HANDSHAKE,
      initialize: () => null,
    });
    const hello = await talk.sentWith((frame) => frame.method === "initialize");
    await talk.say({
      id: "early",
      method: "elicitation/create",
      params: { message: "Confirm" },
    });
    await talk.say({ id: "unknown", method: "unsupported", params: {} });
    await talk.say({ id: hello.id, ...HANDSHAKE.initialize!({}) });
    expect((await launching).kind).toBe("running");
    expect(talk.sent.find((frame) => frame.id === "early")?.result).toEqual({
      action: "cancel",
    });
    expect(
      talk.sent.find((frame) => frame.id === "unknown")?.error,
    ).toBeDefined();
  });

  test("a server that cannot receive Tend guidance never starts a session", async () => {
    const w = fake();
    const { launch, talk } = await opening(w, plan(), {
      ...HANDSHAKE,
      initialize: () => ({
        result: { protocolVersion: 1, agentCapabilities: {} },
      }),
    });
    expect(launch.kind).toBe("missing");
    expect(methods(talk)).toEqual(["initialize"]);
    expect(w.processes.live()).toEqual([]);
  });

  test("an attachment URI preserves reserved characters in local filenames", async () => {
    const bench = await launched();
    const path = "/work/a #1?100%.txt";
    const attachment = {
      name: "example.txt",
      mimeType: "text/plain",
      sizeBytes: 3,
      path,
      base64: null,
    };
    await bench.running.deliver({
      ...prompt("read"),
      attachments: [attachment],
    });
    const request = await bench.talk.sentWith(
      (frame) => frame.method === "session/prompt",
    );
    expect((request.params as { prompt: Fields[] }).prompt[1]?.uri).toBe(
      "file:///work/a%20%231%3F100%25.txt",
    );
  });

  test("aligns model and thought_level via session/set_config_option when route differs from session default", async () => {
    const bench = await launchedOn(
      fake(),
      plan({ route: route("gemini-4-hydrogen", "low") }),
    );
    expect(methods(bench.talk)).toEqual([
      "initialize",
      "session/new",
      "session/set_config_option",
      "session/set_config_option",
    ]);
    expect(bench.talk.sent[2]?.params).toEqual({
      sessionId: OPENED,
      configId: "model",
      value: "gemini-4-hydrogen",
    });
    expect(bench.talk.sent[3]?.params).toEqual({
      sessionId: OPENED,
      configId: "thought_level",
      value: "low",
    });
  });

  test("supports session/resume and session/fork cleanly", async () => {
    const resumed = await launchedOn(
      fake(),
      plan({ resume: { kind: "continue", token: resumeToken(OPENED) } }),
    );
    expect(methods(resumed.talk)).toEqual(["initialize", "session/resume"]);
    expect((resumed.talk.sent[1]?.params as Fields).sessionId).toBe(OPENED);

    const forked = await launchedOn(
      fake(),
      plan({ resume: { kind: "fork", token: resumeToken(OPENED) } }),
    );
    expect(methods(forked.talk)).toEqual(["initialize", "session/fork"]);
    await nextEvent(forked);
    expect(await nextEvent(forked)).toEqual({
      kind: "resumable",
      token: resumeToken(FORKED),
    });
  });

  test("refuses versions older than 1.5.1 and invalid plans before launching", async () => {
    const old = {
      ...HANDSHAKE,
      initialize: () => ({
        result: {
          protocolVersion: 1,
          agentInfo: { name: "Antigravity ACP Server", version: "1.4.9" },
        },
      }),
    };
    const wOld = fake();
    expect((await opening(wOld, plan(), old)).launch).toEqual({
      kind: "missing",
      why: "Antigravity 1.4.9 is older than 1.5.1, which ACP sessions need; update Antigravity CLI",
    });
    expect(wOld.processes.live()).toEqual([]);

    const wBad = fake();
    expect(
      await made(wBad).launch(
        plan({ hook: null }),
        new AbortController().signal,
      ),
    ).toEqual({
      kind: "invalid",
      why: "Antigravity is gated by its own permission asks, which Tend's hook answers, so every launch takes a hook",
    });
    expect(
      await made(wBad).launch(
        plan({
          route: {
            ...route("gemini-4-neon"),
            credential: { kind: "home", name: CredentialName.spelled("work") },
          },
        }),
        new AbortController().signal,
      ),
    ).toEqual({
      kind: "invalid",
      why: "Antigravity signs in in its own keyring, so it runs on its own sign-in, not on the account home work",
    });
  });
});

describe("Antigravity permission gating and user asks", () => {
  test("auto-allows Tend's own MCP server tools without asking the gate, and has every other tool judged, starting no process", async () => {
    const judged: ProgramCall[] = [];
    const w = fake();
    const bench = await launchedOn(
      w,
      plan(),
      HANDSHAKE,
      async (_hook, call) => {
        judged.push(call);
        return { kind: "allow" };
      },
    );

    const own = await asked(bench, "1", {
      sessionId: OPENED,
      toolCall: {
        toolCallId: "call_own",
        name: `mcp_${SERVER}_ping`,
        kind: "other",
        title: `Run mcp_${SERVER}_ping`,
        rawInput: {},
      },
      options: OPTIONS,
    });
    expect(own).toEqual({
      outcome: { outcome: "selected", optionId: "allow" },
    });
    expect(judged).toEqual([]);

    const cmd = await asked(bench, "2", {
      sessionId: OPENED,
      toolCall: {
        toolCallId: "call_cmd",
        name: "run_command",
        kind: "execute",
        title: "true",
        rawInput: { CommandLine: "true" },
      },
      options: OPTIONS,
    });
    expect(cmd).toEqual({
      outcome: { outcome: "selected", optionId: "allow" },
    });
    expect(judged).toEqual([
      {
        tool: "run_command",
        input: { CommandLine: "true" },
        call: "command",
        subject: "true",
        cwd: "/work/tendy",
      },
    ]);
    expect(w.processes.ran().map((one) => one.program)).toEqual([EXECUTABLE]);
  });

  test("permission checks rely on structured tool identity, never a display title", async () => {
    const bench = await launchedOn(fake(), plan(), HANDSHAKE, async () => ({
      kind: "refuse",
      reason: "no",
    }));
    const title = `Run mcp_${SERVER}_ping`;
    const calls = [
      {
        name: "read_file",
        kind: "read",
        title,
        rawInput: { path: "/example" },
      },
      { kind: "other", title },
      { name: `mcp_${SERVER}_ping`, kind: "execute", title: "Action" },
    ];
    for (const [at, tool] of calls.entries()) {
      const answer = await asked(bench, String(at), {
        sessionId: OPENED,
        toolCall: { toolCallId: String(at), ...tool },
        options: OPTIONS,
      });
      expect(answer).toEqual({
        outcome: { outcome: "selected", optionId: "deny" },
      });
    }
  });

  test("requests from another session and persistent-only choices are cancelled", async () => {
    const judged: ProgramCall[] = [];
    const bench = await launchedOn(
      fake(),
      plan(),
      HANDSHAKE,
      async (_hook, call) => {
        judged.push(call);
        return { kind: "allow" };
      },
    );
    const toolCall = {
      toolCallId: "request",
      name: `mcp_${SERVER}_ping`,
      kind: "other",
    };
    const cancelled = { outcome: { outcome: "cancelled" } };
    expect(
      await asked(bench, "a", {
        sessionId: FORKED,
        toolCall,
        options: OPTIONS,
      }),
    ).toEqual(cancelled);
    const options = [
      { optionId: "always", kind: "allow_always" },
      { optionId: "never", kind: "reject_always" },
    ];
    expect(
      await asked(bench, "b", { sessionId: OPENED, toolCall, options }),
    ).toEqual(cancelled);
    const ambiguous = OPTIONS.map((option) => ({
      ...option,
      optionId: "same",
    }));
    expect(
      await asked(bench, "c", {
        sessionId: OPENED,
        toolCall,
        options: ambiguous,
      }),
    ).toEqual(cancelled);
    expect(judged).toEqual([]);
  });

  test("rejects when the gate refuses, errors, or times out", async () => {
    const benchFail = await launchedOn(fake(), plan(), HANDSHAKE, () =>
      Promise.reject(new Error("the gate fell over")),
    );
    expect(
      await asked(benchFail, "1", {
        sessionId: OPENED,
        toolCall: {
          toolCallId: "call_cmd",
          name: "run_command",
          kind: "execute",
          title: "true",
          rawInput: { CommandLine: "true" },
        },
        options: OPTIONS,
      }),
    ).toEqual({ outcome: { outcome: "selected", optionId: "deny" } });

    const wSlow = fake();
    const signals: AbortSignal[] = [];
    const benchSlow = await launchedOn(
      wSlow,
      plan(),
      HANDSHAKE,
      (_hook, _call, signal) => {
        signals.push(signal);
        return new Promise(() => {});
      },
    );
    const pending = asked(benchSlow, "2", {
      sessionId: OPENED,
      toolCall: {
        toolCallId: "call_cmd",
        name: "run_command",
        kind: "execute",
        title: "true",
        rawInput: { CommandLine: "true" },
      },
      options: OPTIONS,
    });
    await settled(() => signals.length === 1);
    wSlow.clock.advance(ASK_PATIENCE_MS);
    expect(await pending).toEqual({
      outcome: { outcome: "selected", optionId: "deny" },
    });
  });

  test("translates elicitation/create ask_question pairs (q1 + q1_other) cleanly into Tend Asked and replies with accept/content", async () => {
    const bench = await launched();
    await nextEvent(bench);
    await nextEvent(bench);

    await bench.talk.say({
      id: "e1",
      method: "elicitation/create",
      params: {
        sessionId: OPENED,
        toolCallId: "call_q",
        mode: "form",
        message: "The agent has a question.",
        requestedSchema: {
          type: "object",
          properties: {
            q1: {
              type: "string",
              title: "Continue?",
              oneOf: [
                { const: "1", title: "Yes" },
                { const: "2", title: "No" },
              ],
            },
            q1_other: {
              type: "string",
              title: "Other",
              description: "Optional free-form answer",
            },
          },
        },
      },
    });
    const raised = await nextEvent(bench);
    expect(raised).toEqual({
      kind: "asked",
      asked: {
        id: askedId("e1"),
        title: "The agent has a question.",
        questions: [
          {
            words: "Continue?",
            options: [
              { label: "Yes", description: "", recommended: false },
              { label: "No", description: "", recommended: false },
            ],
            several: false,
            ownWords: "shown",
          },
        ],
        deadlineMs: null,
      },
    });

    expect(
      await bench.running.answer(askedId("e1"), {
        kind: "replies",
        replies: [{ kind: "picked", labels: ["Yes"] }],
      }),
    ).toEqual({ kind: "taken" });
    const reply = await bench.talk.sentWith(
      (frame) => frame.id === "e1" && frame.method === undefined,
    );
    expect(reply.result).toEqual({ action: "accept", content: { q1: "1" } });
  });

  test("maps free-form words reply to q1_other and handles legacy interaction_* permission requests", async () => {
    const bench = await launched();
    await nextEvent(bench);
    await nextEvent(bench);

    await bench.talk.say({
      id: "e2",
      method: "elicitation/create",
      params: {
        sessionId: OPENED,
        mode: "form",
        message: "Clarify",
        requestedSchema: {
          type: "object",
          properties: {
            q1: {
              type: "string",
              title: "Which target?",
              oneOf: [{ const: "1", title: "Staging" }],
            },
            q1_other: { type: "string", title: "Other" },
          },
        },
      },
    });
    await nextEvent(bench);
    expect(
      await bench.running.answer(askedId("e2"), {
        kind: "replies",
        replies: [{ kind: "words", words: "Canary" }],
      }),
    ).toEqual({ kind: "taken" });
    const reply = await bench.talk.sentWith(
      (frame) => frame.id === "e2" && frame.method === undefined,
    );
    expect(reply.result).toEqual({
      action: "accept",
      content: { q1_other: "Canary" },
    });

    await bench.talk.say({
      id: "i1",
      method: "session/request_permission",
      params: {
        sessionId: OPENED,
        toolCall: {
          toolCallId: "interaction_42",
          title: "Pick an environment",
        },
        options: [
          { optionId: "prod", name: "Production" },
          { optionId: "dev", name: "Development" },
        ],
      },
    });
    const legacy = await nextEvent(bench);
    expect(legacy.kind).toBe("asked");
    expect(
      await bench.running.answer(askedId("i1"), {
        kind: "replies",
        replies: [{ kind: "picked", labels: ["Development"] }],
      }),
    ).toEqual({ kind: "taken" });
    const legacyReply = await bench.talk.sentWith(
      (frame) => frame.id === "i1" && frame.method === undefined,
    );
    expect(legacyReply.result).toEqual({
      outcome: { outcome: "selected", optionId: "dev" },
    });
  });
});

describe("Antigravity turns, compaction, and models", () => {
  test("delivers prompt, rejects unsupported mid-turn modes, and sends /compact with optional keep note", async () => {
    const bench = await launched();
    await nextEvent(bench);
    await nextEvent(bench);

    expect(await bench.running.deliver(prompt("hello"))).toEqual({
      kind: "taken",
    });
    const first = await bench.talk.sentWith(
      (frame) => frame.method === "session/prompt",
    );
    for (const mode of ["steer", "queue", "followUp"] as const) {
      expect(await bench.running.deliver(words("now", mode))).toEqual({
        kind: "unsupported",
        mode,
      });
    }
    await bench.talk.say({
      id: first.id,
      result: {
        stopReason: "end_turn",
        usage: { inputTokens: 10, outputTokens: 2 },
      },
    });
    expect((await eventsUntil(bench, "turn-ended"))[0]).toEqual({
      kind: "turn-started",
    });

    expect(await bench.running.compact("Keep the plan.")).toEqual({
      kind: "taken",
    });
    const compactFrame = await bench.talk.sentWith(
      (frame) => frame.method === "session/prompt",
    );
    expect(compactFrame.params).toEqual({
      sessionId: OPENED,
      prompt: [{ type: "text", text: "/compact Keep the plan." }],
    });
    await bench.talk.say({
      id: compactFrame.id,
      result: {
        stopReason: "end_turn",
        usage: { inputTokens: 5, outputTokens: 5 },
      },
    });
    const seen = await eventsUntil(bench, "context-reset");
    expect(seen.map((e) => e.kind)).toEqual(["compacting", "context-reset"]);
  });

  test("models() reads configOptions + availableModels into families with ordered efforts, preferred model, and defaultEffort", async () => {
    const w = fake();
    const asking = made(w).models(new AbortController().signal);
    talking(await w.processes.piped(), HANDSHAKE);
    expect(await asking).toEqual({
      kind: "listed",
      models: [
        {
          ...UNSAID,
          id: ModelId.spelled("gemini-4-neon"),
          name: "Gemini 4 Neon",
          efforts: [
            Effort.spelled("low"),
            Effort.spelled("high"),
            Effort.spelled("xhigh"),
          ],
          defaultEffort: Effort.spelled("high"),
          preferred: true,
          reasoning: true,
        },
        {
          ...UNSAID,
          id: ModelId.spelled("gemini-4-hydrogen"),
          name: "Gemini 4 Hydrogen",
          efforts: [Effort.spelled("medium"), Effort.spelled("high")],
          defaultEffort: null,
          preferred: false,
          reasoning: true,
        },
        {
          ...UNSAID,
          id: ModelId.spelled("gemini-pro-orchestrator-neon"),
          name: "Orchestrator (Neon)",
          efforts: [],
          defaultEffort: null,
          preferred: false,
          reasoning: null,
        },
      ],
    });
  });

  test("models() reports sign-in required cleanly on ACP -32000 error", async () => {
    const w = fake();
    const asking = made(w).models(new AbortController().signal);
    talking(await w.processes.piped(), {
      ...HANDSHAKE,
      "session/new": () => ({
        error: { code: -32000, message: "Authentication required" },
      }),
    });
    expect(await asking).toEqual({
      kind: "unavailable",
      why: "Antigravity is not signed in. Run `agy login` to sign in.",
    });
  });
});

const contractWorld = realWorld();

programContract("Antigravity on the stand-in", () => ({
  program: antigravity(contractWorld, {
    name: ANTIGRAVITY,
    executable: STAND_IN,
    homes: `${tmpdir()}/tend-antigravity-homes-${contractWorld.ids.mint()}`,
    judge: noJudge,
  }),
  routes: [route("gemini-4-neon", "high"), route("gemini-4-hydrogen", "low")],
  world: contractWorld,
  base: (contractWorld.env.var("TMPDIR") ?? tmpdir()).replace(/\/+$/, ""),
}));
