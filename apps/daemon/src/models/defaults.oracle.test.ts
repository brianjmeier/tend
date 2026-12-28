import { describe, expect, test } from "bun:test";
import {
  ProgramName,
  RoleId,
  TendyId,
  type BanScope,
  type Json,
  type LadderName,
  type ModelBan,
} from "../../../../packages/protocol/src/index";
import {
  FAKE_START,
  fakeWorld,
  seededRandom,
} from "../../../../packages/world/src/fake";
import { openWriter } from "../state/index";
import { ANYTHING, laddersRefusal, models } from "./index";

const CASES = 5_000;
const HOME = TendyId.spelled("t-home");
const GARDEN = TendyId.spelled("t-garden");
const AROUND = [GARDEN, HOME];
const ROLES = ["builder", "fixer"].map((role) => RoleId.spelled(role));
const PROGRAMS = ["lamp", "wick", "taper"];
const MODELS = ["big", "small", "tiny"];
const NAMES = ["Main", "Standard", "Ma in"];
const OWN = { kind: "own" } as const;

type Applies =
  | { readonly kind: "everything" }
  | { readonly kind: "roles"; readonly roles: readonly string[] }
  | { readonly kind: "gardens"; readonly gardens: readonly string[] };
/** One half of a list as a person reads it: the accounts, or the models, and whom they are for. */
type Half = {
  readonly of: "accounts" | "models";
  readonly name: string;
  readonly applies: Applies;
  readonly steps: readonly string[];
};
type Item = {
  readonly old: boolean;
  readonly kept: Json;
  readonly halves: readonly Half[];
};

const drawing = (seed: bigint) => {
  const random = seededRandom(seed);
  const bytes = new Uint8Array(4);
  const below = (n: number): number => {
    random.fill(bytes);
    return new DataView(bytes.buffer).getUint32(0, true) % n;
  };
  const pick = <T>(from: readonly T[]): T => from[below(from.length)]!;
  const some = (from: readonly string[]): readonly string[] => {
    const at = below(from.length);
    return [...from.slice(at), ...from.slice(0, at)].slice(
      0,
      1 + below(from.length),
    );
  };
  return { below, pick, some };
};
type Draw = ReturnType<typeof drawing>;

const appliesDrawn = ({ below, pick, some }: Draw): Applies =>
  below(2) === 0
    ? { kind: "everything" }
    : below(3) > 0
      ? { kind: "roles", roles: some(ROLES) }
      : { kind: "gardens", gardens: [pick(AROUND)] };

const cardsOf = (steps: readonly string[], card: (step: string) => object) => ({
  start: steps[0]!,
  cards: steps.map((step) => ({ id: step, at: { x: 0, y: 0 }, ...card(step) })),
  lines: [],
});

const itemDrawn = (draw: Draw): Item => {
  const name = draw.pick(NAMES);
  const applies = appliesDrawn(draw);
  const accounts: Half = {
    of: "accounts",
    name,
    applies,
    steps: draw.some(PROGRAMS),
  };
  const run: Half = { of: "models", name, applies, steps: draw.some(MODELS) };
  const target = (model: string) => ({ kind: "model", model });
  const shape = draw.below(5);
  if (shape === 0)
    return {
      old: true,
      halves: [accounts],
      kept: {
        kind: "accounts",
        name,
        applies,
        ...cardsOf(accounts.steps, (program) => ({
          program,
          credential: OWN,
          serves: MODELS.map(target),
          restore: true,
        })),
      } as unknown as Json,
    };
  if (shape === 1)
    return {
      old: true,
      halves: [run],
      kept: {
        kind: "models",
        name,
        applies,
        ...cardsOf(run.steps, (model) => ({
          target: target(model),
          effort: null,
        })),
      } as unknown as Json,
    };
  const halves = [[accounts], [run], [accounts, run]][shape - 2]!;
  const stepsOf = (of: Half["of"]) =>
    halves.find((half) => half.of === of)?.steps ?? [];
  return {
    old: false,
    halves,
    kept: {
      kind: "fallbacks",
      name,
      applies,
      accounts: stepsOf("accounts").map((program) => ({
        program,
        credential: OWN,
      })),
      models: stepsOf("models").map((model) => ({
        target: target(model),
        effort: null,
      })),
    } as unknown as Json,
  };
};

/** What one garden keeps, drawn until Settings would take it. */
const gardenDrawn = (draw: Draw): readonly Item[] => {
  for (;;) {
    const items = Array.from({ length: draw.below(4) }, () => itemDrawn(draw));
    if (laddersRefusal(items.map((item) => item.kept)) === null) return items;
  }
};

const sameName = (a: string, b: string): boolean =>
  a.replaceAll(" ", "") === b.replaceAll(" ", "");

/** The settings read plainly: of the halves the gardens keep, nearest garden first, one stands in for those of its name farther off. Then the role's own wins, then its nearest garden's, then the one for everything. */
const readPlainly = (
  halves: readonly Half[],
  of: Half["of"],
  role: string,
): Half | null => {
  const standing = halves
    .filter((half) => half.of === of)
    .filter(
      (half, at, all) =>
        all.findIndex((other) => sameName(other.name, half.name)) === at,
    );
  const first = (fits: (applies: Applies) => boolean) =>
    standing.find((half) => fits(half.applies));
  return (
    first((one) => one.kind === "roles" && one.roles.includes(role)) ??
    AROUND.flatMap(
      (garden) =>
        first(
          (one) => one.kind === "gardens" && one.gardens.includes(garden),
        ) ?? [],
    )[0] ??
    first((one) => one.kind === "everything") ??
    null
  );
};

const bansDrawn = (draw: Draw): readonly ModelBan[] =>
  Array.from({ length: draw.below(3) }, () => ({
    model: draw.pick(MODELS),
    on: draw.pick<BanScope>([
      { kind: "everywhere" },
      { kind: "pool", pool: draw.pick(NAMES) as LadderName },
    ]),
  }));

describe("what a role starts on, against the settings read plainly", () => {
  test("in made-up gardens keeping old lists, new ones and both, under bans everywhere and on a list, each role starts as the settings say", async () => {
    const opened = await openWriter(
      fakeWorld(FAKE_START).world,
      "/state",
      "the defaults test",
    );
    if (opened.kind !== "opened") throw new Error(opened.kind);
    let kept: readonly Json[] = [];
    let bans: readonly ModelBan[] = [];
    const choices = models({
      world: fakeWorld(FAKE_START).world,
      writer: opened.writer,
      defaults: () => kept,
      gardensAround: () => AROUND,
      gardenOf: () => GARDEN,
      usable: () => ({ kind: "here" }),
      toolsRefusal: () => null,
      fenceOf: () => ANYTHING,
      bans: () => bans,
      credentials: () => [],
      listings: () => [],
      offered: () => [],
      words: {
        here: () => "birchwood",
        role: (role) => role,
        program: (_garden, program: ProgramName) => program,
      },
    });
    const draw = drawing(20261227n);
    const wrong: Json[] = [];
    const seen = { started: 0, refused: 0 };
    for (let at = 0; at < CASES; at += 1) {
      const items = [...gardenDrawn(draw), ...gardenDrawn(draw)];
      kept = items.map((item) => item.kept);
      bans = bansDrawn(draw);
      const halves = items.flatMap((item) => item.halves);
      for (const role of ROLES) {
        const accounts = readPlainly(halves, "accounts", role);
        const run = readPlainly(halves, "models", role);
        const allowed = (step: string): boolean =>
          !bans.some(
            (ban) =>
              ban.model === step &&
              (ban.on.kind === "everywhere" ||
                (ban.on.kind === "pool" && ban.on.pool === accounts?.name)),
          );
        // With no models list, an older accounts list says itself what it runs. Beside a new one, the program's default runs.
        const model =
          run !== null
            ? run.steps.find(allowed)
            : items.every((item) => item.old)
              ? MODELS.find(allowed)
              : null;
        const expected =
          accounts === null || model === undefined
            ? null
            : `${accounts.steps[0]} ${model}`;
        const spawn = choices.resolveSpawn(GARDEN, role, null);
        const started =
          spawn.kind === "route"
            ? `${spawn.route.program} ${spawn.route.model}`
            : null;
        seen[started === null ? "refused" : "started"] += 1;
        if (started !== expected)
          wrong.push({ role, expected, started, kept, bans } as never);
      }
    }
    expect([wrong.length, wrong[0] ?? null]).toEqual([0, null]);
    expect(Math.min(seen.started, seen.refused)).toBeGreaterThan(CASES / 10);
  });
});
