import { describe, expect, test } from "bun:test";
import { NO_SIGNS } from "../spent";
import { resolve } from "node:path";

import { SkillName, type Skill } from "../../../protocol/src/index";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
  type PipedProgram,
} from "../../../world/src/fake";
import { realWorld } from "../../../world/src/real";
import { lineBytes, lines } from "../lines";
import { programContract } from "../contract";
import {
  askedId,
  CredentialName,
  Effort,
  prompt,
  resumeToken,
  type Asked,
  type Delivery,
  type LaunchPlan,
  type ProgramEvent,
  type Route,
  type Running,
} from "../index";
import { FREEFORM } from "./asks";
import { PI, pi } from "./index";
import type { HeldKey } from "../auth";
import { addOn, TAG_VARIABLE } from "./launch";
import { STATS_COMMAND } from "./translate";
import { installUnder } from "../../../world/src/install";

const EXECUTABLE = "/opt/pi/bin/pi";
const SECRET = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const STAND_IN = resolve(import.meta.dir, "stand-in.ts");
const PROCESSING =
  "Agent is already processing. Specify streamingBehavior ('steer' or 'followUp') to queue the message.";

const HOOK = {
  command: "/tend/bin/bun",
  args: [
    "/tend/helper/main.ts",
    "hook",
    "--socket",
    installUnder("/under").socket,
    "--kind",
    "pi",
  ],
  env: { TEND_HOOK_ONLY: "hook's own" },
};

const route = (effort: string): Route => ({
  program: PI,
  credential: { kind: "own" },
  model: null,
  effort: Effort.spelled(effort),
});

const skill = (name: string): Skill => ({
  name: SkillName.spelled(name),
  body: `---\nname: ${name}\n---\nRead it all.`,
});

const plan = (change: Partial<LaunchPlan>): LaunchPlan => ({
  cwd: "/work/tendy",
  folder: "/runs/run-1",
  guidance: { items: ["Your brief: read the shelf"] },
  skills: [skill("review")],
  route: route("high"),
  mcp: {
    command: "/tend/bin/bun",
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

type Bench = {
  readonly w: FakeWorld;
  readonly running: Running;
  readonly events: AsyncIterator<ProgramEvent>;
  readonly program: PipedProgram;
  readonly written: AsyncIterator<string>;
  readonly listed: AsyncIterator<string>;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
};

const fake = (): FakeWorld => {
  const w = fakeWorld(FAKE_START);
  for (const [name, value] of [
    ["PATH", "/usr/bin"],
    ["HOME", "/Users/ana"],
    ["HTTPS_PROXY", "http://proxy.example:3128"],
    [TAG_VARIABLE, "the-daemon's-own"],
    ["TEND_TENDY_TOKEN", "the-daemon's-own"],
    ["GITHUB_TOKEN", "not-named-for-pi"],
  ] as const)
    w.env.set(name, value);
  w.processes.script(EXECUTABLE, { kind: "runs" });
  return w;
};

const launchedOn = async (
  w: FakeWorld,
  launching: LaunchPlan,
): Promise<Bench> => {
  const launch = await pi(w.world, {
    name: PI,
    api: async () => null,
    executable: EXECUTABLE,
    homes: "/homes",
    spent: NO_SIGNS,
  }).launch(launching, new AbortController().signal);
  if (launch.kind !== "running")
    throw new Error(`refused: ${JSON.stringify(launch)}`);
  const program = await w.processes.piped();
  const ran = w.processes.ran().at(-1);
  if (ran === undefined) throw new Error("nothing ran");
  return {
    w,
    running: launch.running,
    events: launch.running.events()[Symbol.asyncIterator](),
    program,
    ...split(lines(program.sent), "get_commands"),
    args: ran.args,
    env: Object.fromEntries(ran.env),
  };
};

type Lines = {
  readonly written: AsyncIterator<string>;
  readonly listed: AsyncIterator<string>;
};

const queue = (): {
  readonly put: (line: string | null) => void;
  readonly iterator: AsyncIterator<string>;
} => {
  const held: (string | null)[] = [];
  const waiting: ((line: string | null) => void)[] = [];
  return {
    put: (line) => {
      const taker = waiting.shift();
      if (taker === undefined) held.push(line);
      else taker(line);
    },
    iterator: {
      next: async () => {
        const line =
          held.length > 0
            ? held.shift()!
            : await new Promise<string | null>((resolve) => {
                waiting.push(resolve);
              });
        return line === null
          ? { done: true, value: undefined }
          : { done: false, value: line };
      },
    },
  };
};

const split = (from: AsyncIterable<string>, type: string): Lines => {
  const written = queue();
  const listed = queue();
  void (async () => {
    for await (const line of from)
      (JSON.parse(line).type === type ? listed : written).put(line);
    written.put(null);
    listed.put(null);
  })();
  return { written: written.iterator, listed: listed.iterator };
};

const launched = (launching: LaunchPlan = plan({})): Promise<Bench> =>
  launchedOn(fake(), launching);

const flag = (args: readonly string[], name: string): readonly string[] =>
  args.flatMap((arg, at) => (arg === name ? [args[at + 1] ?? ""] : []));

const said = (bench: Bench, frame: object): Promise<void> =>
  bench.program.says.write(lineBytes(JSON.stringify(frame)));

const nextEvent = async (bench: Bench): Promise<ProgramEvent> => {
  const got = await bench.events.next();
  if (got.done === true) throw new Error("the events ended");
  return got.value;
};

const until = async (
  bench: Bench,
  kind: ProgramEvent["kind"],
): Promise<void> => {
  while ((await nextEvent(bench)).kind !== kind) {}
};

const anyWritten = async (
  bench: Bench,
): Promise<{ readonly [key: string]: unknown }> => {
  const got = await bench.written.next();
  if (got.done === true) throw new Error("nothing more was written");
  return JSON.parse(got.value);
};

const nextWritten = async (
  bench: Bench,
): Promise<{ readonly [key: string]: unknown }> => {
  const written = await anyWritten(bench);
  return written.type === STATS_COMMAND ? nextWritten(bench) : written;
};

const answered = async (
  bench: Bench,
  error: string | null,
): Promise<{ readonly [key: string]: unknown }> => {
  const command = await nextWritten(bench);
  const refusal = error === null ? {} : { error };
  await said(bench, {
    id: command.id,
    type: "response",
    command: command.type,
    success: error === null,
    ...refusal,
  });
  return command;
};

const delivered = async (
  bench: Bench,
  delivery: Delivery,
  error: string | null,
) => {
  const [answer, command] = await Promise.all([
    bench.running.deliver(delivery),
    answered(bench, error),
  ]);
  return { answer, command };
};

const words = (text: string, mode: Delivery["mode"]): Delivery => ({
  text,
  mode,
  attachments: [],
  pointed: [],
});

const listedAsked = async (
  bench: Bench,
): Promise<{ readonly [key: string]: unknown }> => {
  const got = await bench.listed.next();
  if (got.done === true) throw new Error("Pi was never asked for its commands");
  return JSON.parse(got.value);
};

describe("Pi's commands and compaction (from pi-transport.ts)", () => {
  test("is asked for its commands with get_commands as it starts, and lists them from the answer", async () => {
    const bench = await launched();
    const asked = await listedAsked(bench);
    expect(asked).toEqual({ type: "get_commands", id: "tend-commands-1" });
    await said(bench, {
      id: asked.id,
      type: "response",
      command: "get_commands",
      success: true,
      data: {
        commands: [
          {
            name: "reload",
            description: "Reload extensions",
            source: "extension",
          },
          { name: "plan" },
        ],
      },
    });
    await until(bench, "resumable");
    expect(await nextEvent(bench)).toEqual({
      kind: "commands",
      commands: [
        { name: "reload", description: "Reload extensions", kind: "command" },
        { name: "plan", description: null, kind: "command" },
      ],
    });
  });

  test("a skill Tend handed over is told apart from Pi's own by where Pi says it was read from, and the skill: prefix stays the command's name (from guidance-facts.ts)", async () => {
    const bench = await launched();
    const asked = await listedAsked(bench);
    const commands = [
      {
        name: "skill:review",
        description: "The review skill",
        source: "skill",
        location: "path",
        sourceInfo: { path: "/runs/run-1/skills/review/SKILL.md" },
      },
      {
        name: "skill:nested",
        description: null,
        source: "skill",
        location: "path",
        sourceInfo: {
          skill: { filePath: "/runs/run-1/skills/review/SKILL.md" },
        },
      },
      {
        name: "skill:by-location",
        source: "skill",
        location: "/runs/run-1/skills/review/SKILL.md",
      },
      {
        name: "skill:fake",
        description: "A fake skill",
        source: "skill",
        location: "user",
      },
      {
        name: "skill:beside",
        source: "skill",
        location: "/runs/run-1/skills-of-mine/review/SKILL.md",
      },
      { name: "session-name", description: "Name it", source: "extension" },
    ];
    await said(bench, {
      id: asked.id,
      type: "response",
      command: "get_commands",
      success: true,
      data: { commands },
    });
    await until(bench, "resumable");
    expect(await nextEvent(bench)).toEqual({
      kind: "commands",
      commands: [
        {
          name: "skill:review",
          description: "The review skill",
          kind: "tendSkill",
        },
        { name: "skill:nested", description: null, kind: "tendSkill" },
        { name: "skill:by-location", description: null, kind: "tendSkill" },
        { name: "skill:fake", description: "A fake skill", kind: "ownSkill" },
        { name: "skill:beside", description: null, kind: "ownSkill" },
        { name: "session-name", description: "Name it", kind: "command" },
      ],
    });
  });

  test("a malformed answer yields no command and never throws (from guidance-facts.ts)", async () => {
    const bench = await launched();
    const asked = await listedAsked(bench);
    const cyclic: { self?: unknown } = {};
    cyclic.self = cyclic;
    await said(bench, {
      id: asked.id,
      type: "response",
      command: "get_commands",
      success: true,
      data: {
        commands: [
          null,
          7,
          "skill:str",
          { source: "skill" },
          { name: 3, source: "skill" },
          {
            name: "skill:ok",
            source: "skill",
            location: "/runs/run-1/skills/review/SKILL.md",
            sourceInfo: {
              deep: { deeper: { deepest: { deeper_still: "x" } } },
            },
          },
        ],
      },
    });
    await until(bench, "resumable");
    expect(await nextEvent(bench)).toEqual({
      kind: "commands",
      commands: [
        { name: "skill:str", description: null, kind: "command" },
        { name: "skill:ok", description: null, kind: "tendSkill" },
      ],
    });
  });

  test("is asked again when each turn ends, and a refused ask lists nothing", async () => {
    const bench = await launched();
    const first = await listedAsked(bench);
    await said(bench, {
      id: first.id,
      type: "response",
      command: "get_commands",
      success: false,
      error: "not now",
    });
    await delivered(bench, words("go", "prompt"), null);
    await said(bench, { type: "agent_settled", aborted: false });
    await until(bench, "turn-ended");
    const again = await listedAsked(bench);
    expect(again).toEqual({ type: "get_commands", id: "tend-commands-2" });
    await said(bench, {
      id: again.id,
      type: "response",
      command: "get_commands",
      success: true,
      data: { commands: [{ name: "reload", description: "Reload" }] },
    });
    expect(await nextEvent(bench)).toEqual({
      kind: "commands",
      commands: [{ name: "reload", description: "Reload", kind: "command" }],
    });
  });

  test("a compaction asked with a note of what to keep is the RPC compact carrying the note as its custom instructions", async () => {
    const bench = await launched();
    const compacting = bench.running.compact("Keep the plan for Moss.");
    expect(await nextWritten(bench)).toEqual({
      type: "compact",
      customInstructions: "Keep the plan for Moss.",
      id: "tend-1",
    });
    expect(await compacting).toEqual({ kind: "taken" });
  });

  test("a compaction asked of it is the RPC compact; compaction_start and compaction_end read as compacting and the reset, and its answer adds nothing", async () => {
    const bench = await launched();
    const compacting = bench.running.compact(null);
    const command = await nextWritten(bench);
    expect(command).toEqual({ type: "compact", id: "tend-1" });
    expect(await compacting).toEqual({ kind: "taken" });
    await said(bench, { type: "compaction_start", reason: "manual" });
    await said(bench, {
      type: "compaction_end",
      reason: "manual",
      result: { summary: "kept", tokensBefore: 10 },
      aborted: false,
      willRetry: false,
    });
    await said(bench, {
      id: command.id,
      type: "response",
      command: "compact",
      success: true,
      data: { summary: "kept" },
    });
    await until(bench, "compacting");
    expect(await nextEvent(bench)).toEqual({
      kind: "context-reset",
      summary: "kept",
    });
  });

  test("a compaction whose answer comes before its compaction_end is one reset, and a later compaction of Pi's own is read again", async () => {
    const bench = await launched();
    const compacting = bench.running.compact(null);
    const command = await nextWritten(bench);
    await compacting;
    await said(bench, { type: "compaction_start", reason: "manual" });
    await said(bench, {
      id: command.id,
      type: "response",
      command: "compact",
      success: true,
      data: { summary: "kept" },
    });
    await said(bench, {
      type: "compaction_end",
      reason: "manual",
      result: { summary: "kept", tokensBefore: 10 },
      aborted: false,
      willRetry: false,
    });
    await said(bench, { type: "compaction_start", reason: "threshold" });
    await said(bench, {
      type: "compaction_end",
      reason: "threshold",
      result: { summary: "again", tokensBefore: 10 },
      aborted: false,
      willRetry: false,
    });
    await until(bench, "compacting");
    expect(await nextEvent(bench)).toEqual({
      kind: "context-reset",
      summary: "kept",
    });
    expect(await nextEvent(bench)).toEqual({ kind: "compacting" });
    expect(await nextEvent(bench)).toEqual({
      kind: "context-reset",
      summary: "again",
    });
  });

  test("a compaction answered with no events of its own is read from its answer: success the reset, a refusal a failed compaction", async () => {
    const bench = await launched();
    const first = bench.running.compact(null);
    const asked = await nextWritten(bench);
    await first;
    await said(bench, {
      id: asked.id,
      type: "response",
      command: "compact",
      success: true,
      data: { summary: "kept" },
    });
    await until(bench, "resumable");
    expect(await nextEvent(bench)).toEqual({
      kind: "context-reset",
      summary: "kept",
    });
    const second = bench.running.compact(null);
    const again = await nextWritten(bench);
    await second;
    await said(bench, {
      id: again.id,
      type: "response",
      command: "compact",
      success: false,
      error: "Nothing to compact",
    });
    expect(await nextEvent(bench)).toEqual({ kind: "compaction-failed" });
  });

  test("a compaction mid-turn is busy, and one asked of a Pi that has ended is gone", async () => {
    const bench = await launched();
    await delivered(bench, words("go", "prompt"), null);
    expect(await bench.running.compact(null)).toEqual({ kind: "busy" });
    await bench.program.says.close();
    bench.w.processes.end(bench.program.group, { kind: "code", code: 0 });
    await until(bench, "exited");
    expect(await bench.running.compact(null)).toEqual({ kind: "gone" });
  });
});

describe("Pi launched through the world", () => {
  test("runs over rpc in the working folder, Tend's guidance carried by its add-on naming where the tools are, its route as flags", async () => {
    const bench = await launched(
      plan({ route: { ...route("high"), model: null } }),
    );
    expect(flag(bench.args, "--mode")).toEqual(["rpc"]);
    const first = await nextEvent(bench);
    if (first.kind !== "launched")
      throw new Error(`not launched first: ${JSON.stringify(first)}`);
    for (const item of plan({}).guidance.items)
      expect(first.launched.guidance).toContain(item);
    expect(first.launched.guidance).toMatch(/`mcp__tend_[0-9a-f]{16}__<tool>`/);
    expect(
      new TextDecoder().decode(await bench.w.files.read("/runs/run-1/tend.ts")),
    ).toContain(`const GUIDANCE = ${JSON.stringify(first.launched.guidance)}`);
    expect(flag(bench.args, "--thinking")).toEqual(["high"]);
    expect(flag(bench.args, "--model")).toEqual([]);
    expect(bench.w.processes.ran()[0]?.cwd).toBe("/work/tendy");
  });

  test("passes no --append-system-prompt, so Pi still appends the person's own APPEND_SYSTEM.md, which that flag would replace", async () => {
    for (const programTools of ["all", "none"] as const)
      expect(
        (await launchedOn(fake(), plan({ programTools }))).args,
      ).not.toContain("--append-system-prompt");
  });

  test("for a role that holds none of its program's own tools, leaves out Pi's built-in tools, as its --help documents --no-builtin-tools, and keeps Tend's add-on, which registers Tend's tools and sends every other call to the gate", async () => {
    const none = await launchedOn(fake(), plan({ programTools: "none" }));
    const all = await launchedOn(fake(), plan({}));
    expect([
      none.args.includes("--no-builtin-tools"),
      all.args.includes("--no-builtin-tools"),
      flag(none.args, "--extension")[0],
    ]).toEqual([true, false, "/runs/run-1/tend.ts"]);
  });

  test("for a role that holds none of its program's own tools, loads none of the person's extensions and none of Pi's built-in ones but Tend's add-on and Pi's mcp extension, which connects the server the add-on registers and also the person's own MCP servers from the mcp.json Tend's Pi home shares, as Pi's --help documents --no-extensions keeping explicit ones", async () => {
    const none = await launchedOn(fake(), plan({ programTools: "none" }));
    const all = await launchedOn(fake(), plan({ programTools: "all" }));
    expect([
      none.args.includes("--no-extensions"),
      flag(none.args, "--extension"),
      all.args.includes("--no-extensions"),
      flag(all.args, "--extension"),
    ]).toEqual([
      true,
      ["/runs/run-1/tend.ts", "builtin:mcp"],
      false,
      ["/runs/run-1/tend.ts"],
    ]);
  });

  test("its first events say what was launched and the conversation it opens, the one named on its command line", async () => {
    const bench = await launched();
    const first = await nextEvent(bench);
    if (first.kind !== "launched")
      throw new Error(`not launched first: ${JSON.stringify(first)}`);
    expect(first.launched.hook).toEqual(HOOK);
    expect(first.launched.mcp).toEqual(plan({}).mcp);
    expect(first.launched.guidance).toContain(first.launched.toolsAt);
    expect(await nextEvent(bench)).toEqual({
      kind: "resumable",
      token: resumeToken(flag(bench.args, "--session-id")[0] ?? ""),
    });
  });

  test("a resume opens the same conversation and a fork opens a new one from it", async () => {
    const resumed = await launched(
      plan({ resume: { kind: "continue", token: resumeToken("earlier") } }),
    );
    expect([
      flag(resumed.args, "--session-id"),
      flag(resumed.args, "--fork"),
    ]).toEqual([["earlier"], []]);
    const forked = await launched(
      plan({ resume: { kind: "fork", token: resumeToken("earlier") } }),
    );
    expect(flag(forked.args, "--fork")).toEqual(["earlier"]);
    expect(flag(forked.args, "--session-id")).not.toEqual(["earlier"]);
  });

  test("gets every variable of the daemon's environment, one no code names among them, with the server's and the hook's own over the daemon's; on its own sign-in the daemon's key stands, and the plan's key wins over it", async () => {
    const own = await launched();
    expect(own.env).toEqual({
      PATH: "/usr/bin",
      HOME: "/Users/ana",
      HTTPS_PROXY: "http://proxy.example:3128",
      [TAG_VARIABLE]: "the-daemon's-own",
      TEND_TENDY_TOKEN: SECRET,
      GITHUB_TOKEN: "not-named-for-pi",
      TEND_HOOK_ONLY: "hook's own",
    });
    const tagged = await launched(
      plan({
        route: {
          ...route("high"),
          credential: { kind: "tag", name: CredentialName.spelled("work") },
        },
      }),
    );
    expect(tagged.env[TAG_VARIABLE]).toBe("work");
  });

  test("is missing when the program is not there", async () => {
    const launch = await pi(fakeWorld(FAKE_START).world, {
      name: PI,
      api: async () => null,
      executable: EXECUTABLE,
      homes: "/homes",
      spent: NO_SIGNS,
    }).launch(plan({}), new AbortController().signal);
    expect(launch.kind).toBe("missing");
  });
});

describe("a key Tend holds for Pi", () => {
  const credential = {
    kind: "tag" as const,
    name: CredentialName.spelled("api.k1"),
  };
  const held = {
    provider: "litellm",
    endpoint: "https://proxy.example.com/v1",
    key: "sk-$held",
  };
  const onKey = (w: FakeWorld, api: HeldKey) =>
    pi(w.world, {
      api: async () => api,
      name: PI,
      executable: EXECUTABLE,
      homes: "/homes",
      spent: NO_SIGNS,
    });
  const keyed = plan({ route: { ...route("high"), credential } });
  const signal = () => new AbortController().signal;

  test("reaches Pi only through its environment, at the address it was held for, and is gone before the agent can read it", async () => {
    const w = fake();
    const launch = await onKey(w, held).launch(keyed, signal());
    expect(launch.kind).toBe("running");
    const ran = w.processes.ran().at(-1)!;
    expect(ran.args).toContain("/runs/run-1/key.mjs");
    expect(ran.args.join(" ")).not.toContain(held.key);
    const source = new TextDecoder().decode(
      await w.files.read("/runs/run-1/key.mjs"),
    );
    expect(source).not.toContain(held.key);
    const [variable, given] = ran.env.find(([, value]) =>
      value.includes(held.key),
    )!;
    const folder = `${process.env.TMPDIR ?? "/tmp"}/pi-key-${crypto.randomUUID()}`;
    await Bun.write(`${folder}/key.mjs`, source);
    const child = Bun.spawnSync(
      [
        process.execPath,
        "-e",
        `const add = (await import(${JSON.stringify(`${folder}/key.mjs`)})).default
         const said = []
         const pi = {
           registerProvider: (...given) => said.push(given),
           on: (event, handler) => (pi[event] = handler),
         }
         add(pi); add(pi)
         const reaching = (baseUrl, provider = "litellm") => ({
           model: { id: "m", provider, baseUrl },
           modelRegistry: {
             runtime: { setRuntimeApiKey: async (...given) => said.push(given) },
             getRegisteredProviderConfig: () => ({ baseUrl: "https://proxy.example.com/v1/" }),
             find: () => undefined,
           },
         })
         await pi.session_start({}, reaching("https://proxy.example.com/v1"))
         const stopped = []
         process.exit = (code) => stopped.push(code)
         console.error = () => {}
         const asks = [
           reaching("https://proxy.example.com/v1"),
           reaching("https://elsewhere.example.com/v1"),
           reaching("https://elsewhere.example.com/v1", "openai"),
           { ...reaching("https://proxy.example.com/v1"), modelRegistry: {} },
         ].map((ctx) => {
           stopped.length = 0
           pi.before_provider_headers({}, ctx)
           return stopped.length
         })
         console.log(JSON.stringify([said, process.env[${JSON.stringify(variable)}] ?? null, asks]))`,
      ],
      { env: { ...process.env, [variable]: given } },
    );
    const provider = [
      "litellm",
      { baseUrl: held.endpoint, apiKey: "sk-$$held" },
    ];
    expect(JSON.parse(child.stdout.toString())).toEqual([
      [provider, provider, ["litellm", held.key]],
      null,
      [0, 1, 0, 1],
    ]);
  });

  test("is used when Pi is asked for its models too, so a provider Pi is not signed in to still lists them", async () => {
    const w = fake();
    const asked = onKey(w, held).models(signal(), credential);
    await Promise.resolve();
    void asked.catch(() => {});
    const written = new TextDecoder().decode(
      await w.files.read(`/homes/${PI}/key.mjs`),
    );
    expect(written).toContain("registerProvider");
  });

  test("that is gone refuses the launch and the model list rather than using another key", async () => {
    const w = fake();
    const program = onKey(w, null);
    expect((await program.launch(keyed, signal())).kind).toBe("missing");
    expect((await program.models(signal(), credential)).kind).toBe(
      "unavailable",
    );
    expect(w.processes.ran()).toEqual([]);
  });

  test("held under a saved name refuses once it cannot be used, and never falls back to that name", async () => {
    const w = fake();
    const named = plan({
      route: {
        ...route("high"),
        credential: { kind: "tag", name: CredentialName.spelled("work") },
      },
    });
    expect((await onKey(w, "unusable").launch(named, signal())).kind).toBe(
      "missing",
    );
    expect(w.processes.ran()).toEqual([]);
  });

  test("saved by name alone is still handed over as that name, and a provider Pi is signed in to as nothing", async () => {
    const tagOn = async (name: string) => {
      const w = fake();
      await onKey(w, null).launch(
        plan({
          route: {
            ...route("high"),
            credential: { kind: "tag", name: CredentialName.spelled(name) },
          },
        }),
        signal(),
      );
      return Object.fromEntries(w.processes.ran().at(-1)!.env)[TAG_VARIABLE];
    };
    expect([await tagOn("work"), await tagOn("signin.openai-codex")]).toEqual([
      "work",
      "the-daemon's-own",
    ]);
  });
});

describe("what a launch writes", () => {
  test("goes only into the run's own folder, cleared first: Tend's add-on, loaded by absolute path, and each skill one folder deep under its name", async () => {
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
      "/runs/run-1/tend.ts",
    ]);
    expect(await w.files.list("/runs/run-1/skills")).toEqual([
      "/runs/run-1/skills/a.b_c-2",
      "/runs/run-1/skills/review",
    ]);
    expect(
      new TextDecoder().decode(
        await w.files.read("/runs/run-1/skills/review/SKILL.md"),
      ),
    ).toBe(skill("review").body);
    expect(flag(bench.args, "--extension")).toEqual(["/runs/run-1/tend.ts"]);
    expect(flag(bench.args, "--skill")).toEqual([
      "/runs/run-1/skills/review",
      "/runs/run-1/skills/a.b_c-2",
    ]);
  });

  test("no name that is not one lowercase segment becomes a skill a plan carries", () => {
    for (const name of [
      "../escape",
      "/etc",
      "a/b",
      "..",
      ".hidden",
      "Review",
      "",
    ])
      expect([name, SkillName.parse(name).kind]).toEqual([name, "refused"]);
  });

  test("never follows a run's folder that is a link out of it", async () => {
    const w = fake();
    await w.files.writeAtomic(
      "/elsewhere/kept",
      new TextEncoder().encode("not Tend's"),
    );
    await w.files.symlink("/elsewhere", "/runs/run-1");
    await launchedOn(w, plan({}));
    expect(await w.files.list("/elsewhere")).toEqual(["/elsewhere/kept"]);
    expect(await w.files.kind("/runs/run-1")).toEqual({ kind: "folder" });
  });

  test("is refused before anything is written or run when the plan carries no hook, a relative or overlapping folder, or a server or hook not named by absolute path", async () => {
    const refused: readonly Partial<LaunchPlan>[] = [
      { hook: null },
      { hook: { ...HOOK, command: "bun" } },
      { folder: "runs/run-1" },
      { folder: "/" },
      { folder: "/work/tendy/.tend" },
      { cwd: "/runs/run-1/work" },
      { folder: "/data/../work/tendy" },
      { mcp: { ...plan({}).mcp, command: "bun" } },
    ];
    for (const change of refused) {
      const w = fake();
      const launch = await pi(w.world, {
        name: PI,
        api: async () => null,
        executable: EXECUTABLE,
        homes: "/homes",
        spent: NO_SIGNS,
      }).launch(plan(change), new AbortController().signal);
      expect([change, launch.kind]).toEqual([change, "invalid"]);
      expect(w.processes.ran()).toEqual([]);
      expect(await w.files.list("/").catch(() => [])).toEqual([]);
    }
  });

  test("Tend's tools reach Pi only as the plan's stdio MCP server, registered by the add-on, whose secret and the hook's are never an argument or written", async () => {
    const bench = await launched(
      plan({ hook: { ...HOOK, env: { TEND_TENDY_TOKEN: SECRET } } }),
    );
    expect(bench.args.join("\n")).not.toContain(SECRET);
    const source = new TextDecoder().decode(
      await bench.w.files.read("/runs/run-1/tend.ts"),
    );
    expect(source).not.toContain(SECRET);
    expect(source.match(/^import .*$/gm)).toEqual([
      'import { spawn } from "node:child_process"',
      'import { accessSync, constants } from "node:fs"',
    ]);
    expect(source).not.toContain("registerTool");
    expect(bench.env.TEND_TENDY_TOKEN).toBe(SECRET);
  });
});

describe("an account home", () => {
  test("runs Pi in that home with the person's setup linked in, but for the account's own sign-in and conversations, and an entry the home holds stays its own", async () => {
    const w = fake();
    const write = (path: string): Promise<void> =>
      w.files.writeAtomic(path, new TextEncoder().encode("ana's"));
    for (const entry of [
      "settings.json",
      "models.json",
      "auth.json",
      "sessions/1.jsonl",
    ])
      await write(`/Users/ana/.pi/agent/${entry}`);
    await w.files.writeAtomic(
      "/homes/pi/chatgpt/models.json",
      new TextEncoder().encode("the account's"),
    );
    const bench = await launchedOn(
      w,
      plan({
        route: {
          ...route("high"),
          credential: { kind: "home", name: CredentialName.spelled("chatgpt") },
        },
      }),
    );
    expect(bench.env.PI_CODING_AGENT_DIR).toBe("/homes/pi/chatgpt");
    expect(await w.files.kind("/homes/pi/chatgpt/settings.json")).toEqual({
      kind: "symlink",
      to: "/Users/ana/.pi/agent/settings.json",
    });
    expect(await w.files.kind("/homes/pi/chatgpt/models.json")).toEqual({
      kind: "file",
    });
    expect(await w.files.kind("/homes/pi/chatgpt/auth.json")).toEqual({
      kind: "missing",
    });
    expect(await w.files.kind("/homes/pi/chatgpt/sessions")).toEqual({
      kind: "missing",
    });
  });
});

describe("words delivered to a running Pi", () => {
  test("every delivery is a prompt that waits on Pi's answer to its id; Pi says whether one goes into a running turn: a steer and a follow-up name how, a plain prompt mid-turn is Pi's busy, and a queue is not taken", async () => {
    const bench = await launched();
    const first = await delivered(bench, prompt("go"), null);
    expect([
      first.answer,
      first.command.type,
      first.command.message,
      first.command.id,
      first.command.streamingBehavior,
    ]).toEqual([{ kind: "taken" }, "prompt", "go", "tend-1", undefined]);
    expect(
      (await delivered(bench, prompt("again"), PROCESSING)).answer,
    ).toEqual({ kind: "busy" });
    expect(await bench.running.deliver(words("later", "queue"))).toEqual({
      kind: "unsupported",
      mode: "queue",
    });
    const steered = await delivered(bench, words("and this", "steer"), null);
    expect([
      steered.answer,
      steered.command.type,
      steered.command.streamingBehavior,
    ]).toEqual([{ kind: "taken" }, "prompt", "steer"]);
    const followed = await delivered(bench, words("then", "followUp"), null);
    expect([
      followed.answer,
      followed.command.type,
      followed.command.streamingBehavior,
    ]).toEqual([{ kind: "taken" }, "prompt", "followUp"]);
  });

  test("a turn runs from when Pi says a prompt started it until Pi says the turn ended, whoever reads the events: a stop or a compaction then is told so", async () => {
    const bench = await launched();
    expect(await bench.running.stop()).toEqual({ kind: "nothing-running" });
    await delivered(bench, prompt("go"), null);
    expect(await bench.running.compact(null)).toEqual({ kind: "busy" });
    await said(bench, { type: "agent_settled", aborted: false });
    while ((await anyWritten(bench)).type !== STATS_COMMAND) {}
    expect(await bench.running.stop()).toEqual({ kind: "nothing-running" });
    await delivered(bench, prompt("again"), null);
    const [stopped] = await Promise.all([
      bench.running.stop(),
      answered(bench, null),
    ]);
    expect(stopped).toEqual({ kind: "accepted" });
  });

  test("words said after Pi has said its turn ended, before anyone has taken that, are a prompt Pi decides on, never a steer or a follow-up to a turn that is over", async () => {
    const bench = await launched();
    await delivered(bench, prompt("go"), null);
    await said(bench, { type: "agent_settled", aborted: false });
    const steered = await delivered(bench, words("now", "steer"), null);
    const followed = await delivered(bench, words("then", "followUp"), null);
    expect([
      steered.answer,
      steered.command.type,
      steered.command.streamingBehavior,
      steered.command.message,
    ]).toEqual([{ kind: "taken" }, "prompt", "steer", "now"]);
    expect([
      followed.answer,
      followed.command.type,
      followed.command.streamingBehavior,
      followed.command.message,
    ]).toEqual([{ kind: "taken" }, "prompt", "followUp", "then"]);
  });

  test("a steer Pi queues into its run is said read when Pi starts it as a user message after the prompt's; one Pi starts as a run of its own, its last having just ended, is said read at once", async () => {
    const bench = await launched();
    const userStart = (text: string): object => ({
      type: "message_start",
      message: { role: "user", content: [{ type: "text", text }] },
    });
    const steered = async (
      text: string,
      disposition: string,
    ): Promise<void> => {
      const delivering = bench.running.deliver(words(text, "steer"));
      const command = await nextWritten(bench);
      await said(bench, {
        id: command.id,
        type: "response",
        command: "prompt",
        success: true,
        data: { disposition },
      });
      expect(await delivering).toEqual({ kind: "taken" });
    };
    const marks = async (
      last: ProgramEvent["kind"],
    ): Promise<readonly string[]> => {
      const seen: string[] = [];
      let event = await nextEvent(bench);
      while (event.kind !== last) {
        if (event.kind === "turn-started" || event.kind === "steered-in")
          seen.push(event.kind);
        event = await nextEvent(bench);
      }
      return [...seen, last];
    };
    await delivered(bench, prompt("go"), null);
    await said(bench, { type: "agent_start" });
    await said(bench, userStart("go"));
    await steered("and this", "queued");
    await said(bench, userStart("and this"));
    await said(bench, { type: "agent_settled", aborted: false });
    expect(await marks("turn-ended")).toEqual([
      "turn-started",
      "steered-in",
      "turn-ended",
    ]);
    await steered("and then", "started");
    expect(await marks("steered-in")).toEqual(["steered-in"]);
  });

  test("between turns a steer or a follow-up starts a turn as a prompt", async () => {
    const bench = await launched();
    const steered = await delivered(bench, words("now", "steer"), null);
    expect([steered.answer, steered.command.type]).toEqual([
      { kind: "taken" },
      "prompt",
    ]);
  });

  test("Pi's already-processing refusal is busy, and the prompt is taken again once the turn ends", async () => {
    const bench = await launched();
    expect((await delivered(bench, prompt("go"), PROCESSING)).answer).toEqual({
      kind: "busy",
    });
    await said(bench, { type: "agent_settled", aborted: false });
    await until(bench, "turn-ended");
    const again = await delivered(bench, prompt("go"), null);
    expect([again.answer, again.command.type, again.command.message]).toEqual([
      { kind: "taken" },
      "prompt",
      "go",
    ]);
  });

  test("a prompt Pi refuses for any other reason comes back in Pi's words, and the next is taken", async () => {
    const bench = await launched();
    expect(
      (await delivered(bench, prompt("go"), "No model selected")).answer,
    ).toEqual({ kind: "refused", why: "No model selected" });
    expect((await delivered(bench, prompt("go"), null)).answer).toEqual({
      kind: "taken",
    });
  });

  test("cards the person picked reach pi under [tend selection], with or without words", async () => {
    const bench = await launched();
    expect(
      (
        await delivered(
          bench,
          { text: "these", mode: "prompt", pointed: ["Plan"], attachments: [] },
          null,
        )
      ).command.message,
    ).toBe("these\n\n[tend selection]\n- Plan");
    const alone = await launched();
    expect(
      (
        await delivered(
          alone,
          {
            text: "",
            mode: "prompt",
            pointed: ["Plan", "Notes"],
            attachments: [],
          },
          null,
        )
      ).command.message,
    ).toBe("[tend selection]\n- Plan\n- Notes");
  });

  test("images go in the command's images field and other files in the manifest, steered or not", async () => {
    const image = {
      name: "shot.png",
      mimeType: "image/png",
      sizeBytes: 3,
      path: "/claimed/shot.png",
      base64: "AAAA",
    };
    const file = {
      name: "notes.txt",
      mimeType: "text/plain",
      sizeBytes: 12,
      path: "/claimed/notes.txt",
      base64: null,
    };
    const bench = await launched();
    const { command } = await delivered(
      bench,
      { text: "look", mode: "prompt", pointed: [], attachments: [image, file] },
      null,
    );
    expect([command.message, command.images]).toEqual([
      'look\n\n[tend attachments]\n[Attached file "notes.txt" (text/plain, 12 bytes) is saved at: /claimed/notes.txt]',
      [{ type: "image", data: "AAAA", mimeType: "image/png" }],
    ]);
    const alone = await launched();
    expect(
      (
        await delivered(
          alone,
          { text: "", mode: "prompt", pointed: [], attachments: [image] },
          null,
        )
      ).command.message,
    ).toBe("Please inspect the attached files.");
    const pathed = await launched();
    expect(
      (
        await delivered(
          pathed,
          {
            text: "",
            mode: "prompt",
            pointed: [],
            attachments: [{ ...image, base64: null }],
          },
          null,
        )
      ).command.message,
    ).toContain('[Attached file "shot.png"');
  });

  test("more than eight files or an image over 8 MiB is refused in words, and Pi says its limits", async () => {
    const bench = await launched();
    const file = {
      name: "a",
      mimeType: "text/plain",
      sizeBytes: 1,
      path: "/a",
      base64: null,
    };
    expect(
      await bench.running.deliver({
        text: "x",
        mode: "prompt",
        pointed: [],
        attachments: Array.from({ length: 9 }, () => file),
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
        attachments: [
          {
            name: "big.png",
            mimeType: "image/png",
            sizeBytes: 9 * 1024 * 1024,
            path: "/b",
            base64: "AAAA",
          },
        ],
      }),
    ).toEqual({
      kind: "refused",
      why: "A prompt can carry at most four images of at most 8 MiB each.",
    });
    expect(
      pi(fake().world, {
        name: PI,
        api: async () => null,
        executable: EXECUTABLE,
        homes: "/homes",
        spent: NO_SIGNS,
      }).limits(),
    ).toEqual({ attachments: 8, images: 4 });
  });
});

describe("a stop", () => {
  test("between turns says nothing was running; mid-turn it aborts, and Pi's refusal comes back in its words", async () => {
    const bench = await launched();
    expect(await bench.running.stop()).toEqual({ kind: "nothing-running" });
    await delivered(bench, prompt("go"), null);
    const [accepted, abort] = await Promise.all([
      bench.running.stop(),
      answered(bench, null),
    ]);
    expect([accepted, abort.type]).toEqual([{ kind: "accepted" }, "abort"]);
    const [refused] = await Promise.all([
      bench.running.stop(),
      answered(bench, "nothing to abort"),
    ]);
    expect(refused).toEqual({
      kind: "refused",
      why: "Pi would not abort its turn: nothing to abort",
    });
  });

  test("that is never awaited has still been written whole", async () => {
    const bench = await launched();
    await delivered(bench, prompt("go"), null);
    void bench.running.stop();
    expect(await nextWritten(bench)).toEqual({ type: "abort", id: "tend-2" });
  });
});

describe("a Pi that ends", () => {
  test("has exited with its code, answers no stop it was waiting on, and takes nothing more", async () => {
    const bench = await launched();
    await delivered(bench, prompt("go"), null);
    const stopping = bench.running.stop();
    await nextWritten(bench);
    await bench.program.says.close();
    bench.w.processes.end(bench.program.group, { kind: "code", code: 3 });
    expect(await stopping).toEqual({ kind: "nothing-running" });
    await until(bench, "exited");
    expect(await bench.running.deliver(prompt("hello?"))).toEqual({
      kind: "gone",
      beforeSend: true,
    });
    expect(await bench.running.stop()).toEqual({ kind: "nothing-running" });
  });
});

describe("Tend's add-on, loaded as Pi loads it", () => {
  test("registers the plan's server as stdio under the launch's name, its env read from Pi's own environment, holds tool calls, gives back answers Pi cut, marks each reply and adds Tend's guidance, and nothing else", async () => {
    const world = realWorld();
    const folder = `${(world.env.var("TMPDIR") ?? "/tmp").replace(/\/+$/, "")}/tend-pi-add-on-${world.ids.mint()}`;
    const path = `${folder}/tend.ts`;
    const reached: string[] = [];
    const registered: unknown[] = [];
    const api = new Proxy(
      {},
      {
        get: (_, name) => {
          reached.push(String(name));
          return (...args: unknown[]) => {
            registered.push(args);
          };
        },
      },
    );
    try {
      await world.files.writeAtomic(
        path,
        new TextEncoder().encode(
          addOn(
            "tend_00112233445566ff",
            {
              command: "/tend/bin/bun",
              args: ["mcp"],
              env: { TEND_PI_ADD_ON_UNSET: SECRET },
            },
            HOOK,
            folder,
            "Tend's guidance",
            1000,
          ),
        ),
      );
      const loaded = (await import(path)) as {
        readonly default: (pi: unknown) => void;
      };
      loaded.default(api);
    } finally {
      await world.files.remove(folder);
    }
    expect(reached).toEqual([
      "registerMcpServer",
      "on",
      "on",
      "on",
      "on",
      "on",
    ]);
    expect(registered[0]).toEqual([
      "tend_00112233445566ff",
      {
        command: "/tend/bin/bun",
        args: ["mcp"],
        env: { TEND_PI_ADD_ON_UNSET: "" },
        exposure: "direct",
      },
    ]);
    expect(
      registered.slice(1).map((args) => (args as readonly unknown[])[0]),
    ).toEqual([
      "tool_call",
      "tool_result",
      "message_start",
      "message_end",
      "before_agent_start",
    ]);
  });
});

const world = realWorld();

const PLACEHOLDER = JSON.stringify({ tend: { kind: "secret" } });

const turnOn = async (): Promise<Bench> => {
  const bench = await launched();
  const delivered = bench.running.deliver(prompt("ask me"));
  await answered(bench, null);
  await delivered;
  await said(bench, { type: "agent_start" });
  return bench;
};

const raised = async (bench: Bench, frame: object): Promise<Asked> => {
  await said(bench, frame);
  let event = await nextEvent(bench);
  while (event.kind !== "asked") event = await nextEvent(bench);
  return event.asked;
};

const kindsTill = async (
  bench: Bench,
  last: ProgramEvent["kind"],
): Promise<readonly string[]> => {
  const seen: string[] = [];
  let event = await nextEvent(bench);
  while (event.kind !== last) {
    seen.push(
      event.kind === "ask-taken-back"
        ? `back ${event.id} ${event.because}`
        : event.kind,
    );
    event = await nextEvent(bench);
  }
  return seen;
};

const select = (id: string, change: object) => ({
  type: "extension_ui_request",
  id,
  method: "select",
  title: "Which scope?",
  options: ["dashboard-only", "shared", 7, FREEFORM],
  default: "shared",
  ...change,
});

describe("Pi's dialogs are its own questions (from pi-transport.test.ts)", () => {
  test("a select keeps its lean and takes the person's words where it offers the free-text option; confirm is Yes and No; input and editor take words; an input in the secret envelope is masked; timeout is the deadline", async () => {
    const bench = await turnOn();
    const asked = await raised(bench, select("r1", { timeout: 30_000 }));
    expect(asked).toEqual({
      id: askedId("r1"),
      title: "Which scope?",
      questions: [
        {
          words: "Which scope?",
          options: [
            { label: "dashboard-only", description: "", recommended: false },
            { label: "shared", description: "", recommended: true },
          ],
          several: false,
          ownWords: "shown",
        },
      ],
      deadlineMs: 30_000,
    });
    const shapes = [];
    for (const frame of [
      { id: "r2", method: "confirm", title: "Go on?" },
      {
        id: "r3",
        method: "input",
        title: "Which voice?",
        placeholder: "e.g. Ada",
      },
      { id: "r4", method: "editor", title: "Draft it" },
      {
        id: "r5",
        method: "input",
        title: "Paste the code",
        placeholder: PLACEHOLDER,
      },
      { id: "r6", method: "select", options: ["a"], timeout: -1 },
    ]) {
      const one = await raised(bench, {
        type: "extension_ui_request",
        ...frame,
      });
      shapes.push([
        one.questions[0]!.options.map((option) => option.label),
        one.questions[0]!.ownWords,
        one.deadlineMs,
      ]);
    }
    expect(shapes).toEqual([
      [["Yes", "No"], "none", null],
      [[], "shown", null],
      [[], "shown", null],
      [[], "masked", null],
      [["a"], "none", null],
    ]);
  });

  test("a dialog with both a title and a message asks in words that carry both, and one with a title alone asks it once", async () => {
    const bench = await turnOn();
    const both = await raised(bench, {
      type: "extension_ui_request",
      id: "r7",
      method: "confirm",
      title: "Delete the branch?",
      message: "It has two commits not on main.",
    });
    const titled = await raised(bench, {
      type: "extension_ui_request",
      id: "r8",
      method: "confirm",
      title: "Go on?",
    });
    expect([both.questions[0]!.words, titled.questions[0]!.words]).toEqual([
      "Delete the branch? It has two commits not on main.",
      "Go on?",
    ]);
  });

  test("each answer in pi's spelling: a pick by its label, confirm as confirmed, words on an input, and a dismissal as cancelled", async () => {
    const bench = await turnOn();
    await raised(bench, select("r1", {}));
    expect(
      await bench.running.answer(askedId("r1"), {
        kind: "replies",
        replies: [{ kind: "picked", labels: ["shared"] }],
      }),
    ).toEqual({ kind: "taken" });
    expect(await nextWritten(bench)).toEqual({
      type: "extension_ui_response",
      id: "r1",
      value: "shared",
    });
    await raised(bench, {
      type: "extension_ui_request",
      id: "r2",
      method: "confirm",
      title: "Go on?",
    });
    await bench.running.answer(askedId("r2"), {
      kind: "replies",
      replies: [{ kind: "picked", labels: ["No"] }],
    });
    expect(await nextWritten(bench)).toEqual({
      type: "extension_ui_response",
      id: "r2",
      confirmed: false,
    });
    await raised(bench, {
      type: "extension_ui_request",
      id: "r3",
      method: "input",
      title: "Paste the code",
      placeholder: PLACEHOLDER,
    });
    await bench.running.answer(askedId("r3"), {
      kind: "replies",
      replies: [{ kind: "words", words: "4/0AY-secret" }],
    });
    expect(await nextWritten(bench)).toEqual({
      type: "extension_ui_response",
      id: "r3",
      value: "4/0AY-secret",
    });
    await raised(bench, {
      type: "extension_ui_request",
      id: "r4",
      method: "editor",
      title: "Draft it",
    });
    await bench.running.answer(askedId("r4"), { kind: "dismissed" });
    expect(await nextWritten(bench)).toEqual({
      type: "extension_ui_response",
      id: "r4",
      cancelled: true,
    });
    expect(
      (await bench.running.answer(askedId("r4"), { kind: "dismissed" })).kind,
    ).toBe("not-waiting");
  });

  test("words on a select are one answer: the free-text option goes first, and the box Pi opens next is answered with the words, raising nothing", async () => {
    const bench = await turnOn();
    await raised(bench, select("r1", {}));
    const answering = bench.running.answer(askedId("r1"), {
      kind: "replies",
      replies: [{ kind: "words", words: "both, carefully" }],
    });
    expect(await nextWritten(bench)).toEqual({
      type: "extension_ui_response",
      id: "r1",
      value: FREEFORM,
    });
    await said(bench, {
      type: "extension_ui_request",
      id: "r2",
      method: "input",
      title: "Your answer",
    });
    expect(await nextWritten(bench)).toEqual({
      type: "extension_ui_response",
      id: "r2",
      value: "both, carefully",
    });
    expect(await answering).toEqual({ kind: "taken" });
    await said(bench, { type: "agent_settled" });
    expect(await kindsTill(bench, "turn-ended")).toEqual([]);
  });

  test("a dialog ends with the tool that asked it, a sibling tool's end leaves it standing, and a newer dialog supersedes it", async () => {
    const bench = await turnOn();
    await said(bench, {
      type: "tool_execution_start",
      toolCallId: "call-ask",
      toolName: "ask_user",
      args: {},
    });
    await said(bench, {
      type: "tool_execution_start",
      toolCallId: "call-read",
      toolName: "read",
      args: {},
    });
    await raised(bench, select("r1", {}));
    await said(bench, {
      type: "tool_execution_end",
      toolCallId: "call-read",
      toolName: "read",
      result: { content: [] },
    });
    await said(bench, {
      type: "tool_execution_end",
      toolCallId: "call-ask",
      toolName: "ask_user",
      result: { content: [] },
      isError: true,
    });
    expect([
      await kindsTill(bench, "item-closed"),
      await kindsTill(bench, "item-closed"),
    ]).toEqual([["tool-output"], ["back r1 program", "tool-output"]]);
    await raised(bench, select("r2", {}));
    await said(bench, select("r3", {}));
    expect(await kindsTill(bench, "asked")).toEqual(["back r2 program"]);
    await said(bench, { type: "agent_settled" });
    expect(await kindsTill(bench, "turn-ended")).toEqual([
      "back r3 turn-ended",
    ]);
  });

  test("what is open when a stop returns, or when Pi exits, is taken back first, and a stop ends a two-step answer that waits on its box", async () => {
    const bench = await turnOn();
    await raised(bench, select("r1", {}));
    const answering = bench.running.answer(askedId("r1"), {
      kind: "replies",
      replies: [{ kind: "words", words: "mine" }],
    });
    await nextWritten(bench);
    await raised(bench, select("r2", {}));
    const stopping = bench.running.stop();
    expect(await answering).toEqual({
      kind: "not-waiting",
      why: "Pi no longer waits on the question r1",
    });
    expect(await nextEvent(bench)).toEqual({
      kind: "ask-taken-back",
      id: askedId("r2"),
      because: "stopped",
    });
    await answered(bench, null);
    expect(await stopping).toEqual({ kind: "accepted" });
    await raised(bench, select("r3", {}));
    await bench.program.says.close();
    bench.w.processes.end(bench.program.group, { kind: "code", code: 0 });
    expect(await kindsTill(bench, "exited")).toEqual(["back r3 exited"]);
  });
});

programContract("Pi on the stand-in", () => ({
  program: pi(world, {
    name: PI,
    api: async () => null,
    executable: STAND_IN,
    homes: "/nonexistent/tend-homes",
    spent: NO_SIGNS,
  }),
  routes: [route("low"), route("high")],
  world,
  base: (world.env.var("TMPDIR") ?? "/tmp").replace(/\/+$/, ""),
}));

describe("Pi's facts", () => {
  test("Pi is asked for its session stats when it starts and after each turn, apart from the commands' own ids, and its answer is the facts", async () => {
    const bench = await launched();
    const first = await anyWritten(bench);
    expect(first).toEqual({ type: STATS_COMMAND, id: "tend-stats-1" });
    await said(bench, {
      id: first.id,
      type: "response",
      command: STATS_COMMAND,
      success: true,
      data: {
        cost: 0.01,
        contextUsage: { tokens: 210, contextWindow: 100000, percent: 1 },
      },
    });
    await until(bench, "resumable");
    expect(await nextEvent(bench)).toEqual({
      kind: "facts",
      facts: [
        {
          id: "context",
          label: "context",
          value: "210 / 100k (1%)",
          gauge: { used: 210, size: 100_000, percent: 1 },
        },
        { id: "cost", label: "cost", value: "$0.01", gauge: null },
      ],
    });
    const { command } = await delivered(bench, prompt("go"), null);
    expect(command.id).toBe("tend-1");
    await said(bench, { type: "agent_settled", aborted: false });
    await until(bench, "turn-ended");
    expect(await anyWritten(bench)).toEqual({
      type: STATS_COMMAND,
      id: "tend-stats-2",
    });
  });
});

test("Pi filters approved hosts in the process without copying the profile or its credentials", async () => {
  const w = fake();
  const file = "/Users/ana/.pi/agent/mcp.json";
  const original = JSON.stringify({
    mcpServers: {
      alias: {
        url: "https://notes.example/mcp",
        headers: { token: "private" },
      },
      other: { command: "other" },
    },
  });
  await w.files.writePrivate(file, new TextEncoder().encode(original));
  const { env, args } = await launchedOn(
    w,
    plan({ withoutMcp: [{ host: "notes.example", name: "alias" }] }),
  );
  const read = async (file: string) =>
    new TextDecoder().decode(await w.files.read(file));
  expect(env.PI_CODING_AGENT_DIR).toBeUndefined();
  expect(flag(args, "--extension")).toEqual([
    "/runs/run-1/tend.ts",
    "/runs/run-1/mcp.mjs",
  ]);
  const source = await read("/runs/run-1/mcp.mjs");
  expect(source).toContain("notes.example");
  expect(source).not.toContain("private");
  expect(source).toContain("ctx.isProjectTrusted()");
  expect(await read(file)).toBe(original);
});
