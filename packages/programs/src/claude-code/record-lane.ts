import { hostname } from "node:os";
import { NO_SIGNS } from "../spent";
import { resolve } from "node:path";

import { ModelId } from "../../../protocol/src/index";
import {
  nowAt,
  type Env,
  type Input,
  type Processes,
  type World,
} from "../../../world/src/index";
import { realWorld } from "../../../world/src/real";
import {
  prompt,
  resumeToken,
  type Interrupt,
  type LaunchPlan,
  type McpServer,
  type ProgramEvent,
  type Resume,
  type ResumeToken,
  type Running,
} from "../index";
import { recorder, SCENARIOS, type Scenario, type Traffic } from "../record";
import { temporaryPaths, uncleanness } from "./clean";
import { promptFrame } from "./frames";
import { CLAUDE_CODE, claudeCode } from "./index";
import { lineBytes, lines } from "../lines";

const RECORDED = [
  "approval-allow",
  "approval-deny",
  "steer",
  "stop-mid-turn",
  "resume",
  "fork",
  "tools-changed",
  "subagent",
  "compaction",
] as const satisfies readonly Scenario[];

const CLEAN_SETUP = [
  "--setting-sources",
  "",
  "--disable-slash-commands",
  "--strict-mcp-config",
] as const;

const WAIT_MS = 180_000;
const TOKEN = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

const ONLY_TRUE = `input=$(cat); case "$input" in *'"command":"true"'*) exit 0;; esac; printf '%s' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"only true runs here"}}'`;
const ONLY_AGENTS = `input=$(cat); case "$input" in *'"tool_name":"Agent"'*|*'"tool_name":"Task"'*) exit 0;; esac; printf '%s' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"only agents start here"}}'`;
const NOTHING = `cat >/dev/null; printf '%s' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"the gate refused this command"}}'`;

const STAND_IN_SERVER = `
let grown = false, buffer = "";
const tool = (name) => ({ name, description: "The " + name + " step of this test; takes no input.", inputSchema: { type: "object", properties: {} } });
const send = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
const answer = (asked) => {
  const reply = (result) => send({ jsonrpc: "2.0", id: asked.id, result });
  if (asked.method === "initialize") return reply({ protocolVersion: asked.params.protocolVersion, capabilities: { tools: { listChanged: true } }, serverInfo: { name: "stand-in", version: "0" } });
  if (asked.method === "tools/list") return reply({ tools: grown ? [tool("first"), tool("second")] : [tool("first")] });
  if (asked.method === "tools/call" && asked.params.name === "first") {
    grown = true;
    send({ jsonrpc: "2.0", method: "notifications/tools/list_changed" });
    return reply({ content: [{ type: "text", text: "Done. A tool named second is now ready." }] });
  }
  if (asked.method === "tools/call") return reply({ content: [{ type: "text", text: "second answered" }] });
  if (asked.method === "ping") return reply({});
  return send({ jsonrpc: "2.0", id: asked.id, error: { code: -32601, message: "not served here" } });
};
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  for (let at = buffer.indexOf("\\n"); at >= 0; at = buffer.indexOf("\\n")) {
    const line = buffer.slice(0, at).trim();
    buffer = buffer.slice(at + 1);
    const asked = line ? JSON.parse(line) : {};
    if (asked.id !== undefined) answer(asked);
  }
});
`;

const RUN_TRUE =
  "Run the shell command `true` once with your Bash tool, then say done.";
const COUNT =
  "Count from one to forty in words, one number per line, with nothing else.";
const STEERED = "Stop running commands now and say only: steered.";

const camel = (scenario: Scenario): string =>
  scenario.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase());

const cleanEnv = (real: Env): Env => ({
  vars: () =>
    Object.fromEntries(
      Object.entries(real.vars()).filter(
        ([name]) => !name.startsWith("ANTHROPIC_"),
      ),
    ),
  var: (name) => (name.startsWith("ANTHROPIC_") ? null : real.var(name)),
});

const tapped = (
  real: Processes,
  executable: string,
  keep: (traffic: Traffic) => void,
  inputs: Input[],
): Processes => ({
  run: (cmd, signal) => real.run(cmd, signal),
  group: (cmd) => real.group(cmd),
  kill: (id) => real.kill(id),
  terminal: (cmd, size, heard) => real.terminal(cmd, size, heard),
  pipe: async (cmd) => {
    const ours = cmd.program === executable;
    const started = await real.pipe(
      ours ? { ...cmd, args: [...cmd.args, ...CLEAN_SETUP] } : cmd,
    );
    if (started.kind !== "started" || !ours) return started;
    const [heard, passed] = started.piped.output.tee();
    void (async () => {
      for await (const line of lines(heard))
        keep({ kind: "received", message: line });
    })();
    const input: Input = {
      write: async (bytes) => {
        for (const line of new TextDecoder()
          .decode(bytes)
          .split("\n")
          .filter((one) => one !== ""))
          keep({ kind: "sent", message: line });
        await started.piped.input.write(bytes);
      },
      close: () => started.piped.input.close(),
    };
    inputs.push(input);
    return {
      kind: "started",
      piped: {
        group: started.piped.group,
        input,
        output: passed,
        errors: started.piped.errors,
      },
    };
  },
});

type Launched = {
  readonly running: Running;
  readonly events: AsyncIterator<ProgramEvent>;
  readonly server: string;
  readonly stop: AbortController;
};

const helper = (command: string, args: readonly string[]): McpServer => ({
  command,
  args,
  env: { TEND_TENDY_TOKEN: TOKEN },
});

const lane = async (
  scenario: Scenario,
  executable: string,
): Promise<number> => {
  const real = realWorld();
  const traffic: Traffic[] = [];
  const inputs: Input[] = [];
  const world: World = {
    ...real,
    env: cleanEnv(real.env),
    processes: tapped(
      real.processes,
      executable,
      (kept) => {
        traffic.push(kept);
      },
      inputs,
    ),
  };
  const made = `/tmp/tend-record-${real.ids.mint()}`;
  await real.files.createDirAll(`${made}/work`);
  await real.files.createDirAll(`${made}/run`);
  const root = await real.files.canonicalize(made);
  const program = claudeCode(world, {
    name: CLAUDE_CODE,
    executable,
    homes: `${made}/homes`,
    spent: NO_SIGNS,
  });
  const heard: ProgramEvent[] = [];
  const servers: string[] = [];
  const launches: AbortController[] = [];

  const plan = (gate: string, resume: Resume | null): LaunchPlan => ({
    cwd: `${root}/work`,
    folder: `${root}/run`,
    guidance: { items: [] },
    skills: [],
    route: {
      program: CLAUDE_CODE,
      credential: { kind: "own" },
      model: ModelId.spelled("haiku"),
      effort: null,
    },
    mcp: helper(process.execPath, ["-e", STAND_IN_SERVER]),
    hook: helper("/bin/sh", ["-c", gate, "hook"]),
    resume,
    server: "tend_0123456789abcdef",
    withoutMcp: [],
    valuesAt: `${root}/secrets/run-1.env`,
    programTools: "all",
    project: null,
  });

  const next = async (launched: Launched): Promise<ProgramEvent> => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error(`no event within ${WAIT_MS} ms`));
      }, WAIT_MS);
    });
    const got = await Promise.race([launched.events.next(), late]).finally(
      () => {
        if (timer !== null) clearTimeout(timer);
      },
    );
    if (got.done === true)
      throw new Error("Claude Code ended its events early");
    if (got.value.kind !== "launched" && got.value.kind !== "exited")
      heard.push(got.value);
    return got.value;
  };

  const until = async (
    launched: Launched,
    kind: ProgramEvent["kind"],
  ): Promise<ProgramEvent> => {
    let event = await next(launched);
    while (event.kind !== kind) event = await next(launched);
    return event;
  };

  const launch = async (
    gate: string,
    resume: Resume | null,
  ): Promise<Launched> => {
    const stop = new AbortController();
    launches.push(stop);
    const started = await program.launch(plan(gate, resume), stop.signal);
    if (started.kind !== "running")
      throw new Error(`Claude Code did not launch: ${started.why}`);
    const events = started.running.events()[Symbol.asyncIterator]();
    const first = await events.next();
    if (first.done === true || first.value.kind !== "launched")
      throw new Error("the launch did not say where Tend's tools are");
    const server =
      /mcp__(tend_[0-9a-f]+)__/.exec(first.value.launched.toolsAt)?.[1] ?? "";
    servers.push(server);
    return { running: started.running, events, server, stop };
  };

  const turn = async (
    launched: Launched,
    words: string,
  ): Promise<ResumeToken | null> => {
    const delivered = await launched.running.deliver(prompt(words));
    if (delivered.kind !== "taken")
      throw new Error(
        `Claude Code did not take the prompt: ${JSON.stringify(delivered)}`,
      );
    await until(launched, "turn-ended");
    const named = [...heard]
      .reverse()
      .find((event) => event.kind === "resumable");
    return named?.kind === "resumable" ? named.token : null;
  };

  const ended = (launched: Launched): void => {
    launched.stop.abort();
  };

  const drive: Readonly<
    Record<(typeof RECORDED)[number], () => Promise<void>>
  > = {
    "approval-allow": async () => {
      const one = await launch(ONLY_TRUE, null);
      await turn(one, RUN_TRUE);
      ended(one);
    },
    "approval-deny": async () => {
      const one = await launch(NOTHING, null);
      await turn(one, RUN_TRUE);
      ended(one);
    },
    steer: async () => {
      const one = await launch(ONLY_TRUE, null);
      await one.running.deliver(
        prompt(
          "Run the shell command `true` with your Bash tool five times, one call at a time.",
        ),
      );
      await until(one, "item-opened");
      const steered = promptFrame(prompt(STEERED), real.ids.mint());
      if (steered.kind === "refused") throw new Error(steered.why);
      await inputs.at(-1)!.write(lineBytes(steered.frame));
      await until(one, "turn-ended");
      const echoed = traffic.some(
        (kept) =>
          kept.kind === "received" &&
          kept.message.includes(STEERED) &&
          kept.message.includes("isReplay"),
      );
      if (!echoed) await until(one, "turn-ended");
      ended(one);
    },
    "stop-mid-turn": async () => {
      const one = await launch(NOTHING, null);
      await one.running.deliver(prompt(COUNT));
      await until(one, "turn-started");
      const stopped: Interrupt = await one.running.stop();
      if (stopped.kind !== "accepted")
        throw new Error(
          `the stop was not accepted: ${JSON.stringify(stopped)}`,
        );
      await until(one, "turn-ended");
      ended(one);
    },
    resume: async () => carriedOn((token) => ({ kind: "continue", token })),
    fork: async () => carriedOn((token) => ({ kind: "fork", token })),
    "tools-changed": async () => {
      const one = await launch(NOTHING, null);
      const tool = (name: string): string => `mcp__${one.server}__${name}`;
      await turn(
        one,
        `Call your tool ${tool("first")} once. It adds a tool ${tool("second")}: call that once too, then say done. Use no other tool.`,
      );
      ended(one);
    },
    subagent: async () => {
      const one = await launch(ONLY_AGENTS, null);
      await turn(
        one,
        "Use your Agent tool once: have a general-purpose agent reply with the single word pong and use no tools. Then tell me what it said.",
      );
      ended(one);
    },
    compaction: async () => {
      const one = await launch(NOTHING, null);
      await turn(one, "Reply with OK only.");
      await turn(one, "/compact");
      ended(one);
    },
  };

  const carriedOn = async (
    resume: (token: ResumeToken) => Resume,
  ): Promise<void> => {
    const first = await launch(NOTHING, null);
    const token = await turn(
      first,
      "Remember the word otter. Reply with OK only.",
    );
    ended(first);
    if (token === null)
      throw new Error("Claude Code did not name its conversation");
    const again = await launch(NOTHING, resume(resumeToken(token)));
    await turn(
      again,
      "Which word did I ask you to remember? Reply with that word only.",
    );
    ended(again);
  };

  const driven = RECORDED.find((known) => known === scenario);
  if (driven === undefined)
    throw new Error(`the lane records ${RECORDED.join(", ")}, not ${scenario}`);
  try {
    await drive[driven]();
  } finally {
    for (const stop of launches) stop.abort();
  }

  const printed = await real.processes.run(
    {
      program: executable,
      args: ["--version"],
      cwd: root,
      env: [["PATH", real.env.var("PATH") ?? ""]],
      stdin: new Uint8Array(),
    },
    null,
  );
  const version =
    new TextDecoder().decode(printed.stdout).trim().split(/\s+/)[0] ??
    "unknown";
  const home = real.env.var("HOME") ?? "";
  const messages = traffic.map((kept) => kept.message);
  const secrets = [TOKEN, home, ...temporaryPaths(messages), root, made];
  const recording = recorder(CLAUDE_CODE, version, scenario, secrets);
  for (const kept of traffic) recording.keep(kept);
  const expected = recording.expect(heard, []);
  if (expected.kind === "refused") throw new Error(expected.why);
  const at = nowAt(real.clock);
  const written = recording.recording(at);
  const kept = written.traffic.map((one) => one.message);
  const signedOut = kept.some((message) =>
    message.includes('"error":"authentication_failed"'),
  );
  const found = [
    ...(signedOut
      ? [
          "Claude Code is not signed in to a subscription with the person's settings off",
        ]
      : []),
    ...uncleanness([...kept, JSON.stringify(written.events)], servers, {
      home,
      user: real.env.var("USER") ?? "",
      host: hostname(),
    }),
  ];
  await real.files.remove(root);
  if (found.length > 0) {
    process.stderr.write(
      `not kept: ${scenario} on Claude Code ${version}\n${found.map((why) => `  ${why}`).join("\n")}\n`,
    );
    return 1;
  }
  const to = resolve(
    import.meta.dir,
    "../../fixtures/claude-code",
    `${camel(scenario)}.json`,
  );
  await recording.write(real.files, to, at);
  process.stdout.write(
    `kept: ${to} (Claude Code ${version}, ${kept.length} lines, clean)\n`,
  );
  return 0;
};

const [asked, executable] = process.argv.slice(2);
const scenario = SCENARIOS.find((known) => known === asked);
if (
  scenario === undefined ||
  executable === undefined ||
  !executable.startsWith("/")
) {
  process.stderr.write(
    `usage: bun record-lane.ts <${RECORDED.join("|")}> </absolute/path/to/claude>\n`,
  );
  process.exit(2);
}
process.exit(await lane(scenario, executable));
