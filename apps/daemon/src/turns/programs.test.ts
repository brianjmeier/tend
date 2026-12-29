import { afterEach, describe, expect, test } from "bun:test";
import { resolve } from "node:path";

import { ADAPTERS } from "../../../../packages/programs/src/adapters";
import { noJudge } from "../../../../packages/programs/src/fake";
import {
  type LaunchPlan,
  type Launch,
} from "../../../../packages/programs/src/index";
import { lineBytes, lines } from "../../../../packages/programs/src/lines";
import { readRecording } from "../../../../packages/programs/src/record";
import { NO_SIGNS } from "../../../../packages/programs/src/spent";
import { sayingItsGateHolds } from "../../../../packages/programs/test-support/gate-word";
import {
  isRecord,
  ProgramName,
  TendyId,
} from "../../../../packages/protocol/src/index";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
  type PipedProgram,
} from "../../../../packages/world/src/fake";
import { realWorld } from "../../../../packages/world/src/real";
import { localMachine } from "../../../../packages/world/src/index";
import { attached } from "../attached/index";
import { ofItselfCutOff } from "./hand-off";
import { conversations, routeNamesOf, type Delivery } from "./index";

const TENDY = TendyId.spelled("t-shop");
const EXECUTABLE = "/bin/agent";
const RECORDED = resolve(
  import.meta.dir,
  "../../../../packages/programs/fixtures/claude-code",
);
const HELPER = { command: "/tend/helper", env: {} };

const lives: AbortController[] = [];

afterEach(() => lives.splice(0).forEach((life) => life.abort()));

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 40; turn += 1)
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
};

const planOn = (program: ProgramName): LaunchPlan => ({
  cwd: "/work/shop",
  folder: "/tend/runs/1",
  guidance: { items: [] },
  skills: [],
  route: { program, credential: { kind: "own" }, model: null, effort: null },
  mcp: { ...HELPER, args: ["mcp"] },
  hook: { ...HELPER, args: ["hook"] },
  resume: null,
  server: "tend_0123456789abcdef",
  withoutMcp: [],
  valuesAt: "/secrets/run-1.env",
  programTools: "all",
  project: null,
});

type Starting = (
  w: FakeWorld,
  launch: Promise<Launch>,
) => Promise<{
  readonly launch: Launch;
  readonly program: PipedProgram | null;
}>;

const onProgram = async (kind: "claude-code" | "pi", starting: Starting) => {
  const w = fakeWorld(FAKE_START);
  const life = new AbortController();
  lives.push(life);
  const name = ProgramName.spelled(kind);
  w.processes.script(EXECUTABLE, { kind: "runs" });
  w.processes.scriptArgs(EXECUTABLE, ["--version"], {
    kind: "ends",
    output: {
      exit: { kind: "code", code: 0 },
      stdout: new TextEncoder().encode("2.1.358 (Claude Code)\n"),
      stderr: new Uint8Array(),
    },
  });
  let minted = 0;
  const adapter = ADAPTERS[kind].make(
    {
      world: { ...w.world, ids: { mint: () => sentAs((minted += 1)) } },
      homes: "/homes",
      spent: NO_SIGNS,
      judge: noJudge,
    },
    {
      kind,
      name,
      machine: localMachine(),
      executable: EXECUTABLE,
      on: true,
    },
  );
  const { launch, program } = await starting(
    w,
    adapter.launch(planOn(name), life.signal),
  );
  if (launch.kind !== "running" || program === null)
    throw new Error(JSON.stringify(launch));
  const written: Record<string, unknown>[] = [];
  void (async () => {
    for await (const line of lines(program.sent)) {
      const frame: unknown = JSON.parse(line);
      if (isRecord(frame)) written.push(frame);
    }
  })();
  const talks = conversations(
    w.world,
    "/under",
    attached(w.world, "/under"),
    async () => null,
    {
      reminded: () => false,
      forking: () => false,
      signedOut: () => false,
      paced: () => false,
      waitsFor: (tendy, why) => `${tendy} ${why}`,
    },
    (tool) => tool,
    life.signal,
    () => {},
    async () => "no move in this test",
    () => {},
    () => {},
    () =>
      routeNamesOf(
        (program) => program,
        () => null,
      ),
    (_name, work) => work(),
  );
  const talk = talks.open(
    TENDY,
    launch.running,
    adapter.can(),
    adapter.limits(),
    planOn(name).route,
  );
  await settle();
  minted = 0;
  return {
    talk,
    written,
    rows: async () =>
      (await talks.pages(TENDY).page(null)).rows.map(({ row }) => row),
    says: async (...frames: readonly object[]): Promise<void> => {
      for (const frame of frames)
        await program.says.write(lineBytes(JSON.stringify(frame)));
      await settle();
    },
  };
};

type Bench = Awaited<ReturnType<typeof onProgram>>;

const sentAs = (nth: number): string =>
  `00000000-0000-4000-8000-${String(nth).padStart(12, "0")}`;

const prompts = (b: Bench): readonly string[] =>
  b.written.flatMap((frame) => {
    if (frame.type !== "user") return [];
    const { content } = frame.message as {
      readonly content: string | readonly { readonly text: string }[];
    };
    return [typeof content === "string" ? content : content[0]!.text];
  });

const mail = (words: string): Delivery => ({
  by: { kind: "tendy", tendy: TendyId.spelled("t-lead") },
  words,
  kind: "mail",
  id: null,
  goes: "now",
  files: [],
  pointed: [],
  letter: { words, about: { kind: "nothing" } },
  pressed: null,
  from: "here",
  seen: null,
});

describe("what Claude Code was handed is asked again once where its own result is a refusal, and never where it was answered", () => {
  const system = (subtype: string, fields: object): object => ({
    type: "system",
    subtype,
    session_id: "conversation-1",
    ...fields,
  });
  const INIT = system("init", {});
  const usage = { input_tokens: 1, output_tokens: 1 };
  const saying = (text: string, error?: string): object => ({
    type: "assistant",
    message: {
      id: `message ${text}`,
      role: "assistant",
      content: [{ type: "text", text }],
    },
    ...(error === undefined ? {} : { error, is_api_error_message: true }),
  });
  const ANSWERED = [
    saying("answered"),
    { type: "result", subtype: "success", usage },
  ];
  const REFUSED = [
    saying("API Error: Request rejected (429)", "rate_limit"),
    { type: "result", subtype: "success", is_error: true, usage },
  ];
  const SILENTLY_REFUSED = [
    {
      type: "rate_limit_event",
      rate_limit_info: { status: "rejected", rateLimitType: "five_hour" },
    },
    { type: "result", subtype: "success", is_error: true, usage },
  ];
  const readLate = (
    nth: number,
    [answer, result]: readonly object[],
  ): readonly object[] => {
    const [started, replay] = reads(nth);
    return [started!, answer!, replay!, result!, lives(nth, "completed")];
  };
  const reads = (...nths: readonly number[]): readonly object[] => [
    ...nths.map((nth) => lives(nth, "started")),
    ...nths.map((nth) => ({
      type: "user",
      isReplay: true,
      uuid: sentAs(nth),
      message: { role: "user", content: [] },
    })),
  ];
  const lives = (nth: number, state: string): object => ({
    type: "command_lifecycle",
    state,
    command_uuid: sentAs(nth),
  });

  const SCHEDULED = {
    type: "command_lifecycle",
    state: "started",
    command_uuid: "a turn it scheduled",
  };
  const SPEND_LIMIT =
    "You've hit your individual spend limit · run /usage-credits to ask your admin for a higher limit · your 5-hour limit resets 9pm";
  const COMPACTION_FAILS = [
    system("status", { status: "compacting" }),
    {
      type: "rate_limit_event",
      rate_limit_info: { status: "rejected", rateLimitType: "five_hour" },
    },
    system("status", {
      status: null,
      compact_result: "failed",
      compact_error: SPEND_LIMIT,
    }),
  ];
  const BEGINS = {
    type: "stream_event",
    event: {
      type: "message_start",
      message: { id: "message answered", usage },
    },
  };
  const UNCOMPACTED = [
    saying(
      `Prompt is too long · automatic compaction failed: ${SPEND_LIMIT}`,
      "invalid_request",
    ),
    { type: "result", subtype: "success", is_error: true, usage },
  ];
  const compactionRefused = (
    nth: number,
    error: string | undefined,
  ): readonly object[] => {
    const [started, replay] = reads(nth);
    return [
      started!,
      ...COMPACTION_FAILS,
      saying(`Error during compaction: ${SPEND_LIMIT}`, error),
      replay!,
      { type: "result", subtype: "success", is_error: false, usage },
      lives(nth, "completed"),
    ];
  };
  const COMPACT = Symbol("compact");

  type Step = string | typeof COMPACT | object | readonly object[];
  const rows: readonly (readonly [
    name: string,
    steps: readonly Step[],
    askedAgain: readonly string[],
    cutOff: number,
  ])[] = [
    ["one message, answered", ["A", reads(1), INIT, ANSWERED], [], 0],
    [
      "a successful end-turn result after a rejected weekly reading does not repeat the message",
      [
        "A",
        reads(1),
        INIT,
        {
          type: "rate_limit_event",
          rate_limit_info: { status: "rejected", rateLimitType: "seven_day" },
        },
        {
          type: "result",
          subtype: "success",
          stop_reason: "end_turn",
          is_error: false,
          result: "answered",
          usage,
        },
      ],
      [],
      0,
    ],
    ["one message, refused", ["A", reads(1), INIT, REFUSED], ["A"], 0],
    [
      "/context, answered before it is said read, and a message after it answered",
      ["/context", ...readLate(1, ANSWERED), "A", reads(2), ANSWERED],
      [],
      0,
    ],
    [
      "/context, answered before it is said read, and a message after it refused",
      ["/context", ...readLate(1, ANSWERED), "A", reads(2), REFUSED],
      ["A"],
      0,
    ],
    [
      "a message answered, and one steered into it refused",
      ["A", reads(1), "B", ANSWERED, reads(2), INIT, REFUSED],
      ["B"],
      0,
    ],
    [
      "a message refused, and one steered into it answered",
      ["A", reads(1), "B", REFUSED, reads(2), INIT, ANSWERED],
      ["A"],
      0,
    ],
    [
      "a message refused, and one steered into it refused too",
      ["A", reads(1), "B", REFUSED, reads(2), INIT, REFUSED],
      ["A", "B"],
      0,
    ],
    [
      "a message and one steered into it, read before the one refusal",
      ["A", reads(1), "B", reads(2), REFUSED],
      ["A", "B"],
      0,
    ],
    [
      "a message refused, and /cost steered into it",
      ["A", reads(1), "/cost", REFUSED, ...readLate(2, ANSWERED)],
      ["A"],
      0,
    ],
    [
      "a message answered, then a turn of its own refused",
      ["A", reads(1), ANSWERED, INIT, REFUSED],
      [],
      1,
    ],
    [
      "a message overtaken by a turn of its own, both answered",
      ["A", INIT, ANSWERED, reads(1), ANSWERED],
      [],
      0,
    ],
    [
      "a message overtaken by a turn of its own, and refused",
      ["A", INIT, ANSWERED, reads(1), REFUSED],
      ["A"],
      0,
    ],
    [
      "a message overtaken by a refused turn of its own, and answered",
      ["A", INIT, REFUSED, reads(1), ANSWERED],
      [],
      1,
    ],
    [
      "a message overtaken by two turns of its own, the second refused with no word but its result, and answered",
      ["A", INIT, ANSWERED, INIT, SILENTLY_REFUSED, reads(1), ANSWERED],
      [],
      1,
    ],
    [
      "a message overtaken by a refused turn of its own, and refused too",
      ["A", INIT, REFUSED, reads(1), REFUSED],
      ["A"],
      1,
    ],
    [
      "a message answered, a turn of its own refused, and a message steered in before both answered",
      ["A", reads(1), "B", ANSWERED, INIT, REFUSED, reads(2), ANSWERED],
      [],
      1,
    ],
    ...(
      [
        ["both answered", ANSWERED, ANSWERED, [], 0],
        ["and refused", ANSWERED, REFUSED, ["A"], 0],
        ["that is refused, and answered", REFUSED, ANSWERED, [], 1],
      ] as const
    ).map(
      ([what, own, its, again, cut]) =>
        [
          `a message that arrives during a turn it had scheduled, ${what}`,
          [SCHEDULED, INIT, "A", own, reads(1), its],
          again,
          cut,
        ] as const,
    ),
    [
      "a refused turn for a message Tend did not send",
      [
        { type: "user", isReplay: true, uuid: "not Tend's", message: {} },
        REFUSED,
      ],
      [],
      1,
    ],
    [
      "a refused turn it had scheduled, with nothing waiting",
      [SCHEDULED, INIT, REFUSED],
      [],
      1,
    ],
    ...(
      [
        ["by the event alone", undefined],
        ["by the event and by its error", "rate_limit"],
      ] as const
    ).flatMap(([told, error]) => [
      [
        `a message answered, then /compact refused by a spend limit, told ${told}`,
        ["A", reads(1), ANSWERED, COMPACT, ...compactionRefused(2, error)],
        [],
        0,
      ] as const,
    ]),
    [
      "a message whose turn compacts by itself, where a limit refuses the compaction and the message is answered all the same",
      ["A", reads(1), ...COMPACTION_FAILS, BEGINS, ANSWERED],
      [],
      0,
    ],
    [
      "a message whose turn compacts by itself, where a limit refuses the compaction and with it the message",
      ["A", reads(1), ...COMPACTION_FAILS, UNCOMPACTED],
      ["A"],
      0,
    ],
    [
      "a message steered into a turn of its own that was answered, and refused",
      [INIT, saying("own"), "B", ANSWERED, reads(1), REFUSED],
      ["B"],
      0,
    ],
    [
      "/cost overtaken by a refused turn of its own",
      ["/cost", INIT, REFUSED, ...readLate(1, ANSWERED)],
      [],
      1,
    ],
    [
      "two messages overtaken by a turn of its own, read as one and refused",
      ["A", INIT, saying("own"), "B", ANSWERED, reads(1, 2), REFUSED],
      ["A", "B"],
      0,
    ],
  ];

  const cutOffs = async (b: Bench): Promise<number> =>
    (await b.rows()).filter(
      (row) =>
        row.kind === "note" && row.words === ofItselfCutOff("claude-code"),
    ).length;

  const isLifecycle = (frame: object): boolean =>
    (frame as { readonly type?: unknown }).type === "command_lifecycle";

  const holds = async (
    steps: readonly Step[],
    askedAgain: readonly string[],
    cutOff: number,
    hears: (frame: object) => boolean,
  ): Promise<void> => {
    const b = await onProgram("claude-code", sayingItsGateHolds);
    for (const step of steps)
      if (typeof step === "string") await b.talk.deliver(mail(step));
      else if (step === COMPACT) expect(await b.talk.compact()).toBeNull();
      else await b.says(...[step].flat().filter(hears));
    const handed = steps.filter((step) => typeof step === "string");
    const over = [
      b.talk.state().kind,
      prompts(b).filter((words) => words !== "/compact"),
    ];
    const sent = prompts(b).length;
    await b.talk.again();
    await settle();
    expect([over, prompts(b).slice(sent), await cutOffs(b)]).toEqual([
      ["idle", handed],
      askedAgain.length === 0 ? [] : [askedAgain.join("\n\n")],
      cutOff,
    ]);
  };

  test.each(rows)("%s", (_name, steps, askedAgain, cutOff) =>
    holds(steps, askedAgain, cutOff, () => true),
  );

  test.each(rows)(
    "a version that reports no lifecycle: %s",
    (_name, steps, askedAgain, cutOff) =>
      holds(steps, askedAgain, cutOff, (frame) => !isLifecycle(frame)),
  );

  const recorded: readonly (readonly [
    file: string,
    askedAgain: readonly string[],
    cutOff: number,
  ])[] = [
    ["steerTwo", ["water the ferns", "send the letter"], 0],
    ["slashCommand", ["send the letter"], 0],
    ["overtaken", ["send the letter"], 1],
    ["overtakenLate", ["send the letter"], 0],
    ["stopQueued", [], 0],
    ["scheduled", ["send the letter"], 0],
    ["scheduledRefused", ["water the ferns"], 1],
  ];

  test.each(recorded)(
    "as Claude Code was recorded: %s",
    async (file, askedAgain, cutOff) => {
      const read = readRecording(
        await realWorld().files.read(resolve(RECORDED, `${file}.json`)),
      );
      if (read.kind !== "read") throw new Error(JSON.stringify(read));
      const b = await onProgram("claude-code", sayingItsGateHolds);
      const handed: string[] = [];
      let stopping: Promise<unknown> | null = null;
      for (const { kind, message } of read.recording.traffic) {
        const frame = JSON.parse(message);
        if (kind === "received") await b.says(frame);
        else if (frame.type === "control_request")
          stopping = b.talk.stop({ kind: "person" });
        else {
          handed.push(frame.message.content[0].text);
          await b.talk.deliver(mail(handed.at(-1)!));
        }
        await settle();
      }
      await stopping;
      const over = [b.talk.state().kind, prompts(b)];
      await b.talk.again();
      await settle();
      expect([over, prompts(b).slice(handed.length), await cutOffs(b)]).toEqual(
        [
          ["idle", handed],
          askedAgain.length === 0 ? [] : [askedAgain.join("\n\n")],
          cutOff,
        ],
      );
    },
  );
});

test("a message steered into Pi just as its run ends, which Pi begins a run for, is asked again when that run is refused, and the run that ended well is not", async () => {
  const b = await onProgram("pi", async (w, launching) => ({
    launch: await launching,
    program: await w.processes.piped(),
  }));
  const prompted = () => b.written.filter((frame) => frame.type === "prompt");
  const answer = (disposition: string): Promise<void> =>
    b.says({
      id: prompted().at(-1)!.id,
      type: "response",
      command: "prompt",
      success: true,
      data: { disposition },
    });
  const starts = (text: string): readonly object[] => [
    { type: "agent_start" },
    {
      type: "message_start",
      message: { role: "user", content: [{ type: "text", text }] },
    },
  ];
  const opening = b.talk.deliver(mail("open the shop"));
  await settle();
  await answer("started");
  await opening;
  await b.says(...starts("open the shop"));
  const steering = b.talk.deliver(mail("deploy the shop"));
  await settle();
  await b.says({ type: "agent_settled", aborted: false });
  await answer("started");
  await steering;
  await b.says(
    ...starts("deploy the shop"),
    {
      type: "message_end",
      message: {
        role: "assistant",
        content: [],
        usage: { input: 1, output: 0 },
        stopReason: "error",
        errorMessage: "429 Too many requests",
      },
    },
    { type: "agent_settled", aborted: false },
  );
  void b.talk.again();
  await settle();
  expect(prompted().map((frame) => frame.message)).toEqual([
    "open the shop",
    "deploy the shop",
    "deploy the shop",
  ]);
});
