import { describe, expect, test } from "bun:test";

import {
  ModelId,
  ProgramName,
  TendyId,
  type Answer,
  type At,
  type KeptModels,
  type KeptProgram,
  type LadderStep,
  type ModelOffer,
  type Picked,
  type PickedCredential,
} from "../../../../packages/protocol/src/index";
import { done, refused } from "../../../../packages/tend/src/answers";
import { HAIKU, homeOnHaiku } from "./home-haiku";

const HOME = TendyId.spelled("t-home");
const CLAUDE = ProgramName.spelled("claude-code");
const WORK = ProgramName.spelled("claude-work");
const PI = ProgramName.spelled("pi");

const OWN: PickedCredential = { kind: "own" };
const TEAM: PickedCredential = { kind: "home", name: "team" };

const kept = (name: ProgramName, kind: string): KeptProgram => ({
  name,
  kind,
  shown: String(name),
});

const step = (
  program: ProgramName,
  credential: PickedCredential,
  state: LadderStep["state"],
): LadderStep => ({
  program,
  credential,
  model: null,
  modelShown: null,
  effort: null,
  state,
  frees: null,
});

const AT = "2026-01-05T09:00:00.000Z" as At;

const offer = (id: string): ModelOffer => ({
  id: ModelId.spelled(id),
  name: id,
  efforts: [],
  defaultEffort: null,
  preferred: false,
  route: null,
  price: null,
  context: null,
  output: null,
  reasoning: null,
  images: null,
});

const CLAUDE_AND_PI = [kept(PI, "pi"), kept(CLAUDE, "claude-code")];

const setUp = (
  given: {
    readonly home?: TendyId | null;
    readonly programs?: readonly KeptProgram[];
    readonly steps?: readonly LadderStep[];
    readonly refuses?: (picked: Picked) => string | null;
    readonly models?: KeptModels | null;
    readonly takesOff?: Answer;
  } = {},
) => {
  const {
    home = HOME,
    programs = CLAUDE_AND_PI,
    steps = [],
    refuses = () => null,
    models = null,
    takesOff = done("unpinned", "claude-code"),
  } = given;
  const laid: Picked[] = [];
  let on = false;
  const haiku = homeOnHaiku({
    home: () => home,
    here: () => "devbox",
    programs: () => programs,
    steps: () => steps,
    refuses: (_, picked) => refuses(picked),
    models: () => models,
    laidOver: () => on,
    lockedModel: () => null,
    layOver: async (_, selection) => {
      if (selection.kind === "route") laid.push(selection.route);
      on = true;
      return done("pinned", "claude-code");
    },
    takeOff: async () => {
      if (takesOff.kind === "done") on = false;
      return takesOff;
    },
  });
  return { haiku, laid };
};

const on = (program: ProgramName, credential: PickedCredential): Picked => ({
  program,
  credential,
  model: HAIKU,
  effort: null,
});

const why = (answer: Answer): string | null =>
  answer.kind === "refused" ? answer.refusal.why : null;

describe("Home on Haiku", () => {
  test("is off until the person turns it on, and off again gives back what Home had", async () => {
    const { haiku, laid } = setUp();
    const before = haiku.seen();
    const put = await haiku.put(true);
    const during = haiku.seen();
    const back = await haiku.put(false);
    expect([before, put.kind, during, back.kind, haiku.seen(), laid]).toEqual([
      { on: false, why: null },
      "done",
      { on: true, why: null },
      "done",
      { on: false, why: null },
      [on(CLAUDE, OWN)],
    ]);
  });

  test("pressed to where it already is, it does nothing and says so", async () => {
    const { haiku, laid } = setUp();
    const off = await haiku.put(false);
    await haiku.put(true);
    const again = await haiku.put(true);
    expect([off.kind, again.kind, laid.length]).toEqual(["done", "done", 1]);
  });

  test("uses the Claude Code account Home runs on, then a free one its fallbacks name, then the program's own sign-in", async () => {
    const programs = [...CLAUDE_AND_PI, kept(WORK, "claude-code")];
    const picks = await Promise.all(
      [
        [step(WORK, TEAM, "now"), step(CLAUDE, OWN, "free")],
        [
          step(PI, OWN, "now"),
          step(CLAUDE, OWN, "spent"),
          step(WORK, TEAM, "free"),
        ],
        [step(PI, OWN, "now")],
      ].map(async (steps) => {
        const { haiku, laid } = setUp({ programs, steps });
        await haiku.put(true);
        return laid[0];
      }),
    );
    expect(picks).toEqual([on(WORK, TEAM), on(WORK, TEAM), on(CLAUDE, OWN)]);
  });

  test("where Claude Code cannot run Home on Haiku it says why, and turning it on is refused with the same words", async () => {
    const cases = [
      setUp({ programs: [kept(PI, "pi")] }),
      setUp({ programs: [] }),
      setUp({ refuses: () => "Picking claude-code was refused: it is off." }),
      setUp({
        models: { listed: null, failed: { why: "not signed in", at: AT } },
      }),
      setUp({
        models: { listed: { models: [offer("opus")], at: AT }, failed: null },
      }),
    ];
    const seen = cases.map(({ haiku }) => haiku.seen());
    const refusals = await Promise.all(
      cases.map(async ({ haiku }) => why(await haiku.put(true))),
    );
    const missing =
      "Claude Code is not set up on devbox, where Home runs. Add it under Programs to run Home on Haiku.";
    expect(seen.map((one) => one.why)).toEqual([
      missing,
      missing,
      "Picking claude-code was refused: it is off.",
      "Claude Code on devbox has not said which models it runs: not signed in",
      "Claude Code on devbox offers no Haiku model.",
    ]);
    expect(refusals).toEqual(seen.map((one) => one.why));
    expect(cases.flatMap(({ laid }) => laid)).toEqual([]);
  });

  test("a list Claude Code gave once still counts after a later ask failed", () => {
    const { haiku } = setUp({
      models: {
        listed: { models: [offer("claude-haiku-4-5-20251001")], at: AT },
        failed: { why: "the network is down", at: AT },
      },
    });
    expect(haiku.seen()).toEqual({ on: false, why: null });
  });

  test("a second Claude Code on the machine is used when the first cannot be", async () => {
    const { haiku, laid } = setUp({
      programs: [...CLAUDE_AND_PI, kept(WORK, "claude-code")],
      refuses: (picked) => (picked.program === CLAUDE ? "it is off" : null),
    });
    await haiku.put(true);
    expect([haiku.seen(), laid]).toEqual([
      { on: true, why: null },
      [on(WORK, OWN)],
    ]);
  });

  test("what Home had that can no longer be used keeps it on Haiku and says why", async () => {
    const { haiku } = setUp({
      takesOff: refused("invalid", "Picking pi was refused: pi is turned off."),
    });
    await haiku.put(true);
    expect([why(await haiku.put(false)), haiku.seen().on]).toEqual([
      "Home stays on Haiku, as what it ran on before cannot be used. Picking pi was refused: pi is turned off. Pick another model in Home's chat instead.",
      true,
    ]);
  });

  test("before there is a Home here, it is off and refuses", async () => {
    const { haiku } = setUp({ home: null });
    expect([haiku.seen().on, (await haiku.put(true)).kind]).toEqual([
      false,
      "refused",
    ]);
  });
});
