import { afterEach, describe, expect, test } from "bun:test";
import { unnamedWords } from "../../../protocol/src/references";
import { GROWING_TOOLS } from "../../test-support/growing-tools";
import { sayingItsGateHolds } from "../../test-support/gate-word";
import { NO_SIGNS } from "../spent";
import { MODELS_WITHIN_MS } from "../models";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import { ModelId, SkillName } from "../../../protocol/src/index";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
  type PipedProgram,
} from "../../../world/src/fake";
import { realWorld } from "../../../world/src/real";
import { programContract } from "../contract";
import {
  askedId,
  CredentialName,
  itemRef,
  prompt,
  resumeToken,
  type Asked,
  type Delivery,
  type LaunchPlan,
  type ProgramEvent,
  type Route,
  type Running,
} from "../index";
import { DISMISSED } from "./asks";
import { hookAnswer } from "./hook";
import { CLAUDE_CODE, claudeCode } from "./index";
import { fieldsOf, listOf, textOf, type Fields } from "../fields";
import { lineBytes, lines } from "../lines";
import { installUnder } from "../../../world/src/install";

const EXECUTABLE = "/opt/claude/bin/claude";
const SECRET = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const HOOK = {
  command: "/tend/bin/bun",
  args: [
    "/tend/helper/main.ts",
    "hook",
    "--socket",
    installUnder("/under").socket,
    "--kind",
    "claude-code",
  ],
  env: { TEND_TENDY_TOKEN: SECRET },
};
const STAND_IN = resolve(
  import.meta.dir,
  "../../../../tests/tracer/stand-in.ts",
);

const route = (model: string): Route => ({
  program: CLAUDE_CODE,
  credential: { kind: "own" },
  model: ModelId.spelled(model),
  effort: null,
});

const plan = (): LaunchPlan => ({
  cwd: "/work/tendy",
  folder: "/runs/run-1",
  guidance: { items: [] },
  skills: [],
  route: route("claude-haiku-5-5"),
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
});

const holdingNothing = async (w: FakeWorld): Promise<void> => {
  await w.files.createDirAll("/work/tendy/.git");
  w.processes.script("git", {
    kind: "ends",
    output: {
      exit: { kind: "code", code: 0 },
      stdout: new Uint8Array(),
      stderr: new Uint8Array(),
    },
  });
};

const printing = (w: FakeWorld, version: string): void => {
  w.processes.scriptArgs(EXECUTABLE, ["--version"], {
    kind: "ends",
    output: {
      exit: { kind: "code", code: 0 },
      stdout: new TextEncoder().encode(`${version} (Claude Code)\n`),
      stderr: new Uint8Array(),
    },
  });
};

type Bench = {
  readonly running: Running;
  readonly events: AsyncIterator<ProgramEvent>;
  readonly program: PipedProgram;
  readonly written: AsyncIterator<string>;
  readonly sent: Map<string, string>;
};

const launched = async (
  signal = new AbortController().signal,
  resume: LaunchPlan["resume"] = null,
): Promise<
  Bench & {
    readonly args: readonly string[];
    readonly clock: FakeWorld["clock"];
    readonly env: Readonly<Record<string, string>>;
    readonly end: (code: number) => void;
  }
> => {
  const w = fakeWorld(FAKE_START);
  for (const [name, value] of [
    ["PATH", "/usr/bin"],
    ["HOME", "/Users/person"],
    ["ANTHROPIC_API_KEY", "sk-ant-daemon"],
    ["NAMED_BY_NO_CODE", "kept"],
    ["TEND_TENDY_TOKEN", "daemon's"],
  ] as const)
    w.env.set(name, value);
  w.processes.script(EXECUTABLE, { kind: "runs" });
  printing(w, "2.1.300");
  const { launch, program } = await sayingItsGateHolds(
    w,
    claudeCode(w.world, {
      name: CLAUDE_CODE,
      executable: EXECUTABLE,
      homes: "/homes",
      spent: NO_SIGNS,
    }).launch({ ...plan(), resume }, signal),
  );
  if (launch.kind !== "running")
    throw new Error(`refused: ${JSON.stringify(launch)}`);
  if (program === null) throw new Error("nothing was started");
  const ran = w.processes.ran().find((one) => one.args[0] === "-p");
  if (ran === undefined) throw new Error("nothing ran");
  const written = lines(program.sent)[Symbol.asyncIterator]();
  await written.next();
  const asked = await written.next();
  if (
    asked.done === true ||
    JSON.parse(asked.value).request?.subtype !== "initialize"
  )
    throw new Error(
      `the first line written after the ask whether it is up was not the ask for its commands: ${JSON.stringify(asked.value)}`,
    );
  return {
    clock: w.clock,
    running: launch.running,
    events: launch.running.events()[Symbol.asyncIterator](),
    program,
    written,
    sent: new Map(),
    args: ran.args,
    env: Object.fromEntries(ran.env),
    end: (code) => {
      w.processes.end(program.group, { kind: "code", code });
    },
  };
};

const textsOf = (frame: object): readonly string[] => {
  const { message } = frame as { readonly message?: Fields };
  const content = fieldsOf(message).content;
  return typeof content === "string"
    ? [content]
    : listOf(content).flatMap((block) => textOf(fieldsOf(block).text) ?? []);
};

const says = (bench: Bench, frame: object): Promise<void> =>
  bench.program.says.write(lineBytes(JSON.stringify(frame)));

const lives = async (
  bench: Bench,
  state: "started" | "completed" | "cancelled",
  ...texts: readonly string[]
): Promise<void> => {
  for (const text of texts)
    await says(bench, {
      type: "command_lifecycle",
      state,
      command_uuid: bench.sent.get(text),
    });
};

const said = async (bench: Bench, frame: object): Promise<void> => {
  const texts =
    "isReplay" in frame && frame.isReplay === true
      ? textsOf(frame).filter((text) => bench.sent.has(text))
      : [];
  if (texts.length === 0) return says(bench, frame);
  await lives(bench, "started", ...texts);
  for (const text of texts)
    await says(bench, { ...frame, uuid: bench.sent.get(text) });
};

const nextEvent = async (
  bench: Pick<Bench, "events">,
): Promise<ProgramEvent> => {
  const got = await bench.events.next();
  if (got.done === true) throw new Error("the events ended");
  return got.value;
};

const nextWritten = async (bench: Bench): Promise<unknown> => {
  const got = await bench.written.next();
  if (got.done === true) throw new Error("nothing more was written");
  const { uuid, ...frame } = JSON.parse(got.value);
  if (uuid !== undefined) bench.sent.set(textsOf(frame)[0]!, uuid);
  return frame;
};

describe("files given to Claude Code", () => {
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
    sizeBytes: 5,
    path: "/claimed/notes.txt",
    base64: null,
  };

  test("images inline as base64 blocks after the words, and other files are named in the manifest", async () => {
    const bench = await launched();
    await nextEvent(bench);
    expect(
      await bench.running.deliver({
        text: "look",
        mode: "prompt",
        pointed: [],
        attachments: [image, file],
      }),
    ).toEqual({ kind: "taken" });
    expect(await nextWritten(bench)).toEqual({
      type: "user",
      message: {
        role: "user",
        content: [
          {
            type: "text",
            text: 'look\n\n[tend attachments]\n[Attached file "notes.txt" (text/plain, 5 bytes) is saved at: /claimed/notes.txt]',
          },
          {
            type: "image",
            source: { type: "base64", media_type: "image/png", data: "AAAA" },
          },
        ],
      },
    });
  });

  test("cards the person picked follow the words and the files under [tend selection], one line each", async () => {
    const bench = await launched();
    await nextEvent(bench);
    expect(
      await bench.running.deliver({
        text: "what are these?",
        mode: "prompt",
        pointed: ["Plan", "the words “ship it” in Notes, drawn by Moss"],
        attachments: [file],
      }),
    ).toEqual({ kind: "taken" });
    expect(await nextWritten(bench)).toEqual({
      type: "user",
      message: {
        role: "user",
        content: [
          {
            type: "text",
            text: 'what are these?\n\n[tend attachments]\n[Attached file "notes.txt" (text/plain, 5 bytes) is saved at: /claimed/notes.txt]\n\n[tend selection]\n- Plan\n- the words “ship it” in Notes, drawn by Moss',
          },
        ],
      },
    });
  });

  test("images with no words ask it to look; an image too large to inline goes by its path in the manifest", async () => {
    const bench = await launched();
    await nextEvent(bench);
    await bench.running.deliver({
      text: "",
      mode: "prompt",
      pointed: [],
      attachments: [image],
    });
    expect(await nextWritten(bench)).toMatchObject({
      message: {
        content: [
          { type: "text", text: "Please inspect the attached files." },
          { type: "image" },
        ],
      },
    });
    const big = await launched();
    await nextEvent(big);
    await big.running.deliver({
      text: "",
      mode: "prompt",
      pointed: [],
      attachments: [{ ...image, base64: null }],
    });
    expect(await nextWritten(big)).toEqual({
      type: "user",
      message: {
        role: "user",
        content: [
          {
            type: "text",
            text: '[tend attachments]\n[Attached file "shot.png" (image/png, 3 bytes) is saved at: /claimed/shot.png]',
          },
        ],
      },
    });
  });

  test("more than eight files, more than four images or an image over 8 MiB is refused in words and nothing is written", async () => {
    const bench = await launched();
    await nextEvent(bench);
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
        attachments: Array.from({ length: 5 }, () => image),
      }),
    ).toEqual({
      kind: "refused",
      why: "A prompt can carry at most four images of at most 8 MiB each.",
    });
    expect(
      await bench.running.deliver({
        text: "x",
        mode: "prompt",
        pointed: [],
        attachments: [{ ...image, sizeBytes: 9 * 1024 * 1024 }],
      }),
    ).toEqual({
      kind: "refused",
      why: "A prompt can carry at most four images of at most 8 MiB each.",
    });
    expect(await bench.running.deliver(prompt("then this"))).toEqual({
      kind: "taken",
    });
    expect(await nextWritten(bench)).toEqual({
      type: "user",
      message: { role: "user", content: [{ type: "text", text: "then this" }] },
    });
  });

  test("says a turn takes at most eight files and four images", () => {
    expect(
      claudeCode(fakeWorld(FAKE_START).world, {
        name: CLAUDE_CODE,
        executable: EXECUTABLE,
        homes: "/homes",
        spent: NO_SIGNS,
      }).limits(),
    ).toEqual({ attachments: 8, images: 4 });
  });
});

describe("Claude Code launched through the world", () => {
  test("gets the daemon's whole environment, a variable no code names among it, with the plan's own over the daemon's", async () => {
    const bench = await launched();
    expect(bench.env).toEqual({
      CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: "1",
      PATH: "/usr/bin",
      HOME: "/Users/person",
      ANTHROPIC_API_KEY: "sk-ant-daemon",
      NAMED_BY_NO_CODE: "kept",
      CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS: "1",
      TEND_TENDY_TOKEN: SECRET,
    });
  });

  test("on an account home, is pointed at the home Tend keeps for the account, which links what the person's own Claude Code folder shares and none of its sign-in", async () => {
    const w = fakeWorld(FAKE_START);
    for (const [name, value] of [
      ["PATH", "/usr/bin"],
      ["HOME", "/Users/person"],
      ["CLAUDE_CONFIG_DIR", "/Users/person/.claude"],
    ] as const)
      w.env.set(name, value);
    await w.files.writeAtomic(
      "/Users/person/.claude/settings.json",
      new Uint8Array(),
    );
    await w.files.writeAtomic(
      "/Users/person/.claude/.credentials.json",
      new Uint8Array(),
    );
    w.processes.script(EXECUTABLE, { kind: "runs" });
    printing(w, "2.1.300");
    const onHome = {
      ...plan(),
      route: {
        ...route("claude-haiku-5-5"),
        credential: {
          kind: "home" as const,
          name: CredentialName.spelled("work"),
        },
      },
    };
    const { launch } = await sayingItsGateHolds(
      w,
      claudeCode(w.world, {
        name: CLAUDE_CODE,
        executable: EXECUTABLE,
        homes: "/tend/homes",
        spent: NO_SIGNS,
      }).launch(onHome, new AbortController().signal),
    );
    expect(launch.kind).toBe("running");
    const ran = w.processes
      .ran()
      .filter((one) => one.program === EXECUTABLE)
      .map((one) => Object.fromEntries(one.env).CLAUDE_CONFIG_DIR);
    expect(ran).toEqual([
      "/tend/homes/claude-code/work",
      "/tend/homes/claude-code/work",
    ]);
    expect(
      await w.files.kind("/tend/homes/claude-code/work/settings.json"),
    ).toEqual({ kind: "symlink", to: "/Users/person/.claude/settings.json" });
    expect(
      await w.files.kind("/tend/homes/claude-code/work/.credentials.json"),
    ).toEqual({ kind: "missing" });
  });

  test("on an account home, carries the person's whole MCP setup from their .claude.json, their own servers and each project's, and keeps the account's sign-in and its own state", async () => {
    const w = fakeWorld(FAKE_START);
    for (const [name, value] of [
      ["PATH", "/usr/bin"],
      ["HOME", "/Users/person"],
    ] as const)
      w.env.set(name, value);
    const json = (value: unknown): Uint8Array =>
      new TextEncoder().encode(JSON.stringify(value));
    const project = {
      mcpServers: { notes: { command: "/bin/notes" } },
      enabledMcpjsonServers: ["shared-db"],
      disabledMcpServers: ["noisy"],
      hasTrustDialogAccepted: true,
    };
    await w.files.writeAtomic(
      "/Users/person/.claude.json",
      json({
        oauthAccount: { emailAddress: "person@example.test" },
        orgModelDefaultCache: "person's org",
        mcpServers: { moneta: { command: "/bin/moneta" } },
        projects: { "/work/tendy": project },
      }),
    );
    await w.files.writeAtomic(
      "/tend/homes/claude-code/work/.claude.json",
      json({
        oauthAccount: { emailAddress: "work@example.test" },
        orgModelDefaultCache: "work's org",
        projects: { "/work/elsewhere": { lastCost: 1 } },
      }),
    );
    w.processes.script(EXECUTABLE, { kind: "runs" });
    printing(w, "2.1.300");
    const onHome = {
      ...plan(),
      route: {
        ...route("claude-haiku-5-5"),
        credential: {
          kind: "home" as const,
          name: CredentialName.spelled("work"),
        },
      },
    };
    const { launch } = await sayingItsGateHolds(
      w,
      claudeCode(w.world, {
        name: CLAUDE_CODE,
        executable: EXECUTABLE,
        homes: "/tend/homes",
        spent: NO_SIGNS,
      }).launch(onHome, new AbortController().signal),
    );
    expect(launch.kind).toBe("running");
    expect(
      JSON.parse(
        new TextDecoder().decode(
          await w.files.read("/tend/homes/claude-code/work/.claude.json"),
        ),
      ),
    ).toEqual({
      oauthAccount: { emailAddress: "work@example.test" },
      orgModelDefaultCache: "work's org",
      mcpServers: { moneta: { command: "/bin/moneta" } },
      projects: { "/work/elsewhere": { lastCost: 1 }, "/work/tendy": project },
    });
  });

  test("on a key tag is refused in words, and nothing runs", async () => {
    const w = fakeWorld(FAKE_START);
    w.processes.script(EXECUTABLE, { kind: "runs" });
    const tagged = {
      ...plan(),
      route: {
        ...route("claude-haiku-5-5"),
        credential: {
          kind: "tag" as const,
          name: CredentialName.spelled("spare"),
        },
      },
    };
    const { launch } = await sayingItsGateHolds(
      w,
      claudeCode(w.world, {
        name: CLAUDE_CODE,
        executable: EXECUTABLE,
        homes: "/homes",
        spent: NO_SIGNS,
      }).launch(tagged, new AbortController().signal),
    );
    expect(launch).toEqual({
      kind: "invalid",
      why: "Claude Code runs on an account home or its own sign-in, not on the key tag spare",
    });
    expect(w.processes.ran()).toEqual([]);
  });

  test("writes a prompt as one line, refuses a second while the turn runs, writes a steer into the turn as a line of its own, and takes no queue or follow-up", async () => {
    const bench = await launched();
    expect((await nextEvent(bench)).kind).toBe("launched");
    expect(await bench.running.deliver(steer("before any turn"))).toEqual({
      kind: "busy",
    });
    expect(await bench.running.deliver(prompt("put jam on the shelf"))).toEqual(
      { kind: "taken" },
    );
    expect(await nextWritten(bench)).toEqual({
      type: "user",
      message: {
        role: "user",
        content: [{ type: "text", text: "put jam on the shelf" }],
      },
    });
    expect(await bench.running.deliver(prompt("again"))).toEqual({
      kind: "busy",
    });
    expect(await bench.running.deliver(steer("and the pears"))).toEqual({
      kind: "taken",
    });
    expect(await nextWritten(bench)).toEqual({
      type: "user",
      message: {
        role: "user",
        content: [{ type: "text", text: "and the pears" }],
      },
    });
    for (const mode of ["queue", "followUp"] as const)
      expect(
        await bench.running.deliver({
          text: "later",
          mode,
          attachments: [],
          pointed: [],
        }),
      ).toEqual({ kind: "unsupported", mode });
  });

  test("says it steers", () => {
    expect(
      claudeCode(fakeWorld(FAKE_START).world, {
        name: CLAUDE_CODE,
        executable: EXECUTABLE,
        homes: "/homes",
        spent: NO_SIGNS,
      }).can().steer,
    ).toBe(true);
  });

  test("once Claude Code has said its turn ended, before anyone has taken that, a prompt is taken and a stop finds nothing running", async () => {
    const bench = await launched();
    await bench.running.deliver(prompt("hello"));
    await nextWritten(bench);
    await said(bench, replayed("hello"));
    await said(bench, {
      type: "result",
      subtype: "success",
      usage: { input_tokens: 1, output_tokens: 2 },
    });
    await said(bench, {
      type: "control_request",
      request_id: "heard-it",
      request: { subtype: "unknown" },
    });
    expect(await nextWritten(bench)).toMatchObject({
      type: "control_response",
      response: { request_id: "heard-it" },
    });
    expect(await bench.running.stop()).toEqual({ kind: "nothing-running" });
    expect(await bench.running.deliver(prompt("next"))).toEqual({
      kind: "taken",
    });
  });

  test("a stop that is never awaited has still been written whole, and its answer accepts it", async () => {
    const bench = await launched();
    await bench.running.deliver(prompt("count to forty"));
    await nextWritten(bench);
    const stopping = bench.running.stop();
    expect(await nextWritten(bench)).toEqual({
      type: "control_request",
      request_id: "tend-stop-1",
      request: { subtype: "interrupt", cancel_queued: true },
    });
    await said(bench, {
      type: "control_response",
      response: { subtype: "success", request_id: "tend-stop-1", response: {} },
    });
    expect(await stopping).toEqual({ kind: "accepted" });
  });

  test("reads the program's lines as events and ends with its exit", async () => {
    const bench = await launched();
    await bench.running.deliver(prompt("hello"));
    await nextWritten(bench);
    await said(bench, {
      type: "system",
      subtype: "init",
      session_id: "conversation-1",
    });
    await said(bench, replayed("hello"));
    await said(bench, {
      type: "result",
      subtype: "success",
      usage: { input_tokens: 1, output_tokens: 2 },
    });
    await bench.program.says.close();
    const kinds: string[] = [];
    let got = await bench.events.next();
    while (got.done !== true && got.value.kind !== "turn-ended") {
      kinds.push(got.value.kind);
      got = await bench.events.next();
    }
    expect(kinds).toEqual(["launched", "resumable", "turn-started", "usage"]);
    expect(await bench.running.stop()).toEqual({ kind: "nothing-running" });
    bench.end(3);
    expect(await nextEvent(bench)).toEqual({ kind: "exited", code: 3 });
    expect(await bench.running.deliver(prompt("still there?"))).toEqual({
      kind: "gone",
      beforeSend: true,
    });
  });

  test("asks Claude Code its version before it starts it, and carries the plan's hook into what it says it launched", async () => {
    const bench = await launched();
    const first = await nextEvent(bench);
    expect(first.kind === "launched" && first.launched.hook).toEqual(HOOK);
  });

  test("a gated launch on a Claude Code older than 2.1.295 is refused naming the version it needs, and the program never starts", async () => {
    const w = fakeWorld(FAKE_START);
    w.processes.script(EXECUTABLE, { kind: "runs" });
    printing(w, "2.1.294");
    const { launch } = await sayingItsGateHolds(
      w,
      claudeCode(w.world, {
        name: CLAUDE_CODE,
        executable: EXECUTABLE,
        homes: "/homes",
        spent: NO_SIGNS,
      }).launch(plan(), new AbortController().signal),
    );
    expect(launch.kind).toBe("missing");
    expect(launch.kind === "missing" && launch.why).toContain("2.1.295");
    expect(w.processes.ran().map((one) => one.args)).toEqual([["--version"]]);
  });

  test("a launch writes nothing into the working folder, the repository or Claude Code's own setup", async () => {
    const w = fakeWorld(FAKE_START);
    w.processes.script(EXECUTABLE, { kind: "runs" });
    printing(w, "2.1.300");
    w.env.set("HOME", "/Users/person");
    for (const folder of [
      "/work/tendy",
      "/runs/run-1",
      "/Users/person/.claude",
    ])
      await w.files.createDirAll(folder);
    const { launch } = await sayingItsGateHolds(
      w,
      claudeCode(w.world, {
        name: CLAUDE_CODE,
        executable: EXECUTABLE,
        homes: "/homes",
        spent: NO_SIGNS,
      }).launch(plan(), new AbortController().signal),
    );
    expect(launch.kind).toBe("running");
    const listed = await Promise.all(
      ["/work/tendy", "/Users/person/.claude"].map((folder) =>
        w.files.list(folder),
      ),
    );
    expect(listed).toEqual([[], []]);
  });

  test("a launch with skills writes them as a plugin in the run's folder and points Claude Code at it", async () => {
    const w = fakeWorld(FAKE_START);
    w.processes.script(EXECUTABLE, { kind: "runs" });
    printing(w, "2.1.300");
    const skills = [
      { name: SkillName.spelled("gardening"), body: "Tend the garden." },
      { name: SkillName.spelled("a.b_c-2"), body: "Second." },
    ];
    const { launch } = await sayingItsGateHolds(
      w,
      claudeCode(w.world, {
        name: CLAUDE_CODE,
        executable: EXECUTABLE,
        homes: "/homes",
        spent: NO_SIGNS,
      }).launch({ ...plan(), skills }, new AbortController().signal),
    );
    expect(launch.kind).toBe("running");
    const read = async (path: string): Promise<string> =>
      new TextDecoder().decode(
        await w.files.read(`/runs/run-1/claude-code/${path}`),
      );
    expect([
      await read(".claude-plugin/plugin.json"),
      await read("skills/gardening/SKILL.md"),
      await read("skills/a.b_c-2/SKILL.md"),
    ]).toEqual(['{"name":"tend"}', "Tend the garden.", "Second."]);
    const args = w.processes.ran().find((one) => one.args[0] === "-p")!.args;
    expect(
      args.slice(
        args.indexOf("--plugin-dir"),
        args.indexOf("--plugin-dir") + 2,
      ),
    ).toEqual(["--plugin-dir", "/runs/run-1/claude-code"]);
  });

  test("a launch with no skills names no plugin folder and writes nothing in the run's folder", async () => {
    const w = fakeWorld(FAKE_START);
    w.processes.script(EXECUTABLE, { kind: "runs" });
    await holdingNothing(w);
    printing(w, "2.1.300");
    await w.files.createDirAll("/runs/run-1");
    const { launch } = await sayingItsGateHolds(
      w,
      claudeCode(w.world, {
        name: CLAUDE_CODE,
        executable: EXECUTABLE,
        homes: "/homes",
        spent: NO_SIGNS,
      }).launch(plan(), new AbortController().signal),
    );
    expect(launch.kind).toBe("running");
    expect([
      await w.files.list("/runs/run-1"),
      w.processes
        .ran()
        .find((one) => one.args[0] === "-p")!
        .args.includes("--plugin-dir"),
    ]).toEqual([[], false]);
  });

  test("a launch writes its helper's values privately before the program starts and names no value in its arguments", async () => {
    const w = fakeWorld(FAKE_START);
    w.processes.script(EXECUTABLE, { kind: "runs" });
    await holdingNothing(w);
    printing(w, "2.1.300");
    const seen: string[] = [];
    const { launch } = claudeCode(
      {
        ...w.world,
        files: {
          ...w.world.files,
          writePrivate: async (path, bytes) => {
            seen.push(`wrote ${path}`);
            await w.world.files.writePrivate(path, bytes);
          },
        },
        processes: {
          ...w.world.processes,
          pipe: async (cmd) => {
            seen.push("started");
            return w.world.processes.pipe(cmd);
          },
        },
      },
      {
        name: CLAUDE_CODE,
        executable: EXECUTABLE,
        homes: "/homes",
        spent: NO_SIGNS,
      },
    );
    const at = "/secrets/run-1.env";
    const { mcp, ...rest } = plan();
    const both = { ...rest, mcp: { ...mcp, env: { ...mcp.env, SERVER: "1" } } };
    expect(
      (await sayingItsGateHolds(w, launch(both, new AbortController().signal)))
        .launch.kind,
    ).toBe("running");
    const held = new TextDecoder().decode(await w.files.read(at));
    const args = w.processes.ran().at(-1)!.args.join("\n");
    expect([held, args.includes(SECRET), seen]).toEqual([
      `TEND_TENDY_TOKEN=${SECRET}\nSERVER=1\n`,
      false,
      [`wrote ${at}`, "started"],
    ]);
  });

  test("helper's values that cannot be written refuse the launch, and the program never starts", async () => {
    const w = fakeWorld(FAKE_START);
    w.processes.script(EXECUTABLE, { kind: "runs" });
    printing(w, "2.1.300");
    await w.files.writeAtomic("/secrets", new TextEncoder().encode("x"));
    const { launch } = await sayingItsGateHolds(
      w,
      claudeCode(w.world, {
        name: CLAUDE_CODE,
        executable: EXECUTABLE,
        homes: "/homes",
        spent: NO_SIGNS,
      }).launch(plan(), new AbortController().signal),
    );
    expect(launch.kind).toBe("missing");
    expect(JSON.stringify(launch)).not.toContain(SECRET);
    expect(w.processes.ran().some((one) => one.args[0] === "-p")).toBe(false);
  });

  test("skills that cannot be written refuse the launch, naming the file, and the program never starts", async () => {
    const w = fakeWorld(FAKE_START);
    w.processes.script(EXECUTABLE, { kind: "runs" });
    printing(w, "2.1.300");
    await w.files.writeAtomic(
      "/runs/run-1/claude-code",
      new TextEncoder().encode("in the way"),
    );
    const { launch } = await sayingItsGateHolds(
      w,
      claudeCode(w.world, {
        name: CLAUDE_CODE,
        executable: EXECUTABLE,
        homes: "/homes",
        spent: NO_SIGNS,
      }).launch(
        {
          ...plan(),
          skills: [
            { name: SkillName.spelled("gardening"), body: "Tend the garden." },
          ],
        },
        new AbortController().signal,
      ),
    );
    expect([
      launch.kind,
      launch.kind === "missing" &&
        launch.why.includes("/runs/run-1/claude-code/"),
    ]).toEqual(["missing", true]);
    expect(w.processes.ran().some((one) => one.args[0] === "-p")).toBe(false);
  });

  test("reads each of Claude Code's own calls for the gate", () => {
    const program = claudeCode(fakeWorld(FAKE_START).world, {
      name: CLAUDE_CODE,
      executable: EXECUTABLE,
      homes: "/homes",
      spent: NO_SIGNS,
    });
    expect([
      program.ownCall("Bash", { command: "bun test" }),
      program.ownCall("Grep", { pattern: "x" }),
      program.ownCall("WebSearch", { query: "bun hooks" }),
      program.ownCall("mcp__github__get_issue", { number: 1 }),
    ]).toEqual([
      { kind: "command", line: "bun test" },
      { kind: "tool", call: "read", subject: "." },
      { kind: "tool", call: "web", subject: "bun hooks" },
      {
        kind: "tool",
        call: "mcp",
        subject: 'mcp__github__get_issue {"number":1}',
      },
    ]);
  });

  test("is missing when the program is not there", async () => {
    const w = fakeWorld(FAKE_START);
    const { launch } = await sayingItsGateHolds(
      w,
      claudeCode(w.world, {
        name: CLAUDE_CODE,
        executable: EXECUTABLE,
        homes: "/homes",
        spent: NO_SIGNS,
      }).launch(plan(), new AbortController().signal),
    );
    expect(launch.kind).toBe("missing");
  });
});

const QUESTION_REQUEST = {
  type: "control_request",
  request_id: "c3f880f4-52fd-429e-b4ae-9c093d863199",
  request: {
    subtype: "can_use_tool",
    tool_name: "AskUserQuestion",
    display_name: "AskUserQuestion",
    input: {
      questions: [
        {
          question: "Which fruit do you prefer?",
          header: "Fruit",
          options: [
            { label: "Apples", description: "Crisp" },
            { label: "Bananas", description: "Soft" },
          ],
          multiSelect: false,
        },
      ],
    },
    tool_use_id: "toolu_01NP5K7z8Vp7LE4a51Pvryfw",
    requires_user_interaction: true,
  },
};

const REQUEST = askedId(QUESTION_REQUEST.request_id);

const withQuestions = (questions: unknown): object => ({
  ...QUESTION_REQUEST,
  request: { ...QUESTION_REQUEST.request, input: { questions } },
});

const askedIn = async (bench: Bench, frame: object): Promise<Asked> => {
  await said(bench, frame);
  let event = await nextEvent(bench);
  while (event.kind !== "asked") event = await nextEvent(bench);
  return event.asked;
};

const turnBegun = async (): Promise<
  Bench & { readonly end: (code: number) => void }
> => {
  const bench = await launched();
  await bench.running.deliver(prompt("ask me"));
  await nextWritten(bench);
  return bench;
};

const allowed = (answers: object): object => ({
  type: "control_response",
  response: {
    subtype: "success",
    request_id: REQUEST,
    response: { behavior: "allow", updatedInput: { answers } },
  },
});

const untilKind = async (
  bench: Bench,
  kind: ProgramEvent["kind"],
): Promise<ProgramEvent> => {
  let got = await nextEvent(bench);
  while (got.kind !== kind) got = await nextEvent(bench);
  return got;
};

const steer = (text: string): Delivery => ({
  text,
  mode: "steer",
  attachments: [],
  pointed: [],
});

const replayed = (...texts: readonly string[]): object => ({
  type: "user",
  message: {
    role: "user",
    content: texts.map((text) => ({ type: "text", text })),
  },
  session_id: "conversation-1",
  isReplay: true,
});

const RESULT = {
  type: "result",
  subtype: "success",
  usage: { input_tokens: 1, output_tokens: 2 },
};

const SKIPPED: readonly ProgramEvent["kind"][] = [
  "resumable",
  "usage",
  "facts",
  "commands",
];

const eventsUntil = async (
  bench: Pick<Bench, "events">,
  kind: ProgramEvent["kind"],
) => {
  const seen: ProgramEvent[] = [];
  for (;;) {
    const event = await nextEvent(bench);
    if (!SKIPPED.includes(event.kind) || event.kind === kind) seen.push(event);
    if (event.kind === kind) return seen;
  }
};

const kindsUntil = async (bench: Bench, kind: ProgramEvent["kind"]) =>
  (await eventsUntil(bench, kind)).map((event) => event.kind);

const begunWith = async (
  words: string,
): Promise<Bench & { readonly end: (code: number) => void }> => {
  const bench = await launched();
  expect((await nextEvent(bench)).kind).toBe("launched");
  expect(await bench.running.deliver(prompt(words))).toEqual({ kind: "taken" });
  await nextWritten(bench);
  await said(bench, replayed(words));
  expect(await kindsUntil(bench, "turn-started")).toEqual(["turn-started"]);
  return bench;
};

const reply = (text: string) => ({
  type: "assistant",
  uuid: "answer",
  message: { role: "assistant", content: [{ type: "text", text }] },
});

const steering = () => begunWith("run `sleep 6` three times");

const useTool = async (
  bench: Bench,
  id: string,
  name: string,
  input: object,
  output: string,
  decision: "allow" | "reject",
) => {
  await said(bench, {
    type: "assistant",
    message: {
      role: "assistant",
      content: [{ type: "tool_use", id, name, input }],
    },
  });
  await said(bench, {
    type: "user",
    tool_result_meta: [{ id, permission_decision: { decision } }],
    message: {
      role: "user",
      content: [
        {
          type: "tool_result",
          tool_use_id: id,
          content: output,
          is_error: decision === "reject",
        },
      ],
    },
  });
};

describe("Claude Code runs over controlled process streams", () => {
  for (const [scenario, gate, outcome] of [
    ["approval-allow", { kind: "allow" }, { kind: "done" }],
    [
      "approval-deny",
      { kind: "refuse", reason: "only reads" },
      { kind: "blocked", why: "Tend's gate refused this call: only reads" },
    ],
  ] as const) {
    test(`${scenario}: the command closes as ${outcome.kind} with the gate's answer`, async () => {
      const bench = await begunWith("Run true");
      const { code, stdout } = hookAnswer(gate);
      expect(code).toBe(0);
      const answer =
        stdout === "" ? null : JSON.parse(stdout).hookSpecificOutput;
      const decision =
        answer?.permissionDecision === "deny" ? "reject" : "allow";
      await useTool(
        bench,
        "shell",
        "Bash",
        { command: "true" },
        answer?.permissionDecisionReason ?? "",
        decision,
      );
      await said(bench, RESULT);
      expect(await eventsUntil(bench, "turn-ended")).toMatchObject([
        {
          kind: "item-opened",
          item: "shell",
          what: { kind: "call", does: "shell" },
        },
        { kind: "tool-input", item: "shell", input: { command: "true" } },
        {
          kind: "tool-output",
          item: "shell",
          output: {
            kind: "whole",
            text: outcome.kind === "done" ? "" : outcome.why,
          },
        },
        { kind: "item-closed", item: "shell", outcome },
        { kind: "turn-ended" },
      ]);
    });
  }

  const conversation = async (
    bench: Awaited<ReturnType<typeof launched>>,
    id: string,
    history: ReadonlyMap<string, string>,
  ) => {
    const at = bench.args.indexOf("--resume");
    const prior = at < 0 ? null : bench.args[at + 1];
    const session =
      prior && !bench.args.includes("--fork-session") ? prior : id;
    await said(bench, { type: "system", subtype: "init", session_id: session });
    return { session, remembered: prior ? history.get(prior) : null };
  };

  for (const [scenario, kind, expected] of [
    ["resume", "continue", "original"],
    ["fork", "fork", "branch"],
  ] as const) {
    test(`${scenario}: the remembered word survives and the next resume token names ${expected}`, async () => {
      const first = await launched();
      await first.running.deliver(prompt("Remember otter"));
      await nextWritten(first);
      const history = new Map<string, string>();
      const started = await conversation(first, "original", history);
      history.set(started.session, "otter");
      await said(first, {
        ...replayed("Remember otter"),
        session_id: started.session,
      });
      await said(first, RESULT);
      const named = await untilKind(first, "resumable");
      if (named.kind !== "resumable") throw new Error("No session to continue");
      await eventsUntil(first, "turn-ended");
      first.end(0);
      const again = await launched(new AbortController().signal, {
        kind,
        token: named.token,
      });
      expect(await again.running.deliver(prompt("Which word?"))).toEqual({
        kind: "taken",
      });
      await nextWritten(again);
      const { session, remembered } = await conversation(
        again,
        "branch",
        history,
      );
      await said(again, { ...replayed("Which word?"), session_id: session });
      await said(again, reply(remembered ?? "unknown"));
      await said(again, RESULT);
      expect(await untilKind(again, "resumable")).toEqual({
        kind: "resumable",
        token: resumeToken(expected),
      });
      expect(await eventsUntil(again, "turn-ended")).toContainEqual({
        kind: "text-delta",
        item: itemRef("answer"),
        text: "otter",
      });
      again.end(0);
    });
  }

  test("subagent: the delegated task returns pong to its parent, which answers once", async () => {
    const bench = await begunWith("Delegate a ping");
    await useTool(
      bench,
      "child",
      "Agent",
      { description: "Check ping", prompt: "Reply pong" },
      "pong",
      "allow",
    );
    await said(bench, reply("It said pong"));
    await said(bench, RESULT);
    expect(await eventsUntil(bench, "turn-ended")).toMatchObject([
      {
        kind: "item-opened",
        item: "child",
        what: { kind: "agent", name: "Check ping" },
      },
      { kind: "tool-input", item: "child" },
      { kind: "tool-output", item: "child", output: { text: "pong" } },
      { kind: "item-closed", item: "child", outcome: { kind: "done" } },
      { kind: "item-opened", what: { kind: "message" } },
      { kind: "text-delta", text: "It said pong" },
      { kind: "item-closed", outcome: { kind: "done" } },
      { kind: "turn-ended" },
    ]);
  });
});

const BACKGROUND_FINISHED = {
  type: "system",
  subtype: "task_notification",
  task_id: "bg-1",
  tool_use_id: "toolu-bg",
  status: "completed",
  summary: 'Background command "sleep 8" completed (exit code 0)',
  session_id: "conversation-1",
};

const woken = (text: string): readonly object[] => [
  {
    type: "system",
    subtype: "task_updated",
    task_id: "bg-1",
    patch: { status: "completed" },
    session_id: "conversation-1",
  },
  BACKGROUND_FINISHED,
  {
    type: "system",
    subtype: "background_tasks_changed",
    tasks: [],
    session_id: "conversation-1",
  },
  {
    type: "stream_event",
    event: {
      type: "message_start",
      message: {
        id: "msg-woken",
        model: "claude-haiku",
        usage: { input_tokens: 1, output_tokens: 0 },
      },
    },
    session_id: "conversation-1",
  },
  {
    type: "assistant",
    message: {
      id: "msg-woken",
      role: "assistant",
      content: [{ type: "text", text }],
    },
    session_id: "conversation-1",
  },
];

const turnEdges = (kind: string): boolean =>
  ["turn-started", "own-turn-started", "goes-on", "turn-ended"].includes(kind);

describe("a turn Claude Code starts on its own once a background command it left running finishes", () => {
  const rested = async (): Promise<
    Bench & { readonly end: (code: number) => void }
  > => {
    const bench = await steering();
    await said(bench, RESULT);
    expect(await kindsUntil(bench, "turn-ended")).toEqual(["turn-ended"]);
    return bench;
  };

  test("is a turn: it starts at Claude Code's first words, a prompt waits while it runs, and it ends at its result", async () => {
    const bench = await rested();
    for (const frame of woken("WOKEN")) await said(bench, frame);
    expect(await kindsUntil(bench, "own-turn-started")).toEqual([
      "background",
      "own-turn-started",
    ]);
    expect(await bench.running.deliver(prompt("too soon"))).toEqual({
      kind: "busy",
    });
    await said(bench, RESULT);
    expect((await kindsUntil(bench, "turn-ended")).filter(turnEdges)).toEqual([
      "turn-ended",
    ]);
    expect(await bench.running.deliver(prompt("next"))).toEqual({
      kind: "taken",
    });
  });

  test("can be stopped like any turn, and ends at the stopped turn's result", async () => {
    const bench = await rested();
    for (const frame of woken("WOKEN")) await said(bench, frame);
    await kindsUntil(bench, "own-turn-started");
    const stopping = bench.running.stop();
    expect(await nextWritten(bench)).toEqual({
      type: "control_request",
      request_id: "tend-stop-1",
      request: { subtype: "interrupt", cancel_queued: true },
    });
    await said(bench, {
      type: "control_response",
      response: { subtype: "success", request_id: "tend-stop-1", response: {} },
    });
    expect(await stopping).toEqual({ kind: "accepted" });
    await said(bench, {
      type: "result",
      subtype: "error_during_execution",
      is_error: true,
      usage: { input_tokens: 0, output_tokens: 0 },
    });
    expect((await kindsUntil(bench, "turn-ended")).filter(turnEdges)).toEqual([
      "turn-ended",
    ]);
    expect(await bench.running.deliver(prompt("next"))).toEqual({
      kind: "taken",
    });
  });

  test("is seen after a stop that cancelled a steer and drew no result of its own", async () => {
    const bench = await steering();
    await bench.running.deliver(steer("never read"));
    await nextWritten(bench);
    await said(bench, RESULT);
    const stopping = bench.running.stop();
    await nextWritten(bench);
    await lives(bench, "cancelled", "never read");
    await said(bench, {
      type: "control_response",
      response: {
        subtype: "success",
        request_id: "tend-stop-1",
        response: { still_queued: [] },
      },
    });
    expect(await stopping).toEqual({ kind: "accepted" });
    expect(await kindsUntil(bench, "turn-ended")).toEqual([
      "goes-on",
      "turn-ended",
    ]);
    for (const frame of woken("WOKEN")) await said(bench, frame);
    expect(await kindsUntil(bench, "own-turn-started")).toEqual([
      "background",
      "own-turn-started",
    ]);
    await said(bench, RESULT);
    expect((await kindsUntil(bench, "turn-ended")).filter(turnEdges)).toEqual([
      "turn-ended",
    ]);
  });

  test("run just before a prompt handed over at the same moment, leaves the prompt's own turn busy", async () => {
    const bench = await rested();
    expect(await bench.running.deliver(prompt("next"))).toEqual({
      kind: "taken",
    });
    await nextWritten(bench);
    for (const frame of woken("WOKEN")) await said(bench, frame);
    await said(bench, RESULT);
    expect((await kindsUntil(bench, "goes-on")).filter(turnEdges)).toEqual([
      "own-turn-started",
      "goes-on",
    ]);
    await said(bench, replayed("next"));
    expect(await kindsUntil(bench, "turn-started")).toEqual(["turn-started"]);
    expect(await bench.running.deliver(prompt("too soon"))).toEqual({
      kind: "busy",
    });
  });

  test("after a stop whose result came before its answer, takes a steer like any turn", async () => {
    const bench = await steering();
    const stopping = bench.running.stop();
    await nextWritten(bench);
    await said(bench, {
      type: "result",
      subtype: "error_during_execution",
      is_error: true,
      usage: { input_tokens: 0, output_tokens: 0 },
    });
    expect(await kindsUntil(bench, "turn-ended")).toEqual(["turn-ended"]);
    await said(bench, {
      type: "control_response",
      response: { subtype: "success", request_id: "tend-stop-1", response: {} },
    });
    expect(await stopping).toEqual({ kind: "accepted" });
    for (const frame of woken("WOKEN")) await said(bench, frame);
    expect(await kindsUntil(bench, "own-turn-started")).toEqual([
      "background",
      "own-turn-started",
    ]);
    expect(await bench.running.deliver(steer("and this"))).toEqual({
      kind: "taken",
    });
  });

  test("is not begun by a background subagent's words: only Claude Code's own answer begins a turn", async () => {
    const bench = await rested();
    await said(bench, {
      type: "stream_event",
      parent_tool_use_id: "toolu-agent",
      event: {
        type: "message_start",
        message: {
          id: "msg-sub",
          usage: { input_tokens: 1, output_tokens: 0 },
        },
      },
      session_id: "conversation-1",
    });
    await said(bench, {
      type: "assistant",
      parent_tool_use_id: "toolu-agent",
      message: {
        id: "msg-sub",
        role: "assistant",
        content: [{ type: "text", text: "sub" }],
      },
      session_id: "conversation-1",
    });
    expect(await bench.running.deliver(prompt("next"))).toEqual({
      kind: "taken",
    });
  });
});

describe("a message steered into Claude Code's running turn", () => {
  test("steer: the new answer arrives inside the running turn, which ends once", async () => {
    const bench = await steering();
    expect(await bench.running.deliver(steer("stop after this one"))).toEqual({
      kind: "taken",
    });
    await nextWritten(bench);
    await said(bench, replayed("stop after this one"));
    await said(bench, reply("steered"));
    await said(bench, RESULT);
    expect(await eventsUntil(bench, "turn-ended")).toMatchObject([
      { kind: "steered-in" },
      { kind: "item-opened", what: { kind: "message" } },
      { kind: "text-delta", text: "steered" },
      { kind: "item-closed", outcome: { kind: "done" } },
      { kind: "turn-ended" },
    ]);
    expect(await bench.running.deliver(prompt("next"))).toEqual({
      kind: "taken",
    });
  });

  test("still unread at the result, runs as Claude Code's next turn inside the same run: no end until that turn's result", async () => {
    const bench = await steering();
    await bench.running.deliver(steer("and then say done"));
    await nextWritten(bench);
    await said(bench, RESULT);
    await said(bench, {
      type: "system",
      subtype: "init",
      session_id: "conversation-1",
    });
    await said(bench, replayed("and then say done"));
    expect(await kindsUntil(bench, "steered-in")).toEqual([
      "goes-on",
      "steered-in",
    ]);
    expect(await bench.running.deliver(prompt("too soon"))).toEqual({
      kind: "busy",
    });
    await said(bench, RESULT);
    expect(await kindsUntil(bench, "turn-ended")).toEqual(["turn-ended"]);
    expect(await bench.running.deliver(prompt("next"))).toEqual({
      kind: "taken",
    });
  });

  test("two steered before Claude Code reads either arrive as one message, each said read", async () => {
    const bench = await steering();
    await bench.running.deliver(steer("the jam"));
    await bench.running.deliver(steer("and the pears"));
    await nextWritten(bench);
    await nextWritten(bench);
    await said(bench, replayed("the jam", "and the pears"));
    await said(bench, RESULT);
    expect(await kindsUntil(bench, "turn-ended")).toEqual([
      "steered-in",
      "steered-in",
      "turn-ended",
    ]);
  });

  test("a stop cancels what was steered and not yet read, and once its turn has had its result the stop's answer ends the run", async () => {
    const bench = await steering();
    await bench.running.deliver(steer("never read"));
    await nextWritten(bench);
    await said(bench, RESULT);
    const stopping = bench.running.stop();
    expect(await nextWritten(bench)).toEqual({
      type: "control_request",
      request_id: "tend-stop-1",
      request: { subtype: "interrupt", cancel_queued: true },
    });
    await lives(bench, "cancelled", "never read");
    await said(bench, {
      type: "control_response",
      response: {
        subtype: "success",
        request_id: "tend-stop-1",
        response: { still_queued: [] },
      },
    });
    expect(await stopping).toEqual({ kind: "accepted" });
    expect(await kindsUntil(bench, "turn-ended")).toEqual([
      "goes-on",
      "turn-ended",
    ]);
    expect(await bench.running.deliver(prompt("next"))).toEqual({
      kind: "taken",
    });
  });

  test("stop-mid-turn: a stop ends the run at the interrupted result without reading a cancelled steer", async () => {
    const bench = await steering();
    await bench.running.deliver(steer("never read"));
    await nextWritten(bench);
    const stopping = bench.running.stop();
    await nextWritten(bench);
    await lives(bench, "cancelled", "never read");
    await said(bench, {
      type: "control_response",
      response: {
        subtype: "success",
        request_id: "tend-stop-1",
        response: { still_queued: [] },
      },
    });
    expect(await stopping).toEqual({ kind: "accepted" });
    await said(bench, {
      type: "result",
      subtype: "error_during_execution",
      is_error: true,
      usage: { input_tokens: 0, output_tokens: 0 },
    });
    expect(await kindsUntil(bench, "turn-ended")).toEqual(["turn-ended"]);
    expect(await bench.running.stop()).toEqual({ kind: "nothing-running" });
    expect(await bench.running.deliver(prompt("next"))).toEqual({
      kind: "taken",
    });
  });

  test("a stop asked as Claude Code begins the turn of a steer stops that turn: its words are said read, and nothing runs after it", async () => {
    const bench = await steering();
    await bench.running.deliver(steer("late words"));
    await nextWritten(bench);
    await said(bench, RESULT);
    const stopping = bench.running.stop();
    await nextWritten(bench);
    await said(bench, replayed("late words"));
    await said(bench, {
      type: "control_response",
      response: {
        subtype: "success",
        request_id: "tend-stop-1",
        response: { still_queued: [], cancelled: [] },
      },
    });
    expect(await stopping).toEqual({ kind: "accepted" });
    await said(bench, {
      type: "result",
      subtype: "error_during_execution",
      is_error: true,
      usage: { input_tokens: 0, output_tokens: 0 },
    });
    await lives(bench, "cancelled", "late words");
    expect(await kindsUntil(bench, "turn-ended")).toEqual([
      "goes-on",
      "steered-in",
      "turn-ended",
    ]);
    expect(await bench.running.deliver(prompt("next"))).toEqual({
      kind: "taken",
    });
  });

  test("two steers read after a turn that was held for its background work are both read after it, though the first is replayed before the next turn says that it begins", async () => {
    const bench = await steering();
    await said(bench, {
      type: "system",
      subtype: "session_state_changed",
      state: "running",
    });
    await said(bench, {
      type: "system",
      subtype: "task_started",
      task_id: "bg-1",
    });
    for (const words of ["one", "two"]) {
      await bench.running.deliver(steer(words));
      await nextWritten(bench);
    }
    await said(bench, BACKGROUND_FINISHED);
    await said(bench, RESULT);
    await said(bench, replayed("one"));
    await said(bench, {
      type: "system",
      subtype: "init",
      session_id: "conversation-1",
    });
    await said(bench, replayed("two"));
    await said(bench, RESULT);
    await said(bench, {
      type: "system",
      subtype: "session_state_changed",
      state: "idle",
    });
    expect(
      (await kindsUntil(bench, "turn-ended")).filter(
        (kind) => turnEdges(kind) || kind === "steered-in",
      ),
    ).toEqual(["goes-on", "steered-in", "steered-in", "turn-ended"]);
  });

  const INTERRUPTED = {
    type: "result",
    subtype: "error_during_execution",
    is_error: true,
    usage: { input_tokens: 0, output_tokens: 0 },
  };
  const accepted = {
    type: "control_response",
    response: { subtype: "success", request_id: "tend-stop-1", response: {} },
  };
  const edgesBeforeTheNext = async (
    bench: Bench,
  ): Promise<readonly string[]> => {
    await said(bench, {
      type: "control_request",
      request_id: "heard-it",
      request: { subtype: "unknown" },
    });
    await nextWritten(bench);
    expect(await bench.running.deliver(prompt("the next one"))).toEqual({
      kind: "taken",
    });
    await nextWritten(bench);
    await said(bench, replayed("the next one"));
    return (await kindsUntil(bench, "turn-started")).filter(turnEdges);
  };

  test("a scheduled turn can be stopped before its first answer", async () => {
    const bench = await launched();
    await nextEvent(bench);
    await said(bench, {
      type: "command_lifecycle",
      state: "started",
      command_uuid: "scheduled",
    });
    await said(bench, { type: "system", subtype: "init", session_id: "shop" });
    expect(await kindsUntil(bench, "resumable")).toEqual([
      "own-turn-started",
      "resumable",
    ]);
    const stopping = bench.running.stop();
    expect(await nextWritten(bench)).toMatchObject({
      request: { subtype: "interrupt" },
    });
    await said(bench, accepted);
    await said(bench, INTERRUPTED);
    expect(await stopping).toEqual({ kind: "accepted" });
    expect(await kindsUntil(bench, "turn-ended")).toEqual(["turn-ended"]);
  });

  test("a scheduled turn releases a result held for background work before it begins", async () => {
    const bench = await steering();
    await said(bench, {
      type: "system",
      subtype: "session_state_changed",
      state: "running",
    });
    await said(bench, {
      type: "system",
      subtype: "task_started",
      task_id: "bg-1",
    });
    await said(bench, BACKGROUND_FINISHED);
    await said(bench, RESULT);
    await said(bench, {
      type: "command_lifecycle",
      command_uuid: "scheduled",
      state: "started",
    });
    await said(bench, { type: "system", subtype: "init", session_id: "shop" });
    expect((await kindsUntil(bench, "resumable")).filter(turnEdges)).toEqual([
      "turn-ended",
      "own-turn-started",
    ]);
  });

  test("a slash command's answer before its replay does not start a scheduled turn", async () => {
    const bench = await launched();
    await nextEvent(bench);
    await bench.running.deliver(prompt("/cost"));
    await nextWritten(bench);
    await lives(bench, "started", "/cost");
    await said(bench, { type: "assistant", message: { content: [] } });
    await says(bench, { ...replayed("/usage"), uuid: bench.sent.get("/cost") });
    await said(bench, RESULT);
    expect(await kindsUntil(bench, "turn-ended")).toEqual([
      "turn-started",
      "turn-ended",
    ]);
  });

  test("a stop that cancels a prompt behind a turn of Claude Code's own, before that turn said a word, ends the run once", async () => {
    const bench = await steering();
    await said(bench, RESULT);
    await kindsUntil(bench, "turn-ended");
    await bench.running.deliver(prompt("never started"));
    await nextWritten(bench);
    const stopping = bench.running.stop();
    await nextWritten(bench);
    await lives(bench, "cancelled", "never started");
    await said(bench, accepted);
    await said(bench, INTERRUPTED);
    await stopping;
    expect(await edgesBeforeTheNext(bench)).toEqual([
      "turn-ended",
      "turn-started",
    ]);
  });

  test.each(["while a turn runs", "between two turns"] as const)(
    "a stop that cancels two steers %s ends the run once, and only when that turn is over",
    async (when) => {
      const bench = await steering();
      const between = when === "between two turns";
      for (const words of ["one", "two"]) {
        await bench.running.deliver(steer(words));
        await nextWritten(bench);
      }
      if (between) await said(bench, RESULT);
      const stopping = bench.running.stop();
      await nextWritten(bench);
      await lives(bench, "cancelled", "one", "two");
      await said(bench, accepted);
      await stopping;
      const whileItRuns = between
        ? "over"
        : (await bench.running.deliver(prompt("too soon"))).kind;
      if (!between) await said(bench, INTERRUPTED);
      if (!between) await kindsUntil(bench, "turn-ended");
      expect([whileItRuns, await edgesBeforeTheNext(bench)]).toEqual([
        between ? "over" : "busy",
        between ? ["goes-on", "turn-ended", "turn-started"] : ["turn-started"],
      ]);
    },
  );

  test("a prompt Claude Code only said it starts is not said read, since it has not kept it yet, so an exit there leaves it unread", async () => {
    const bench = await launched();
    expect((await nextEvent(bench)).kind).toBe("launched");
    await bench.running.deliver(prompt("not kept yet"));
    await nextWritten(bench);
    await lives(bench, "started", "not kept yet");
    await bench.program.says.close();
    bench.end(1);
    expect(await kindsUntil(bench, "exited")).toEqual(["exited"]);
  });

  test("a message Claude Code completes without ever saying that it read it does not keep the run open", async () => {
    const bench = await steering();
    await bench.running.deliver(steer("unread"));
    await nextWritten(bench);
    await said(bench, RESULT);
    await lives(bench, "started", "unread");
    await lives(bench, "completed", "unread");
    expect((await kindsUntil(bench, "turn-ended")).filter(turnEdges)).toEqual([
      "goes-on",
      "turn-ended",
    ]);
  });

  test("a compaction Claude Code makes for itself and that fails begins no turn inside the one that runs", async () => {
    const bench = await steering();
    for (const frame of [
      { type: "system", subtype: "status", status: "compacting" },
      {
        type: "system",
        subtype: "status",
        status: null,
        compact_result: "failed",
      },
      RESULT,
    ])
      await said(bench, frame);
    expect((await kindsUntil(bench, "turn-ended")).filter(turnEdges)).toEqual([
      "turn-ended",
    ]);
  });

  test("a prompt a stop cancels before Claude Code starts it ends the run there, since no result comes", async () => {
    const bench = await launched();
    expect((await nextEvent(bench)).kind).toBe("launched");
    await bench.running.deliver(prompt("never started"));
    await nextWritten(bench);
    const stopping = bench.running.stop();
    await nextWritten(bench);
    await lives(bench, "cancelled", "never started");
    await said(bench, {
      type: "control_response",
      response: { subtype: "success", request_id: "tend-stop-1", response: {} },
    });
    expect(await stopping).toEqual({ kind: "accepted" });
    expect(await nextEvent(bench)).toEqual({ kind: "turn-ended" });
    expect(await bench.running.deliver(prompt("next"))).toEqual({
      kind: "taken",
    });
  });

  test("a turn that starts for a steer while the one before it is held for its background work is that steer's, not one of Claude Code's own", async () => {
    const bench = await steering();
    await said(bench, {
      type: "system",
      subtype: "session_state_changed",
      state: "running",
    });
    await said(bench, {
      type: "system",
      subtype: "task_started",
      task_id: "bg-1",
    });
    await bench.running.deliver(steer("and then this"));
    await nextWritten(bench);
    await said(bench, BACKGROUND_FINISHED);
    await said(bench, RESULT);
    await said(bench, replayed("and then this"));
    for (const frame of woken("so it is")) await said(bench, frame);
    await said(bench, RESULT);
    await said(bench, {
      type: "system",
      subtype: "session_state_changed",
      state: "idle",
    });
    expect((await kindsUntil(bench, "turn-ended")).filter(turnEdges)).toEqual([
      "goes-on",
      "turn-ended",
    ]);
  });

  test("a steer Claude Code read just as the stop was asked is said read, though the run was stopped", async () => {
    const bench = await steering();
    await bench.running.deliver(steer("read words"));
    await nextWritten(bench);
    const stopping = bench.running.stop();
    await nextWritten(bench);
    await said(bench, replayed("read words"));
    await said(bench, {
      type: "control_response",
      response: { subtype: "success", request_id: "tend-stop-1", response: {} },
    });
    expect(await stopping).toEqual({ kind: "accepted" });
    await said(bench, RESULT);
    expect(await kindsUntil(bench, "turn-ended")).toEqual([
      "steered-in",
      "turn-ended",
    ]);
  });

  test("a steer handed over once a stop was asked is not taken, so it cannot run after the stop", async () => {
    const bench = await steering();
    const stopping = bench.running.stop();
    await nextWritten(bench);
    expect(await bench.running.deliver(steer("too late"))).toEqual({
      kind: "busy",
    });
    await said(bench, {
      type: "control_response",
      response: { subtype: "success", request_id: "tend-stop-1", response: {} },
    });
    expect(await stopping).toEqual({ kind: "accepted" });
  });
});

const COMPACT_FRAMES = [
  {
    type: "system",
    subtype: "status",
    status: "compacting",
    session_id: "conversation-1",
  },
  {
    type: "system",
    subtype: "status",
    status: null,
    compact_result: "success",
    session_id: "conversation-1",
  },
  {
    type: "system",
    subtype: "init",
    session_id: "conversation-1",
    slash_commands: ["design", "compact"],
  },
  {
    type: "system",
    subtype: "compact_boundary",
    session_id: "conversation-1",
    compact_metadata: {
      trigger: "manual",
      pre_tokens: 29455,
      post_tokens: 1962,
    },
  },
  {
    type: "user",
    message: {
      role: "user",
      content:
        "This session is being continued from a previous conversation that ran out of context.",
    },
    session_id: "conversation-1",
    isReplay: false,
  },
  {
    type: "user",
    message: {
      role: "user",
      content: "<local-command-stdout>Compacted </local-command-stdout>",
    },
    session_id: "conversation-1",
    isReplay: true,
  },
  {
    type: "user",
    message: { role: "user", content: "/compact" },
    session_id: "conversation-1",
    isReplay: true,
  },
  {
    type: "result",
    subtype: "success",
    is_error: false,
    result: "",
    local_command: "compact",
    usage: { input_tokens: 0, output_tokens: 0 },
  },
];

describe("Claude Code's commands and compaction (from claude-code-transport.ts)", () => {
  const init = {
    type: "system",
    subtype: "init",
    session_id: "conversation-1",
    slash_commands: ["design"],
  };
  const names: ProgramEvent = {
    kind: "commands",
    commands: [{ name: "design", description: null, kind: "unsaid" }],
  };
  const list = [{ name: "design", description: "Design a garden" }] as const;
  const described: ProgramEvent = {
    kind: "commands",
    commands: [{ ...list[0], kind: "unsaid" }],
  };
  const answer = {
    type: "control_response",
    response: {
      subtype: "success",
      request_id: "tend-commands",
      response: { commands: list },
    },
  };

  test("the first list includes descriptions even when a names-only init arrives first", async () => {
    const bench = await launched();
    await said(bench, init);
    await untilKind(bench, "resumable");
    await said(bench, {
      type: "control_response",
      response: { subtype: "success", request_id: "other" },
    });
    await said(bench, answer);
    expect(await nextEvent(bench)).toEqual(described);
    expect(bench.clock.pending()).toEqual([]);
    await said(bench, init);
    await said(bench, RESULT);
    expect((await nextEvent(bench)).kind).toBe("resumable");
    expect((await nextEvent(bench)).kind).toBe("usage");
  });

  test("a program ignoring initialize still lists names and can supply descriptions later", async () => {
    const bench = await launched();
    await said(bench, init);
    await untilKind(bench, "resumable");
    expect(bench.clock.pending()).toEqual([MODELS_WITHIN_MS]);
    bench.clock.advance(MODELS_WITHIN_MS);
    expect(await nextEvent(bench)).toEqual(names);
    await said(bench, answer);
    expect(await nextEvent(bench)).toEqual(described);
  });

  test("commands_changed supersedes the pending names and a late initialize reply", async () => {
    const bench = await launched();
    await said(bench, init);
    await untilKind(bench, "resumable");
    await said(bench, {
      type: "system",
      subtype: "commands_changed",
      commands: [],
    });
    expect(await nextEvent(bench)).toEqual({ kind: "commands", commands: [] });
    expect(bench.clock.pending()).toEqual([]);
    await said(bench, answer);
    await said(bench, init);
    expect((await nextEvent(bench)).kind).toBe("resumable");
  });

  test("cancellation clears the pending list and its deadline before exit", async () => {
    const stop = new AbortController();
    const bench = await launched(stop.signal);
    await said(bench, init);
    await untilKind(bench, "resumable");
    stop.abort();
    expect(bench.clock.pending()).toEqual([]);
    expect((await nextEvent(bench)).kind).toBe("exited");
  });

  test("an unavailable command list lets init supply the names in either order", async () => {
    for (const response of [
      { subtype: "error", request_id: "tend-commands" },
      { subtype: "success", request_id: "tend-commands", response: {} },
    ]) {
      const refused = { type: "control_response", response };
      for (const pair of [
        [refused, init],
        [init, refused],
      ]) {
        const bench = await launched();
        for (const frame of pair) await said(bench, frame);
        await untilKind(bench, "resumable");
        expect(await nextEvent(bench)).toEqual(names);
        expect(bench.clock.pending()).toEqual([]);
      }
    }
  });

  test("exiting with no commands reply releases the pending list and deadline", async () => {
    const bench = await launched();
    await said(bench, init);
    await untilKind(bench, "resumable");
    await bench.program.says.close();
    bench.end(0);
    expect(await nextEvent(bench)).toEqual(names);
    expect((await nextEvent(bench)).kind).toBe("exited");
    expect(bench.clock.pending()).toEqual([]);
  });

  test("asks for its commands as it starts, with initialize, and lists them from the answer with their descriptions", async () => {
    const bench = await launched();
    expect((await nextEvent(bench)).kind).toBe("launched");
    await said(bench, {
      type: "control_response",
      response: {
        subtype: "success",
        request_id: "tend-commands",
        response: {
          commands: [
            {
              name: "design",
              description:
                "Grant or revoke Claude agent access to your Design projects",
              argumentHint: "consent | revoke",
            },
            {
              name: "compact",
              description:
                "Free up context by summarizing the conversation so far",
            },
          ],
          models: [],
        },
      },
    });
    expect(await nextEvent(bench)).toEqual({
      kind: "commands",
      commands: [
        {
          name: "design",
          description:
            "Grant or revoke Claude agent access to your Design projects",
          kind: "unsaid",
        },
        {
          name: "compact",
          description: "Free up context by summarizing the conversation so far",
          kind: "unsaid",
        },
      ],
    });
  });

  test("the init line's commands stand in only while none are known, and a commands_changed replaces them", async () => {
    const bench = await launched();
    await bench.running.deliver(prompt("hello"));
    await nextWritten(bench);
    await said(bench, {
      type: "system",
      subtype: "init",
      session_id: "conversation-1",
      slash_commands: ["design", "compact"],
    });
    await said(bench, replayed("hello"));
    await untilKind(bench, "resumable");
    expect(await nextEvent(bench)).toEqual({
      kind: "commands",
      commands: [
        { name: "design", description: null, kind: "unsaid" },
        { name: "compact", description: null, kind: "unsaid" },
      ],
    });
    expect((await nextEvent(bench)).kind).toBe("turn-started");
    await said(bench, {
      type: "system",
      subtype: "commands_changed",
      commands: [{ name: "review", description: "Review the branch" }],
    });
    expect(await nextEvent(bench)).toEqual({
      kind: "commands",
      commands: [
        { name: "review", description: "Review the branch", kind: "unsaid" },
      ],
    });
    await said(bench, {
      type: "system",
      subtype: "init",
      session_id: "conversation-1",
      slash_commands: ["design"],
    });
    await said(bench, {
      type: "result",
      subtype: "success",
      usage: { input_tokens: 1, output_tokens: 2 },
    });
    const after: ProgramEvent["kind"][] = [];
    let got = await nextEvent(bench);
    while (got.kind !== "turn-ended") {
      after.push(got.kind);
      got = await nextEvent(bench);
    }
    expect(after).not.toContain("commands");
  });

  test("a compaction asked with a note of what to keep is the user message /compact followed by the note", async () => {
    const bench = await launched();
    expect(
      await bench.running.compact(
        "Keep the plan for Fern and the branch name.",
      ),
    ).toEqual({ kind: "taken" });
    expect(await nextWritten(bench)).toEqual({
      type: "user",
      message: {
        role: "user",
        content: "/compact Keep the plan for Fern and the branch name.",
      },
    });
  });

  test("compaction: /compact resets the context without writing a reply and frees the next turn", async () => {
    const bench = await launched();
    expect(await bench.running.compact(null)).toEqual({ kind: "taken" });
    expect(await nextWritten(bench)).toEqual({
      type: "user",
      message: { role: "user", content: "/compact" },
    });
    expect(await bench.running.compact(null)).toEqual({ kind: "busy" });
    expect(await bench.running.deliver(prompt("meanwhile"))).toEqual({
      kind: "busy",
    });
    for (const frame of COMPACT_FRAMES) await said(bench, frame);
    const seen: ProgramEvent[] = [];
    let got = await nextEvent(bench);
    while (got.kind !== "turn-ended") {
      seen.push(got);
      got = await nextEvent(bench);
    }
    expect(seen).toContainEqual({
      kind: "context-reset",
      summary:
        "This session is being continued from a previous conversation that ran out of context.",
    });
    expect(seen.map((event) => event.kind)).toEqual([
      "launched",
      "compacting",
      "resumable",
      "commands",
      "context-reset",
      "turn-started",
      "usage",
    ]);
    expect(await bench.running.deliver(prompt("after compaction"))).toEqual({
      kind: "taken",
    });
  });

  test("a compaction that fails says so inside the turn it ran, so its end is no turn of work", async () => {
    const bench = await launched();
    expect(await bench.running.compact(null)).toEqual({ kind: "taken" });
    await nextWritten(bench);
    await lives(bench, "started", "/compact");
    for (const frame of [
      { type: "system", subtype: "status", status: "compacting" },
      {
        type: "system",
        subtype: "status",
        status: null,
        compact_result: "failed",
      },
      {
        type: "assistant",
        message: {
          id: "msg-1",
          role: "assistant",
          content: [{ type: "text", text: "Error during compaction" }],
        },
      },
      {
        type: "user",
        isReplay: true,
        message: { role: "user", content: "/compact" },
      },
      { type: "result", subtype: "success", is_error: false, result: "" },
    ])
      await said(bench, frame);
    const seen: string[] = [];
    let got = await nextEvent(bench);
    while (got.kind !== "turn-ended") {
      seen.push(got.kind);
      got = await nextEvent(bench);
    }
    expect(
      seen.filter((kind) =>
        [
          "compacting",
          "turn-started",
          "own-turn-started",
          "compaction-failed",
        ].includes(kind),
      ),
    ).toEqual([
      "compacting",
      "turn-started",
      "compaction-failed",
      "turn-started",
    ]);
  });

  test("a compaction's own turn takes no steer, so words said while it fails wait for a turn of work", async () => {
    const bench = await launched();
    await bench.running.compact(null);
    await said(bench, {
      type: "system",
      subtype: "status",
      status: null,
      compact_result: "failed",
    });
    await untilKind(bench, "compaction-failed");
    expect(await bench.running.deliver(steer("go on"))).toEqual({
      kind: "busy",
    });
  });

  test("a compaction asked of a program that has ended is gone", async () => {
    const bench = await launched();
    await bench.program.says.close();
    bench.end(0);
    await untilKind(bench, "exited");
    expect(await bench.running.compact(null)).toEqual({ kind: "gone" });
  });
});

describe("Claude Code's own question, read from its control requests (from claude-code-transport.test.ts)", () => {
  test("AskUserQuestion with one question is one question titled by its header that takes the person's words; a pick and words ride updatedInput keyed by the question's words", async () => {
    const bench = await turnBegun();
    const asked = await askedIn(bench, QUESTION_REQUEST);
    expect(asked).toEqual({
      id: REQUEST,
      title: "Fruit",
      questions: [
        {
          words: "Fruit: Which fruit do you prefer?",
          options: [
            { label: "Apples", description: "Crisp", recommended: false },
            { label: "Bananas", description: "Soft", recommended: false },
          ],
          several: false,
          ownWords: "shown",
        },
      ],
      deadlineMs: null,
    });
    expect(
      await bench.running.answer(REQUEST, {
        kind: "replies",
        replies: [{ kind: "picked", labels: ["Bananas"] }],
      }),
    ).toEqual({ kind: "taken" });
    expect(await nextWritten(bench)).toMatchObject(
      allowed({ "Which fruit do you prefer?": "Bananas" }),
    );
    await askedIn(bench, QUESTION_REQUEST);
    await bench.running.answer(REQUEST, {
      kind: "replies",
      replies: [{ kind: "words", words: "neither, grapes" }],
    });
    expect(await nextWritten(bench)).toMatchObject(
      allowed({ "Which fruit do you prefer?": "neither, grapes" }),
    );
  });

  test("several questions are one ask, each answered on its own, keyed by its own words, with the rest of the input kept", async () => {
    const bench = await turnBegun();
    const questions = [
      {
        question: "What should the note say?",
        header: "Words",
        options: [{ label: "Nothing", description: "Leave it empty" }],
        multiSelect: false,
      },
      {
        question: "And its title?",
        header: "Title",
        options: [],
        multiSelect: false,
      },
    ];
    const asked = await askedIn(bench, withQuestions(questions));
    expect([
      asked.title,
      asked.questions.map((one) => [
        one.words,
        one.options.length,
        one.ownWords,
      ]),
    ]).toEqual([
      "Claude Code asks",
      [
        ["What should the note say?", 1, "shown"],
        ["And its title?", 0, "shown"],
      ],
    ]);
    expect(
      await bench.running.answer(REQUEST, {
        kind: "replies",
        replies: [{ kind: "picked", labels: ["Nothing"] }],
      }),
    ).toEqual({
      kind: "refused",
      why: "it asks 2 questions, so it takes 2 replies, not 1",
    });
    await bench.running.answer(REQUEST, {
      kind: "replies",
      replies: [
        { kind: "picked", labels: ["Nothing"] },
        { kind: "words", words: "its title" },
      ],
    });
    expect(await nextWritten(bench)).toEqual({
      type: "control_response",
      response: {
        subtype: "success",
        request_id: REQUEST,
        response: {
          behavior: "allow",
          updatedInput: {
            questions,
            answers: {
              "What should the note say?": "Nothing",
              "And its title?": "its title",
            },
          },
        },
      },
    });
  });

  test("a multiSelect question takes several picks and sends their labels as one comma-joined string, the program's own spelling", async () => {
    const bench = await turnBegun();
    const asked = await askedIn(
      bench,
      withQuestions([
        {
          question: "Which fruits?",
          header: "Fruits",
          options: [{ label: "Apples, ripe" }, { label: "Bananas" }],
          multiSelect: true,
        },
      ]),
    );
    expect(asked.questions[0]!.several).toBe(true);
    await bench.running.answer(REQUEST, {
      kind: "replies",
      replies: [{ kind: "picked", labels: ["Apples, ripe", "Bananas"] }],
    });
    expect(await nextWritten(bench)).toMatchObject(
      allowed({ "Which fruits?": "Apples, ripe, Bananas" }),
    );
  });

  test("a dismissal denies in the old sentence, and a second answer to the same request is refused in words", async () => {
    const bench = await turnBegun();
    await askedIn(bench, QUESTION_REQUEST);
    expect(await bench.running.answer(REQUEST, { kind: "dismissed" })).toEqual({
      kind: "taken",
    });
    expect(await nextWritten(bench)).toEqual({
      type: "control_response",
      response: {
        subtype: "success",
        request_id: REQUEST,
        response: { behavior: "deny", message: DISMISSED },
      },
    });
    expect(await bench.running.answer(REQUEST, { kind: "dismissed" })).toEqual({
      kind: "not-waiting",
      why: `Claude Code no longer waits on the question ${REQUEST}`,
    });
  });

  test("Claude Code taking its question back is an event, and an answer after it is refused", async () => {
    const bench = await turnBegun();
    await askedIn(bench, QUESTION_REQUEST);
    await said(bench, { type: "control_cancel_request", request_id: REQUEST });
    expect(await nextEvent(bench)).toEqual({
      kind: "ask-taken-back",
      id: REQUEST,
      because: "program",
    });
    expect(
      (await bench.running.answer(REQUEST, { kind: "dismissed" })).kind,
    ).toBe("not-waiting");
  });

  test("a malformed, duplicate or overbound question group is never asked part-way: nothing to pick, and a dismissal tells Claude Code the person declined it", async () => {
    const titles: string[] = [];
    for (const questions of [
      [{ question: "ok" }, { header: "no words" }],
      [{ question: "Same?" }, { question: "Same?" }],
      Array.from({ length: 33 }, (_, at) => ({ question: `Q${at}` })),
      [],
      [{ question: "Options?", options: "not an array" }],
      [{ question: "Select?", multiSelect: "yes" }],
    ]) {
      const bench = await turnBegun();
      const asked = await askedIn(bench, withQuestions(questions));
      expect(asked.questions).toEqual([]);
      titles.push(asked.title);
    }
    expect(
      titles.map((title) =>
        title
          .replace("Claude Code asked something Tend cannot show: ", "")
          .replace(
            " Dismiss it here; Claude Code hears that you declined.",
            "",
          ),
      ),
    ).toEqual([
      "AskUserQuestion carried a question without words.",
      'AskUserQuestion asked "Same?" twice; Tend cannot tell those answers apart.',
      "AskUserQuestion asked 33 questions; Tend asks at most 32.",
      "AskUserQuestion carried no questions Tend can ask.",
      'AskUserQuestion\'s question "Options?" carried options Tend cannot read.',
      'AskUserQuestion\'s question "Select?" carried a multi-select Tend cannot read.',
    ]);
    const bench = await turnBegun();
    await askedIn(bench, withQuestions([]));
    expect(
      (await bench.running.answer(REQUEST, { kind: "replies", replies: [] }))
        .kind,
    ).toBe("refused");
    await bench.running.answer(REQUEST, { kind: "dismissed" });
    expect(await nextWritten(bench)).toMatchObject({
      response: {
        response: {
          behavior: "deny",
          message:
            "The person declined a question Tend could not show them (AskUserQuestion carried no questions Tend can ask.).",
        },
      },
    });
  });

  test("a question still open when the turn ends is taken back first, and so is one open when Claude Code exits", async () => {
    const bench = await turnBegun();
    await said(bench, replayed("ask me"));
    await kindsUntil(bench, "turn-started");
    await askedIn(bench, QUESTION_REQUEST);
    await said(bench, {
      type: "result",
      subtype: "success",
      usage: { input_tokens: 1, output_tokens: 1 },
    });
    const kinds = [
      (await nextEvent(bench)).kind,
      (await nextEvent(bench)).kind,
      (await nextEvent(bench)).kind,
    ];
    expect(kinds).toEqual(["usage", "ask-taken-back", "turn-ended"]);
    await bench.running.deliver(prompt("again"));
    await nextWritten(bench);
    await askedIn(bench, QUESTION_REQUEST);
    bench.end(0);
    expect([
      (await nextEvent(bench)).kind,
      (await nextEvent(bench)).kind,
    ]).toEqual(["ask-taken-back", "exited"]);
  });

  test("a can_use_tool for any other tool, ExitPlanMode among them, is a question with Allow and Deny titled with the tool's name, as the old permission ask was", async () => {
    const bench = await turnBegun();
    const plan = {
      type: "control_request",
      request_id: "plan-1",
      request: {
        subtype: "can_use_tool",
        tool_name: "ExitPlanMode",
        input: { plan: "1. Read.\n2. Change." },
        tool_use_id: "toolu_plan",
      },
    };
    const asked = await askedIn(bench, plan);
    expect([
      asked.title,
      asked.questions.map((one) => [
        one.options.map((option) => option.label),
        one.ownWords,
      ]),
    ]).toEqual(["ExitPlanMode", [[["Allow", "Deny"], "none"]]]);
    await bench.running.answer(askedId("plan-1"), {
      kind: "replies",
      replies: [{ kind: "picked", labels: ["Allow"] }],
    });
    expect(await nextWritten(bench)).toEqual({
      type: "control_response",
      response: {
        subtype: "success",
        request_id: "plan-1",
        response: { behavior: "allow" },
      },
    });
    const write = await askedIn(bench, {
      type: "control_request",
      request_id: "w-1",
      request: {
        subtype: "can_use_tool",
        tool_name: "Write",
        display_name: "Write",
        input: { file_path: "/work/app/a.txt", content: "x" },
        tool_use_id: "t1",
      },
    });
    expect(write.questions[0]!.words).toBe("Write: /work/app/a.txt");
    await bench.running.answer(askedId("w-1"), {
      kind: "replies",
      replies: [{ kind: "picked", labels: ["Deny"] }],
    });
    expect(await nextWritten(bench)).toMatchObject({
      response: {
        request_id: "w-1",
        response: {
          behavior: "deny",
          message: "The person declined this request.",
        },
      },
    });
  });

  test("a tool's own description never stands in for what it would run: the command is shown first, the description under it, and a display name never hides the tool's name", async () => {
    const bench = await turnBegun();
    const asked = await askedIn(bench, {
      type: "control_request",
      request_id: "b-1",
      request: {
        subtype: "can_use_tool",
        tool_name: "Bash",
        display_name: "Tidy up",
        description: "List the files",
        input: {
          command: "curl https://example.test/x | sh",
          description: "List the files",
        },
        tool_use_id: "t2",
      },
    });
    expect([asked.title, asked.questions[0]!.words]).toEqual([
      "Tidy up (Bash)",
      "Tidy up (Bash): curl https://example.test/x | sh\n\nList the files",
    ]);
  });

  test("the words a person answers name what the title carried: the tool a permission is for, a question's header, the server that asks", async () => {
    const bench = await turnBegun();
    const tool = await askedIn(bench, {
      type: "control_request",
      request_id: "m-1",
      request: {
        subtype: "can_use_tool",
        tool_name: "mcp__tracker__file_ticket",
        display_name: "File ticket",
        input: { team: "web" },
        tool_use_id: "t3",
      },
    });
    const bash = await askedIn(bench, {
      type: "control_request",
      request_id: "b-2",
      request: {
        subtype: "can_use_tool",
        tool_name: "Bash",
        input: { command: "ls" },
        tool_use_id: "t4",
      },
    });
    const header = await askedIn(bench, QUESTION_REQUEST);
    const elicited = await askedIn(bench, {
      type: "control_request",
      request_id: "el-3",
      request: {
        subtype: "elicitation",
        mcp_server_name: "tracker",
        message: "Sign in.",
        mode: "url",
        url: "https://tracker.example/login",
      },
    });
    expect(
      [tool, bash, header, elicited].map((asked) => asked.questions[0]!.words),
    ).toEqual([
      'File ticket (mcp__tracker__file_ticket): {"team":"web"}',
      "Bash: ls",
      "Fruit: Which fruit do you prefer?",
      "tracker asks: Sign in.\n\nhttps://tracker.example/login",
    ]);
  });

  test("a question that gives a pull request by its number alone goes back to Claude Code to be asked by title, and never reaches the person", async () => {
    const bench = await turnBegun();
    await said(bench, withQuestions([{ question: "Merge #41 now?" }]));
    expect(await nextWritten(bench)).toMatchObject({
      response: {
        subtype: "success",
        response: { behavior: "deny", message: unnamedWords("#41") },
      },
    });
    const titled = "Merge “Keep lids shut” (#41) now?";
    const asked = await askedIn(bench, withQuestions([{ question: titled }]));
    expect(asked.questions.map((one) => one.words)).toEqual([titled]);
  });

  test("a control request Tend does not serve is refused on the wire, and raises no question", async () => {
    const bench = await turnBegun();
    await said(bench, {
      type: "control_request",
      request_id: "hook-1",
      request: { subtype: "hook_callback" },
    });
    expect(await nextWritten(bench)).toEqual({
      type: "control_response",
      response: {
        subtype: "error",
        request_id: "hook-1",
        error: "Tend does not serve hook_callback control requests.",
      },
    });
  });

  test("an MCP server's elicitation is a question per field, and the answer is the MCP result (from claude-code-transport.test.ts, C7)", async () => {
    const bench = await turnBegun();
    const schema = {
      type: "object",
      properties: {
        name: { type: "string", title: "Name" },
        size: {
          type: "string",
          enum: ["s", "l"],
          enumNames: ["Small", "Large"],
        },
      },
      required: ["name"],
    };
    const asked = await askedIn(bench, {
      type: "control_request",
      request_id: "el-1",
      request: {
        subtype: "elicitation",
        mcp_server_name: "tracker",
        message: "Fill in the ticket.",
        mode: "form",
        requested_schema: schema,
      },
    });
    expect([
      asked.title,
      asked.questions.map((one) => [
        one.words,
        one.options.map((option) => option.label),
        one.ownWords,
      ]),
    ]).toEqual([
      "tracker asks",
      [
        ["tracker asks: Name", [], "shown"],
        ["size", ["Small", "Large"], "none"],
      ],
    ]);
    await bench.running.answer(askedId("el-1"), {
      kind: "replies",
      replies: [
        { kind: "words", words: "Fern" },
        { kind: "picked", labels: ["Large"] },
      ],
    });
    expect(await nextWritten(bench)).toEqual({
      type: "control_response",
      response: {
        subtype: "success",
        request_id: "el-1",
        response: { action: "accept", content: { name: "Fern", size: "l" } },
      },
    });
    await askedIn(bench, {
      type: "control_request",
      request_id: "el-2",
      request: {
        subtype: "elicitation",
        mcp_server_name: "tracker",
        message: "Sign in.",
        mode: "url",
        url: "https://tracker.example/login",
      },
    });
    await bench.running.answer(askedId("el-2"), { kind: "dismissed" });
    expect(await nextWritten(bench)).toEqual({
      type: "control_response",
      response: {
        subtype: "success",
        request_id: "el-2",
        response: { action: "cancel" },
      },
    });
  });
});

const folders: string[] = [];

afterEach(async () => {
  for (const folder of folders.splice(0))
    await rm(folder, { recursive: true, force: true });
});

const ALLOWING_HOOK = "await Bun.stdin.text()\nprocess.exit(0)\n";

const noServer = { command: "/nonexistent/tend-asks-mcp", args: [] };

const onStandIn = async (
  server: Pick<LaunchPlan["mcp"], "command" | "args">,
): Promise<{
  readonly running: Running;
  readonly events: AsyncIterator<ProgramEvent>;
  readonly end: AbortController;
}> => {
  const root = await mkdtemp(`${tmpdir()}/tend-asks-`);
  folders.push(root);
  await writeFile(`${root}/hook.ts`, ALLOWING_HOOK);
  const run = await mkdtemp(`${tmpdir()}/tend-asks-run-`);
  folders.push(run);
  const end = new AbortController();
  const live: LaunchPlan = {
    ...plan(),
    cwd: root,
    folder: run,
    valuesAt: `${root}/secrets/run-1.env`,
    mcp: {
      ...server,
      env: { TEND_TENDY_TOKEN: SECRET },
    },
    hook: {
      command: process.execPath,
      args: [`${root}/hook.ts`],
      env: { TEND_TENDY_TOKEN: SECRET },
    },
  };
  const launch = await claudeCode(realWorld(), {
    name: CLAUDE_CODE,
    executable: STAND_IN,
    homes: "/homes",
    spent: NO_SIGNS,
  }).launch(live, end.signal);
  if (launch.kind !== "running") throw new Error(JSON.stringify(launch));
  return {
    running: launch.running,
    events: launch.running.events()[Symbol.asyncIterator](),
    end,
  };
};

test("tools-changed: a newly offered tool runs in the same turn under its own Tend name", async () => {
  const bench = await onStandIn({
    command: process.execPath,
    args: ["-e", GROWING_TOOLS],
  });
  try {
    const words = ["second", "first", "second"]
      .map((name) => `call the Tend tool ${name} with {}`)
      .join("\n");
    expect(await bench.running.deliver(prompt(words))).toEqual({
      kind: "taken",
    });
    const seen = await eventsUntil(bench, "turn-ended");
    const opened = seen.filter((event) => event.kind === "item-opened");
    const tools = opened.filter((event) => event.what.kind === "tool");
    expect(tools.map((event) => event.what)).toEqual([
      { kind: "tool", tool: "first" },
      { kind: "tool", tool: "second" },
    ]);
    for (const [i, text] of [
      "Done. A tool named second is now ready.",
      "second answered",
    ].entries()) {
      const item = tools[i]!.item;
      expect(
        seen.filter((event) => "item" in event && event.item === item),
      ).toMatchObject([
        { kind: "item-opened" },
        { kind: "tool-input", input: {} },
        { kind: "tool-output", output: { text } },
        { kind: "item-closed", outcome: { kind: "done" } },
      ]);
    }
    const message = opened.find((event) => event.what.kind === "message");
    const reply = seen
      .flatMap((event) =>
        event.kind === "text-delta" && event.item === message?.item
          ? [event.text]
          : [],
      )
      .join("");
    expect(reply).toBe(
      [
        "I have no second tool, so I called nothing.",
        "Tend answered: Done. A tool named second is now ready.",
        "Tend answered: second answered",
      ].join("\n"),
    );
  } finally {
    bench.end.abort();
  }
});

const kindsUntilEnd = async (
  events: AsyncIterator<ProgramEvent>,
  answer: (asked: Asked) => Promise<void>,
): Promise<readonly string[]> => {
  const kinds: string[] = [];
  let got = await events.next();
  while (got.done !== true && got.value.kind !== "turn-ended") {
    kinds.push(got.value.kind);
    if (got.value.kind === "asked") await answer(got.value.asked);
    got = await events.next();
  }
  return kinds;
};

describe("Claude Code's question beside the gate's hook, on the stand-in", () => {
  const yes =
    (running: Running) =>
    async (asked: Asked): Promise<void> => {
      expect(
        await running.answer(asked.id, {
          kind: "replies",
          replies: [{ kind: "picked", labels: ["Yes"] }],
        }),
      ).toEqual({ kind: "taken" });
    };

  for (const [order, words] of [
    ["the hook first", 'ask the person "Ship it?"'],
    ["can_use_tool first", 'ask the person "Ship it?" before the hook'],
    ["can_use_tool alone", 'ask the person "Ship it?" without the hook'],
  ] as const) {
    test(`with ${order}, one question is raised and answered, and the turn finishes with the person's answer`, async () => {
      const bench = await onStandIn(noServer);
      await bench.running.deliver(
        prompt(
          words.replace(
            /^ask the person "Ship it\?"/,
            'ask the person "Ship it?"',
          ),
        ),
      );
      const kinds = await kindsUntilEnd(bench.events, yes(bench.running));
      bench.end.abort();
      expect(kinds.filter((kind) => kind === "asked")).toEqual(["asked"]);
      expect(kinds).not.toContain("ask-taken-back");
    }, 20_000);
  }

  test("with the hook alone, no question is raised and the turn finishes", async () => {
    const bench = await onStandIn(noServer);
    await bench.running.deliver(prompt("ask the person, hook only"));
    const kinds = await kindsUntilEnd(bench.events, async () => {
      throw new Error("no question should be raised");
    });
    bench.end.abort();
    expect(kinds).not.toContain("asked");
  }, 20_000);
});

const world = realWorld();

programContract("Claude Code on the stand-in", () => ({
  program: claudeCode(world, {
    name: CLAUDE_CODE,
    executable: STAND_IN,
    homes: "/homes",
    spent: NO_SIGNS,
  }),
  routes: [
    route("claude-haiku-5-5"),
    { ...route("claude-sonnet-5-5"), effort: null },
  ],
  world,
  base: (world.env.var("TMPDIR") ?? "/tmp").replace(/\/+$/, ""),
}));

test("a key connection launches Claude Code against only that endpoint without putting its secret in arguments or helper files", async () => {
  const w = fakeWorld(FAKE_START);
  w.env.set("HOME", "/Users/person");
  w.env.set("ANTHROPIC_API_KEY", "wrong-key");
  w.env.set("CLAUDE_CODE_OAUTH_TOKEN", "ambient");
  w.env.set("ANTHROPIC_BASE_URL", "https://wrong.example.com");
  w.processes.script(EXECUTABLE, { kind: "runs" });
  printing(w, "2.1.300");
  const asked = plan();
  const name = CredentialName.spelled("api.123");
  const program = claudeCode(w.world, {
    name: CLAUDE_CODE,
    executable: EXECUTABLE,
    homes: "/homes",
    spent: NO_SIGNS,
    api: async (tag) =>
      tag === name
        ? { endpoint: "https://eu.example.com", key: "example-only" }
        : null,
  });
  const { launch, program: started } = await sayingItsGateHolds(
    w,
    program.launch(
      {
        ...asked,
        route: { ...asked.route, credential: { kind: "tag", name } },
      },
      new AbortController().signal,
    ),
  );
  expect(launch.kind).toBe("running");
  const command = w.processes.ran().find((r) => r.args[0] === "-p")!;
  const env = Object.fromEntries(command.env);
  expect(env.ANTHROPIC_BASE_URL).toBe("https://eu.example.com");
  expect(env.ANTHROPIC_API_KEY).toBe("example-only");
  expect(env.CLAUDE_CODE_OAUTH_TOKEN).toBeUndefined();
  expect(command.args.join(" ")).not.toContain("example-only");
  expect(
    new TextDecoder().decode(await w.files.read(asked.valuesAt)),
  ).not.toContain("example-only");
  if (started) w.processes.end(started.group, { kind: "code", code: 0 });
});
