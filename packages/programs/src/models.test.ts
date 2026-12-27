import { describe, expect, test } from "bun:test";
import { noJudge } from "./fake";
import { NO_SIGNS } from "./spent";
import { resolve } from "node:path";

import { ProgramName } from "../../protocol/src/index";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
  type PipedProgram,
} from "../../world/src/fake";
import { localMachine } from "../../world/src/index";
import { realWorld } from "../../world/src/real";
import { ADAPTERS } from "./adapters";
import type { ModelsAnswer, Program } from "./index";
import { lineBytes, lines } from "./lines";
import { MODELS_BYTES_AT_MOST, MODELS_WITHIN_MS, UNSAID } from "./models";

type Frame = { readonly [key: string]: unknown };

type Subject = {
  readonly who: string;
  readonly executable: string;
  readonly make: (w: FakeWorld) => Program;
  readonly args: readonly string[];
  readonly answer: (
    asked: readonly Frame[],
    models: readonly unknown[],
  ) => readonly Frame[];
  readonly refuse: (asked: readonly Frame[]) => readonly Frame[];
  readonly refusal: string;
  readonly leftOut: readonly string[];
};

const DAEMON: Readonly<Record<string, string>> = {
  PATH: "/usr/bin",
  HOME: "/Users/person",
  TEND_TENDY_TOKEN: "daemon's",
  TEND_SOCKET: "/tend.sock",
  TEND_SESSION_TOKEN: "an-old-tend's",
  LITELLM_KEY_TAG: "tag",
  NAMED_BY_NO_CODE: "kept",
};

const CLAUDE = "/opt/claude/bin/claude";
const PI = "/opt/pi/bin/pi";

const claudeModel = (at: number): Frame => ({
  value: `model-${at}`,
  displayName: `Model ${at}`,
});
const piModel = (at: number): Frame => ({
  provider: "lab",
  id: `model-${at}`,
  name: `Model ${at}`,
});

const SUBJECTS: readonly Subject[] = [
  {
    who: "Claude Code",
    executable: CLAUDE,
    make: (w) =>
      ADAPTERS["claude-code"].make(
        { world: w.world, homes: "/homes", spent: NO_SIGNS, judge: noJudge },
        {
          kind: "claude-code",
          name: ProgramName.spelled("claude-code"),
          machine: localMachine(),
          executable: CLAUDE,
          on: true,
        },
      ),
    args: [
      "-p",
      "--safe-mode",
      "--no-session-persistence",
      "--input-format",
      "stream-json",
      "--output-format",
      "stream-json",
      "--verbose",
    ],
    answer: ([asked], models) => [
      { type: "system", subtype: "status" },
      {
        type: "control_response",
        response: {
          subtype: "success",
          request_id: asked!.request_id,
          response: { models: models.map((_, at) => claudeModel(at)) },
        },
      },
    ],
    refuse: ([asked]) => [
      {
        type: "control_response",
        response: {
          subtype: "error",
          request_id: asked!.request_id,
          error: "not signed in",
        },
      },
    ],
    refusal: "Claude Code refused to say its models: not signed in",
    leftOut: ["TEND_SOCKET", "TEND_SESSION_TOKEN"],
  },
  {
    who: "Pi",
    executable: PI,
    make: (w) =>
      ADAPTERS.pi.make(
        { world: w.world, homes: "/homes", spent: NO_SIGNS, judge: noJudge },
        {
          kind: "pi",
          name: ProgramName.spelled("pi"),
          machine: localMachine(),
          executable: PI,
          on: true,
        },
      ),
    args: [
      "--mode",
      "rpc",
      "--no-session",
      "--no-context-files",
      "--no-skills",
    ],
    answer: ([state, list], models) => [
      {
        id: state!.id,
        type: "response",
        command: "get_state",
        success: true,
        data: { model: null, thinkingLevel: "off" },
      },
      {
        id: list!.id,
        type: "response",
        command: "get_available_models",
        success: true,
        data: { models: models.map((_, at) => piModel(at)) },
      },
    ],
    refuse: ([state, list]) => [
      {
        id: state!.id,
        type: "response",
        command: "get_state",
        success: true,
        data: {},
      },
      {
        id: list!.id,
        type: "response",
        command: "get_available_models",
        success: false,
        error: "no providers are signed in",
      },
    ],
    refusal: "Pi refused get_available_models: no providers are signed in",
    leftOut: [],
  },
];

type Asking = {
  readonly w: FakeWorld;
  readonly answer: Promise<ModelsAnswer>;
  readonly program: PipedProgram;
  readonly asked: () => Promise<readonly Frame[]>;
  readonly stop: AbortController;
};

const asking = async (subject: Subject): Promise<Asking> => {
  const w = fakeWorld(FAKE_START);
  for (const [name, value] of Object.entries(DAEMON)) w.env.set(name, value);
  w.processes.script(subject.executable, { kind: "runs" });
  const stop = new AbortController();
  const answer = subject.make(w).models(stop.signal);
  const program = await w.processes.piped();
  const sent = lines(program.sent)[Symbol.asyncIterator]();
  const count = subject.who === "Pi" ? 2 : 1;
  const asked = async (): Promise<readonly Frame[]> => {
    const frames: Frame[] = [];
    while (frames.length < count) {
      const next = await sent.next();
      if (next.done === true) throw new Error("nothing more was asked");
      frames.push(JSON.parse(next.value) as Frame);
    }
    return frames;
  };
  return { w, answer, program, asked, stop };
};

const said = async (
  program: PipedProgram,
  frames: readonly Frame[],
): Promise<void> => {
  for (const frame of frames)
    await program.says.write(lineBytes(JSON.stringify(frame)));
};

const seen = (answer: ModelsAnswer): unknown => answer;

const armed = async (w: FakeWorld): Promise<void> => {
  while (w.clock.pending().length === 0) await Promise.resolve();
};

const settled = async (bench: Asking): Promise<ModelsAnswer> => {
  const answer = await bench.answer;
  expect(bench.w.processes.live()).toEqual([]);
  return answer;
};

for (const subject of SUBJECTS) {
  describe(`${subject.who} asked for its models`, () => {
    test("runs a run that keeps nothing, on the daemon's whole environment, a variable no code names among it", async () => {
      const bench = await asking(subject);
      await said(bench.program, subject.answer(await bench.asked(), [1]));
      expect((await settled(bench)).kind).toBe("listed");
      const ran = bench.w.processes.ran()[0]!;
      expect([ran.program, ran.args, Object.fromEntries(ran.env)]).toEqual([
        subject.executable,
        subject.args,
        Object.fromEntries(
          Object.entries(DAEMON).filter(
            ([name]) => !subject.leftOut.includes(name),
          ),
        ),
      ]);
    });

    test("is unavailable when it is not there, naming where it was looked for", async () => {
      const w = fakeWorld(FAKE_START);
      expect(
        await subject.make(w).models(new AbortController().signal),
      ).toEqual({
        kind: "unavailable",
        why: `${subject.who} is not at ${subject.executable}`,
      });
    });

    test(`is unavailable when it says nothing within ${MODELS_WITHIN_MS / 1000} s, and is ended`, async () => {
      const bench = await asking(subject);
      await bench.asked();
      await armed(bench.w);
      bench.w.clock.advance(MODELS_WITHIN_MS - 1);
      expect(bench.w.processes.live()).toHaveLength(1);
      bench.w.clock.advance(1);
      expect(await settled(bench)).toEqual({
        kind: "unavailable",
        why: `${subject.who} did not list its models within 15 s`,
      });
    });

    test("is unavailable when it says more than 1 MiB without listing them, and is ended", async () => {
      const bench = await asking(subject);
      await bench.asked();
      await bench.program.says.write(
        new Uint8Array(MODELS_BYTES_AT_MOST + 1).fill(120),
      );
      expect(await settled(bench)).toEqual({
        kind: "unavailable",
        why: `${subject.who} said more than 1 MiB without listing its models`,
      });
    });

    test("takes 512 models and is unavailable at 513", async () => {
      const kept = await asking(subject);
      await said(
        kept.program,
        subject.answer(await kept.asked(), Array.from({ length: 512 })),
      );
      const answer = await settled(kept);
      expect(answer.kind === "listed" && answer.models.length).toBe(512);
      const over = await asking(subject);
      await said(
        over.program,
        subject.answer(await over.asked(), Array.from({ length: 513 })),
      );
      expect(await settled(over)).toEqual({
        kind: "unavailable",
        why: `${subject.who} listed 513 models, more than the 512 Tend keeps`,
      });
    });

    test("is unavailable when it lists none", async () => {
      const bench = await asking(subject);
      await said(bench.program, subject.answer(await bench.asked(), []));
      expect(await settled(bench)).toEqual({
        kind: "unavailable",
        why: `${subject.who} listed no models`,
      });
    });

    test("is unavailable when it refuses, in its own words, and is ended", async () => {
      const bench = await asking(subject);
      await said(bench.program, subject.refuse(await bench.asked()));
      expect(await settled(bench)).toEqual({
        kind: "unavailable",
        why: subject.refusal,
      });
    });

    test("is unavailable when it ends before it answers, naming how it ended", async () => {
      const bench = await asking(subject);
      await bench.asked();
      bench.w.processes.end(bench.program.group, { kind: "code", code: 1 });
      expect(await settled(bench)).toEqual({
        kind: "unavailable",
        why: `${subject.who} ended before it listed its models (exit status 1)`,
      });
    });

    test("is unavailable when the ask is cancelled, and is ended", async () => {
      const bench = await asking(subject);
      await bench.asked();
      bench.stop.abort();
      expect(await settled(bench)).toEqual({
        kind: "unavailable",
        why: `the ask for ${subject.who}'s models was cancelled`,
      });
    });
  });
}

describe("an answer that does not read is unavailable, saying what does not read", () => {
  const CASES: readonly (readonly [
    Subject,
    (asked: readonly Frame[]) => readonly Frame[],
    string,
  ])[] = [
    [
      SUBJECTS[0]!,
      ([asked]) => [
        {
          type: "control_response",
          response: {
            subtype: "success",
            request_id: asked!.request_id,
            response: { models: "many" },
          },
        },
      ],
      "Claude Code's list of models does not read: its answer carries no list of models",
    ],
    [
      SUBJECTS[0]!,
      ([asked]) => [
        {
          type: "control_response",
          response: {
            subtype: "success",
            request_id: asked!.request_id,
            response: { models: [{ value: "a model", displayName: "Spaced" }] },
          },
        },
      ],
      `Claude Code's list of models does not read: "a model" is not a model id Tend can name`,
    ],
    [
      SUBJECTS[0]!,
      ([asked]) => [
        {
          type: "control_response",
          response: {
            subtype: "success",
            request_id: asked!.request_id,
            response: { models: [{ value: "one" }] },
          },
        },
      ],
      "Claude Code's list of models does not read: the model one has no name",
    ],
    [
      SUBJECTS[0]!,
      ([asked]) => [
        {
          type: "control_response",
          response: {
            subtype: "success",
            request_id: asked!.request_id,
            response: { models: [claudeModel(1), claudeModel(1)] },
          },
        },
      ],
      "Claude Code's list of models does not read: it lists model-1 twice",
    ],
    [
      SUBJECTS[0]!,
      ([asked]) => [
        {
          type: "control_response",
          response: {
            subtype: "success",
            request_id: asked!.request_id,
            response: {
              models: [
                {
                  ...claudeModel(1),
                  supportsEffort: true,
                  supportedEffortLevels: ["very high"],
                },
              ],
            },
          },
        },
      ],
      `Claude Code's list of models does not read: the model model-1 names an effort level "very high" Tend cannot name`,
    ],
    [
      SUBJECTS[1]!,
      ([state, list]) => [
        { id: state!.id, type: "response", success: true, data: {} },
        {
          id: list!.id,
          type: "response",
          success: true,
          data: { models: [{ provider: "lab" }] },
        },
      ],
      "Pi's list of models does not read: model 1 has no provider and id",
    ],
    [
      SUBJECTS[1]!,
      ([state, list]) => [
        { id: state!.id, type: "response", success: true, data: "idle" },
        {
          id: list!.id,
          type: "response",
          success: true,
          data: { models: [piModel(1)] },
        },
      ],
      "Pi's list of models does not read: its state is not a record",
    ],
  ];
  for (const [subject, garbled, why] of CASES) {
    test(why, async () => {
      const bench = await asking(subject);
      await said(bench.program, garbled(await bench.asked()));
      expect(await settled(bench)).toEqual({ kind: "unavailable", why });
    });
  }
});

describe("Pi's levels are per model, as Pi says them", () => {
  test("none for a model that does not reason, the top ones only where its map names them, no level its map marks missing, its current model preferred with its level", async () => {
    const bench = await asking(SUBJECTS[1]!);
    const [state, list] = await bench.asked();
    await said(bench.program, [
      {
        id: list!.id,
        type: "response",
        success: true,
        data: {
          models: [
            {
              provider: "lab",
              id: "plain",
              name: "Plain",
              reasoning: false,
              thinkingLevelMap: { xhigh: "x" },
            },
            {
              provider: "lab",
              id: "thinker",
              name: "Thinker",
              reasoning: true,
            },
            {
              provider: "lab",
              id: "deep",
              name: "Deep",
              reasoning: true,
              thinkingLevelMap: { xhigh: "x", max: "m" },
            },
            {
              provider: "lab",
              id: "deep",
              name: "Deep again",
              reasoning: true,
            },
            {
              provider: "lab",
              id: "always",
              name: "Always thinks",
              reasoning: true,
              thinkingLevelMap: { off: null, minimal: null, xhigh: "xhigh" },
            },
          ],
        },
      },
      {
        id: state!.id,
        type: "response",
        success: true,
        data: { model: { provider: "lab", id: "deep" }, thinkingLevel: "high" },
      },
    ]);
    expect(seen(await settled(bench))).toEqual({
      kind: "listed",
      models: [
        {
          id: "lab/plain",
          name: "Plain",
          efforts: [],
          defaultEffort: null,
          preferred: false,
          ...UNSAID,
          route: "lab",
          reasoning: false,
        },
        {
          id: "lab/thinker",
          name: "Thinker",
          efforts: ["off", "minimal", "low", "medium", "high"],
          defaultEffort: "high",
          preferred: false,
          ...UNSAID,
          route: "lab",
          reasoning: true,
        },
        {
          id: "lab/deep",
          name: "Deep",
          efforts: ["off", "minimal", "low", "medium", "high", "xhigh", "max"],
          defaultEffort: "high",
          preferred: true,
          ...UNSAID,
          route: "lab",
          reasoning: true,
        },
        {
          id: "lab/always",
          name: "Always thinks",
          efforts: ["low", "medium", "high", "xhigh"],
          defaultEffort: "high",
          preferred: false,
          ...UNSAID,
          route: "lab",
          reasoning: true,
        },
      ],
    });
  });
});

describe("what Pi says of each model besides its levels (from apps/daemon/src/conversations/program-palette.ts and packages/tend/src/pi-transport.ts)", () => {
  test("the provider it goes through, its price per million tokens in and out, its context and the most it writes, whether it reasons and takes images; each unsaid or unusable value is null", async () => {
    const bench = await asking(SUBJECTS[1]!);
    const [state, list] = await bench.asked();
    await said(bench.program, [
      {
        id: list!.id,
        type: "response",
        success: true,
        data: {
          models: [
            {
              provider: "router",
              id: "lab/wide",
              name: "Wide",
              reasoning: true,
              input: ["text", "image"],
              cost: { input: 3, output: 15, cacheRead: 0.3 },
              contextWindow: 200000,
              maxTokens: 64000,
            },
            {
              provider: "local",
              id: "small",
              name: "Small",
              reasoning: false,
              input: ["text"],
              cost: { input: 0, output: 0 },
              contextWindow: 32768,
              maxTokens: 4096,
            },
            {
              provider: "odd",
              id: "odd",
              name: "Odd",
              reasoning: "yes",
              input: ["image"],
              cost: { input: -1, output: 2 },
              contextWindow: 1.5,
              maxTokens: 0,
            },
          ],
        },
      },
      {
        id: state!.id,
        type: "response",
        success: true,
        data: {
          model: { provider: "local", id: "small" },
          thinkingLevel: "off",
        },
      },
    ]);
    const listed = seen(await settled(bench)) as {
      readonly models: readonly Record<string, unknown>[];
    };
    expect(
      listed.models.map(
        ({ id, route, price, context, output, reasoning, images }) => ({
          id,
          route,
          price,
          context,
          output,
          reasoning,
          images,
        }),
      ),
    ).toEqual([
      {
        id: "router/lab/wide",
        route: "router/lab",
        price: { input: 3, output: 15 },
        context: 200000,
        output: 64000,
        reasoning: true,
        images: true,
      },
      {
        id: "local/small",
        route: "local",
        price: { input: 0, output: 0 },
        context: 32768,
        output: 4096,
        reasoning: false,
        images: false,
      },
      {
        id: "odd/odd",
        route: "odd",
        price: null,
        context: null,
        output: null,
        reasoning: null,
        images: null,
      },
    ]);
  });
});

describe("Claude Code's levels are per model, as Claude Code says them", () => {
  test("a model's levels only when it says it takes an effort, and its own default preferred", async () => {
    const bench = await asking(SUBJECTS[0]!);
    const [asked] = await bench.asked();
    await said(bench.program, [
      {
        type: "control_response",
        response: {
          subtype: "success",
          request_id: asked!.request_id,
          response: {
            models: [
              {
                value: "default",
                displayName: "Default (recommended)",
                supportsEffort: true,
                supportedEffortLevels: ["low", "high"],
              },
              {
                value: "quick",
                displayName: "Quick",
                supportsEffort: false,
                supportedEffortLevels: ["low"],
              },
              {
                value: "keen",
                displayName: "Keen",
                supportedEffortLevels: ["low"],
              },
            ],
          },
        },
      },
    ]);
    expect(seen(await settled(bench))).toEqual({
      kind: "listed",
      models: [
        {
          id: "default",
          name: "Default (recommended)",
          efforts: ["low", "high"],
          defaultEffort: null,
          preferred: true,
          ...UNSAID,
        },
        {
          id: "quick",
          name: "Quick",
          efforts: [],
          defaultEffort: null,
          preferred: false,
          ...UNSAID,
        },
        {
          id: "keen",
          name: "Keen",
          efforts: [],
          defaultEffort: null,
          preferred: false,
          ...UNSAID,
        },
      ],
    });
  });

  test("a model named with square brackets, as it names a wider window, is listed", async () => {
    const bench = await asking(SUBJECTS[0]!);
    const [asked] = await bench.asked();
    await said(bench.program, [
      {
        type: "control_response",
        response: {
          subtype: "success",
          request_id: asked!.request_id,
          response: {
            models: [
              { value: "default", displayName: "Default (recommended)" },
              {
                value: "claude-sonnet-5-5[1m]",
                displayName: "Sonnet (1M context)",
              },
            ],
          },
        },
      },
    ]);
    expect(seen(await settled(bench))).toEqual({
      kind: "listed",
      models: [
        {
          id: "default",
          name: "Default (recommended)",
          efforts: [],
          defaultEffort: null,
          preferred: true,
          ...UNSAID,
        },
        {
          id: "claude-sonnet-5-5[1m]",
          name: "Sonnet (1M context)",
          efforts: [],
          defaultEffort: null,
          preferred: false,
          ...UNSAID,
        },
      ],
    });
  });
});

describe("each adapter on its stand-in", () => {
  const world = realWorld();

  test("Claude Code's stand-in lists three models whose levels differ", async () => {
    const program = ADAPTERS["claude-code"].make(
      {
        world,
        homes: "/nonexistent/tend-homes",
        spent: NO_SIGNS,
        judge: noJudge,
      },
      {
        kind: "claude-code",
        name: ProgramName.spelled("claude-code"),
        machine: localMachine(),
        executable: resolve(
          import.meta.dir,
          "../../../tests/tracer/stand-in.ts",
        ),
        on: true,
      },
    );
    expect(seen(await program.models(new AbortController().signal))).toEqual({
      kind: "listed",
      models: [
        {
          id: "default",
          name: "Default (recommended)",
          efforts: ["low", "medium", "high", "xhigh", "max"],
          defaultEffort: null,
          preferred: true,
          ...UNSAID,
        },
        {
          id: "stand-in-large",
          name: "Stand-in Large",
          efforts: ["low", "medium", "high"],
          defaultEffort: null,
          preferred: false,
          ...UNSAID,
        },
        {
          id: "stand-in-small",
          name: "Stand-in Small",
          efforts: [],
          defaultEffort: null,
          preferred: false,
          ...UNSAID,
        },
      ],
    });
  });

  test("Pi's stand-in lists three models whose levels differ", async () => {
    const program = ADAPTERS.pi.make(
      {
        world,
        homes: "/nonexistent/tend-homes",
        spent: NO_SIGNS,
        judge: noJudge,
      },
      {
        kind: "pi",
        name: ProgramName.spelled("pi"),
        machine: localMachine(),
        executable: resolve(import.meta.dir, "pi/stand-in.ts"),
        on: true,
      },
    );
    expect(seen(await program.models(new AbortController().signal))).toEqual({
      kind: "listed",
      models: [
        {
          id: "stand-in/plain",
          name: "Stand-in Plain",
          efforts: [],
          defaultEffort: null,
          preferred: false,
          ...UNSAID,
          route: "stand-in",
          reasoning: false,
        },
        {
          id: "stand-in/thinker",
          name: "Stand-in Thinker",
          efforts: ["off", "minimal", "low", "medium", "high"],
          defaultEffort: "medium",
          preferred: true,
          ...UNSAID,
          route: "stand-in",
          reasoning: true,
        },
        {
          id: "stand-in/deep",
          name: "Stand-in Deep",
          efforts: ["off", "minimal", "low", "medium", "high", "xhigh"],
          defaultEffort: "medium",
          preferred: false,
          ...UNSAID,
          route: "stand-in",
          reasoning: true,
        },
      ],
    });
  });
});
