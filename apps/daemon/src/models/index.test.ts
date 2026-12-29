import { describe, expect, test } from "bun:test";
import {
  at,
  decodeWith,
  Effort,
  EVERYWHERE_BAN,
  list,
  ModelId,
  nullable,
  poolsOfKept,
  ProgramName,
  RoleId,
  struct,
  TendyId,
  text,
  union,
  type At,
  type Hand,
  type Json,
  type ModelBan,
  type PinnedOn,
  type Refusal,
} from "../../../../packages/protocol/src/index";
import {
  CredentialName,
  WindowName,
  type Credential,
  type ModelRefusal,
  type Route,
} from "../../../../packages/programs/src/index";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import { UNSAID } from "../../../../packages/programs/src/models";
import { selection } from "./choice";
import type { Listing } from "../catalogs/index";
import { partKey } from "../runtime/stores";
import { openWriter, type Writer } from "../state/index";
import {
  accountOf,
  sameAccount,
  ANYTHING,
  CardId,
  JITTER_MS,
  LadderName,
  itemsOf,
  models,
  NO_PROGRAM_CHOSEN,
  parseReset,
  REST,
  type Added,
  type CredentialSetup,
  type FallbackItem,
  type Fence,
  type Ladder,
  type Models,
  type ModelsOptions,
  type Pool,
  type Usable,
} from "./index";

const CLAUDE = ProgramName.spelled("claude-code");
const PI = ProgramName.spelled("pi");
const BUILDER = RoleId.spelled("builder");
const REVIEWER = RoleId.spelled("reviewer");
const PERSON: Hand = { kind: "person" };
const home = (name: string): Added => ({
  kind: "home",
  name: CredentialName.spelled(name),
});
const tag = (name: string): Added => ({
  kind: "tag",
  name: CredentialName.spelled(name),
});
const route = (
  program: ProgramName,
  credential: Credential,
  model: string | null,
): Route => ({
  program,
  credential,
  model: model === null ? null : ModelId.spelled(model),
  effort: null,
});
const tendy = (name: string): TendyId => TendyId.spelled(name);

const first = route(CLAUDE, home("one"), "big");
const second = route(PI, tag("two"), "acme/large");
const third = route(PI, tag("three"), "other/large");

const ladder = (
  name: string,
  rungs: readonly Route[],
  serves: readonly RoleId[],
): Ladder => ({
  name: LadderName.spelled(name),
  rungs,
  onWarning: "stay",
  returnOnReset: true,
  onRefusal: null,
  serves,
});

const setupOf = (...credentials: readonly Credential[]): CredentialSetup[] =>
  credentials.map((credential) => ({
    account: { program: credential.kind === "home" ? CLAUDE : PI, credential },
    resets: [],
  }));

type Setup = {
  providers?: ModelsOptions["providers"];
  ladders: readonly (Ladder | FallbackItem)[];
  pools: readonly Pool[];
  fences: Map<RoleId, Fence>;
  credentials: readonly CredentialSetup[];
  refusing: Map<ProgramName, Usable>;
  cannotRun: Map<ProgramName, string>;
  listings: readonly Listing[];
  offered: readonly Listing[];
  shown: (program: ProgramName) => string;
  banned: readonly ModelId[];
};

const GARDEN = TendyId.spelled("t-home");

const itemsIn = (setup: Setup): readonly FallbackItem[] =>
  setup.ladders.flatMap((one) => ("rungs" in one ? itemsOf(one) : [one]));

const asKept = (items: readonly unknown[]): Json => items as Json;

const keptIn = (setup: Setup): Json =>
  asKept([...setup.pools, ...itemsIn(setup)]);

const DIR = "/state";

const bench = async (
  setup: Setup,
  {
    defaults = () => keptIn(setup),
    bans = () =>
      setup.banned.map((model): ModelBan => ({ model, on: EVERYWHERE_BAN })),
  }: {
    readonly defaults?: () => Json;
    readonly bans?: () => readonly ModelBan[];
  } = {},
) => {
  const fake = fakeWorld(FAKE_START);
  const open = async (): Promise<Writer> => {
    const opened = await openWriter(fake.world, DIR, "the models test");
    if (opened.kind !== "opened")
      throw new Error(`the state document did not open: ${opened.kind}`);
    return opened.writer;
  };
  let writer = await open();
  const make = (): Models =>
    models({
      world: fake.world,
      ...(setup.providers && { providers: setup.providers }),
      writer,
      defaults,
      gardensAround: (garden) => [garden],
      gardenOf: () => GARDEN,
      usable: (_garden, program) =>
        setup.refusing.get(program) ?? { kind: "here" },
      toolsRefusal: (_garden, _role, program) =>
        setup.cannotRun.get(program) ?? null,
      fenceOf: (role) => setup.fences.get(role) ?? ANYTHING,
      bans,
      credentials: () => setup.credentials,
      listings: () => setup.listings,
      offered: (_garden, program) =>
        setup.offered.find((one) => one.program === program)?.models ?? [],
      words: {
        here: () => "birchwood",
        role: (role) => `the role ${role}`,
        program: (_garden, program) => setup.shown(program),
      },
    });
  let current = make();
  return {
    fake,
    setup,
    models: () => current,
    writer: () => writer,
    restart: async () => {
      await writer.close();
      writer = await open();
      current = make();
    },
  };
};

const standard = (): Setup => ({
  ladders: [ladder("main", [first, second, third], [BUILDER])],
  pools: [],
  fences: new Map(),
  credentials: setupOf(home("one"), tag("two"), tag("three")),
  refusing: new Map(),
  cannotRun: new Map(),
  listings: [],
  offered: [],
  shown: String,
  banned: [],
});

const routeOf = (spawn: ReturnType<Models["resolveSpawn"]>): Route => {
  if (spawn.kind === "refused") throw new Error(spawn.refusal.why);
  return spawn.route;
};

const whyOf = (spawn: ReturnType<Models["resolveSpawn"]>): string | null =>
  spawn.kind === "refused" ? spawn.refusal.why : null;

const spentAt = (resets: string | null): ModelRefusal => ({
  kind: "spent",
  window: WindowName.spelled("five_hour"),
  resets,
  reason: null,
});

describe("spawn resolution", () => {
  test("a spawn naming no program starts on its serving ladder's first rung, never another ladder's", async () => {
    const setup = {
      ...standard(),
      ladders: [
        ladder("rest-ladder", [first], [REST]),
        ladder("reviewing", [third], [REVIEWER]),
      ],
    };
    const { models } = await bench(setup);
    expect(routeOf(models().resolveSpawn(GARDEN, REVIEWER, null))).toEqual(
      third,
    );
    expect(routeOf(models().resolveSpawn(GARDEN, BUILDER, null))).toEqual(
      first,
    );
  });

  test.each(["ladder", "pool"])(
    "a %s start and its preview skip spent accounts until reset and keep the first when all are spent",
    async (kind) => {
      const setup = standard();
      if (kind === "pool") {
        setup.pools = poolsOfKept(itemsIn(setup));
        setup.ladders = [];
      }
      const { models, fake } = await bench(setup);
      const expectStart = (route: Route) => {
        expect(models().startsOn(GARDEN, BUILDER)).toEqual({
          kind: "runs",
          map: LadderName.spelled("main"),
          program: route.program,
        });
        expect(
          accountOf(routeOf(models().resolveSpawn(GARDEN, BUILDER, null))),
        ).toEqual(accountOf(route));
      };
      const spend = (route: Route, resets: string) =>
        models().mark(accountOf(route), spentAt(resets));
      expectStart(first);
      await spend(first, "2026-01-05T11:00:00.000Z");
      expectStart(second);
      await spend(second, "2026-01-05T10:00:00.000Z");
      expectStart(third);
      await spend(third, "2026-01-05T12:00:00.000Z");
      expectStart(first);
      fake.clock.advance(60 * 60_000);
      expectStart(second);
      fake.clock.advance(60 * 60_000);
      expectStart(first);
    },
  );

  test("a spent start passes over a missing fallback account and a program that cannot run the role", async () => {
    const setup = standard();
    setup.credentials = setupOf(home("one"), tag("three"));
    const { models } = await bench(setup);
    await models().mark(accountOf(first), spentAt(null));
    expect(routeOf(models().resolveSpawn(GARDEN, BUILDER, null))).toEqual(
      third,
    );
    setup.refusing.set(PI, { kind: "refused", why: "pi is turned off" });
    expect(routeOf(models().resolveSpawn(GARDEN, BUILDER, null))).toEqual(
      first,
    );
    setup.refusing.clear();
    setup.cannotRun.set(PI, "pi cannot run the role");
    expect(routeOf(models().resolveSpawn(GARDEN, BUILDER, null))).toEqual(
      first,
    );
  });

  test("a start with no ladder serving the role, or no ladder at all, is refused saying what to choose and where", async () => {
    const { models } = await bench({
      ...standard(),
      ladders: [ladder("reviewing", [third], [REVIEWER])],
    });
    expect(models().resolveSpawn(GARDEN, BUILDER, null)).toEqual({
      kind: "refused",
      refusal: { kind: { kind: "invalid" }, why: NO_PROGRAM_CHOSEN },
    });
    expect(NO_PROGRAM_CHOSEN).toBe(
      "No provider is available for this garden. Connect one in Settings under Programs and models.",
    );
  });

  test("serving names the fallback pool a role would start on where the garden keeps pools and no ladders, and nothing for a role no pool serves", async () => {
    const { models } = await bench({
      ...standard(),
      ladders: [],
      pools: [
        {
          kind: "fallbacks",
          name: LadderName.spelled("safety-reviewer"),
          applies: { kind: "roles", roles: [REVIEWER] },
          accounts: [{ program: CLAUDE, credential: { kind: "own" } }],
          models: [],
        },
      ],
    });
    expect([
      models().serving(GARDEN, REVIEWER),
      models().serving(GARDEN, BUILDER),
    ]).toEqual([LadderName.spelled("safety-reviewer"), null]);
  });

  test("serving names the ladder a role would start on, and nothing when the garden's ladders serve other roles only", async () => {
    const { models } = await bench({
      ...standard(),
      ladders: [ladder("reviewing", [third], [REVIEWER])],
    });
    expect([
      models().serving(GARDEN, REVIEWER),
      models().serving(GARDEN, BUILDER),
      models().pinnable(GARDEN, BUILDER),
    ]).toEqual([
      LadderName.spelled("reviewing"),
      null,
      [LadderName.spelled("reviewing")],
    ]);
  });

  test("a start whose first rung names a program it may not use is refused naming the ladder, the program and why, never walking on to the next rung", async () => {
    const setup = standard();
    setup.refusing.set(CLAUDE, {
      kind: "refused",
      why: "the program claude-code is turned off: turn it on under Programs in the garden's settings",
    });
    const { models } = await bench(setup);
    const why = () => whyOf(models().resolveSpawn(GARDEN, BUILDER, null));
    const before = why();
    expect(before).toBe(
      "The Accounts map main starts the role builder on claude-code, and the program claude-code is turned off: turn it on under Programs in the garden's settings.",
    );
    await models().mark(accountOf(first), spentAt(null));
    expect(why()).toBe(before);
  });

  test("a rung on another machine's program is passed over, neither used nor an error; when every rung is, the start is refused saying no account of the map runs on this machine", async () => {
    const setup = standard();
    const elsewhere: Usable = {
      kind: "elsewhere",
      why: "the program claude-code is listed for devbox, not for the machine you sit at, where this Tendy runs",
    };
    setup.refusing.set(CLAUDE, elsewhere);
    const { models } = await bench(setup);
    expect(routeOf(models().resolveSpawn(GARDEN, BUILDER, null))).toEqual(
      second,
    );
    setup.ladders = [ladder("main", [first], [BUILDER])];
    const spawn = models().resolveSpawn(GARDEN, BUILDER, null);
    expect(spawn.kind === "refused" && spawn.refusal.why).toBe(
      "The Accounts map main has no account that runs on birchwood, where this Tendy runs: add one for birchwood to it under Model defaults.",
    );
  });

  test("a start no account of the map runs here, asked by a Tendy, also tells it to pass route: the program it runs on with its own sign-in when that program fits here, else any program kept here that fits; the person is told only the map's step", async () => {
    const setup = standard();
    setup.refusing.set(CLAUDE, {
      kind: "elsewhere",
      why: "the program claude-code is listed for devbox, not for the machine you sit at, where this Tendy runs",
    });
    setup.ladders = [ladder("main", [first], [BUILDER])];
    const { models } = await bench(setup);
    const map =
      "The Accounts map main has no account that runs on birchwood, where this Tendy runs: add one for birchwood to it under Model defaults.";
    const fitting =
      ' To start it anyway, give garden.start a route: a program kept and turned on in this garden that fits the role builder, with the credential {"kind":"own"} for its own sign-in, and model and effort null for the program\'s own.';
    expect([
      whyOf(
        models().startSpawn(GARDEN, BUILDER, null, {
          kind: "tendy",
          runsOn: PI,
        }),
      ),
      whyOf(
        models().startSpawn(GARDEN, BUILDER, null, {
          kind: "tendy",
          runsOn: CLAUDE,
        }),
      ),
      whyOf(
        models().startSpawn(GARDEN, BUILDER, null, {
          kind: "tendy",
          runsOn: null,
        }),
      ),
      whyOf(models().startSpawn(GARDEN, BUILDER, null, PERSON)),
    ]).toEqual([
      `${map} To start it anyway, give garden.start the route {"program":"pi","credential":{"kind":"own"},"model":null,"effort":null}: pi, the program you run on, with its own sign-in.`,
      `${map}${fitting}`,
      `${map}${fitting}`,
      map,
    ]);
  });

  test("a start no account of the fallback pool runs here, asked by a Tendy, also tells it to pass route with the program it runs on; the person is told only the pool's words", async () => {
    const setup: Setup = {
      ...standard(),
      ladders: [],
      pools: [
        {
          kind: "fallbacks",
          name: LadderName.spelled("shared"),
          applies: { kind: "everything" },
          accounts: [{ program: CLAUDE, credential: { kind: "own" } }],
          models: [],
        },
      ],
    };
    setup.refusing.set(CLAUDE, {
      kind: "elsewhere",
      why: "the program claude-code is listed for devbox, not for the machine you sit at, where this Tendy runs",
    });
    const { models } = await bench(setup);
    const pool =
      "shared has no account that runs on birchwood, where this Tendy runs: add one for birchwood to it under Model defaults.";
    expect([
      whyOf(
        models().startSpawn(GARDEN, BUILDER, null, {
          kind: "tendy",
          runsOn: PI,
        }),
      ),
      whyOf(models().startSpawn(GARDEN, BUILDER, null, PERSON)),
      models().held(GARDEN, BUILDER),
    ]).toEqual([
      `${pool} To start it anyway, give garden.start the route {"program":"pi","credential":{"kind":"own"},"model":null,"effort":null}: pi, the program you run on, with its own sign-in.`,
      pool,
      pool,
    ]);
  });

  test("a start passes over a rung whose program cannot run the role, and is refused naming the ladder and why when no rung can; a picked route on such a program is refused", async () => {
    const setup = standard();
    const why =
      "claude-code cannot run a Tendy whose role holds none of its program's own tools";
    setup.cannotRun.set(CLAUDE, why);
    const { models } = await bench(setup);
    const skipped = routeOf(models().resolveSpawn(GARDEN, BUILDER, null));
    const picked = models().resolveSpawn(GARDEN, BUILDER, {
      on: {
        kind: "route",
        route: {
          program: CLAUDE,
          credential: { kind: "own" },
          model: null,
          effort: null,
        },
      },
      by: PERSON,
    });
    setup.ladders = [ladder("main", [first], [BUILDER])];
    const none = models().resolveSpawn(GARDEN, BUILDER, null);
    expect([
      skipped,
      picked.kind === "refused" && picked.refusal.why,
      none.kind === "refused" && none.refusal.why,
    ]).toEqual([
      second,
      `Picking claude-code was refused: ${why}.`,
      `No card of the Accounts map main can run the role builder: ${why}.`,
    ]);
  });

  test("a start's route is the first rung of the ladder that serves the role in the garden it stands in, read for that garden", async () => {
    const asked: TendyId[] = [];
    const fake = fakeWorld(FAKE_START);
    const opened = await openWriter(fake.world, DIR, "the models test");
    if (opened.kind !== "opened") throw new Error(opened.kind);
    const other = TendyId.spelled("t-garden");
    const choices = models({
      world: fake.world,
      writer: opened.writer,
      defaults: (garden) => {
        asked.push(garden);
        return asKept(
          (garden === other
            ? [ladder("main", [second], [BUILDER])]
            : [ladder("main", [first], [BUILDER])]
          ).flatMap(itemsOf),
        );
      },
      gardensAround: (garden) => [garden],
      gardenOf: () => GARDEN,
      usable: () => ({ kind: "here" }),
      toolsRefusal: () => null,
      fenceOf: () => ANYTHING,
      bans: () => [],
      credentials: () => setupOf(home("one"), tag("two")),
      listings: () => [],
      offered: () => [],
      words: {
        here: () => "birchwood",
        role: (role) => `the role ${role}`,
        program: (_garden, program) => program,
      },
    });
    expect([
      routeOf(choices.resolveSpawn(GARDEN, BUILDER, null)),
      routeOf(choices.resolveSpawn(other, BUILDER, null)),
      [...new Set(asked)],
    ]).toEqual([first, second, [GARDEN, other]]);
  });

  test("a key tag is a credential kept by its name, never a key", async () => {
    const { models, writer } = await bench(standard());
    await models().mark(
      { program: PI, credential: tag("two") },
      spentAt("2026-01-05T11:00:00.000Z"),
    );
    expect(
      writer()
        .doc()
        .part(partKey(["models", "marks"])),
    ).toEqual([
      {
        account: { program: "pi", credential: { kind: "tag", name: "two" } },
        window: "five_hour",
        until: "2026-01-05T11:00:00.000Z",
        reason: null,
      },
    ]);
  });

  test("the parts kept here decode with the build before's decoders, so a step back reads them, and this build reads each mark's end again", async () => {
    type BeforeMark = {
      readonly account: {
        readonly program: ProgramName;
        readonly credential: Credential;
      };
      readonly window: WindowName;
      readonly until: At | null;
      readonly reason: string | null;
    };
    type BeforeGuess = Omit<BeforeMark, "until"> & { readonly until: At };
    const beforeAccount = struct<BeforeMark["account"]>({
      program: ProgramName,
      credential: union<Credential>({
        home: { name: CredentialName },
        tag: { name: CredentialName },
        own: {},
      }),
    });
    const beforeMark = struct<BeforeMark>({
      account: beforeAccount,
      window: WindowName,
      until: nullable(at),
      reason: nullable(text),
    });
    const beforeGuess = struct<BeforeGuess>({
      account: beforeAccount,
      window: WindowName,
      until: at,
      reason: nullable(text),
    });
    const { models, writer, restart } = await bench(standard());
    const one = { program: CLAUDE, credential: home("one") };
    const two = { program: PI, credential: tag("two") };
    await models().mark(one, spentAt(null));
    await models().mark(two, spentAt("2026-01-05T11:00:00.000Z"));
    await models().mark(two, { kind: "signed-out" });
    const kinds = [
      decodeWith(
        list(beforeMark),
        writer()
          .doc()
          .part(partKey(["models", "marks"])),
      ).kind,
      decodeWith(
        list(beforeGuess),
        writer()
          .doc()
          .part(partKey(["models", "guesses"])),
      ).kind,
    ];
    await restart();
    expect([
      kinds,
      models()
        .marksOf(one)
        .map((mark) => mark.end),
      models()
        .marksOf(two)
        .map((mark) => mark.end),
    ]).toEqual([["decoded", "decoded"], ["guessed"], ["known", "known"]]);
  });

  test("a start whose first rung names an account this machine does not have is refused naming the account, never walking on to another rung or to the machine's own sign-in", async () => {
    const own = route(CLAUDE, { kind: "own" }, "big");
    const { models } = await bench({
      ...standard(),
      ladders: [ladder("main", [first, own], [BUILDER])],
      credentials: setupOf(tag("two")),
    });
    const spawn = models().resolveSpawn(GARDEN, BUILDER, null);
    expect(spawn.kind === "refused" && spawn.refusal.why).toBe(
      "The Accounts map main starts the role builder on claude-code with the account one, and this machine has no claude-code account named one: add it under Accounts and secrets in this machine's settings, or change the card.",
    );
    const { models: tagged } = await bench({
      ...standard(),
      ladders: [ladder("main", [second], [BUILDER])],
      credentials: setupOf(),
    });
    const onTag = tagged().resolveSpawn(GARDEN, BUILDER, null);
    expect(onTag.kind === "refused" && onTag.refusal.why).toBe(
      "The Accounts map main starts the role builder on pi with the key tag two, and this machine has no pi key tag named two: add it under Accounts and secrets in this machine's settings, or change the card.",
    );
  });

  test("a start on an Accounts map with no card yet is held saying so, not that a fence refuses it", async () => {
    const empty = {
      kind: "accounts",
      name: LadderName.spelled("main"),
      applies: { kind: "everything" },
      start: null,
      cards: [],
      lines: [],
    } as const;
    const { models } = await bench({ ...standard(), ladders: [empty] });
    const spawn = models().resolveSpawn(GARDEN, BUILDER, null);
    expect(spawn.kind === "refused" && spawn.refusal.why).toBe(
      "The Accounts map main has no card yet: add an account to it under Model defaults.",
    );
  });

  test("a start every rung refuses is held, naming the setting that refuses it, until the settings change", async () => {
    const setup = {
      ...standard(),
      fences: new Map([
        [BUILDER, { programs: [], kinds: [], denyProviders: [] }],
      ]),
    };
    const { models } = await bench(setup);
    const spawn = models().resolveSpawn(GARDEN, BUILDER, null);
    const why =
      "Every card of the Accounts map main is refused on this machine for the role builder: the role's fence refuses them. Change the map under Model defaults, or the fence.";
    expect(spawn.kind === "refused" && spawn.refusal.why).toBe(why);
    expect(models().held(GARDEN, BUILDER)).toBe(why);
    expect(models().held(GARDEN, REVIEWER)).toBeNull();
    setup.fences = new Map();
    expect(models().held(GARDEN, BUILDER)).toBeNull();
    expect(routeOf(models().resolveSpawn(GARDEN, BUILDER, null))).toEqual(
      first,
    );
  });
});

describe("what a role starts on where the Fallbacks give it an account", () => {
  const OWN = { kind: "own" } as const;
  const NAME = LadderName.spelled("shared");
  const POOL: Pool = {
    kind: "fallbacks",
    name: NAME,
    applies: { kind: "roles", roles: [REVIEWER] },
    accounts: [{ program: CLAUDE, credential: OWN }],
    models: [
      {
        target: { kind: "model", model: ModelId.spelled("big") },
        effort: null,
      },
    ],
  };
  const MAPS = itemsOf(
    ladder("shared", [route(CLAUDE, OWN, "big")], [REVIEWER]),
  );
  const given = {
    "a pool": { ladders: [], pools: [POOL] },
    "a map": { ladders: MAPS, pools: [] },
  };
  const using = (use: Usable): Partial<Setup> => ({
    refusing: new Map([[CLAUDE, use]]),
  });
  const REASONS: readonly (readonly [string, Partial<Setup>])[] = [
    ["every model is banned", { banned: ["*" as ModelId] }],
    ["its own model is banned", { banned: [ModelId.spelled("big")] }],
    ["the program is off", using({ kind: "refused", why: "it is turned off" })],
    [
      "the program is gone",
      using({ kind: "refused", why: "it is not listed" }),
    ],
    [
      "the program runs elsewhere",
      using({ kind: "elsewhere", why: "it is listed for oakbank" }),
    ],
    [
      "the program cannot run the role",
      { cannotRun: new Map([[CLAUDE, "it cannot"]]) },
    ],
    [
      "the role's fence refuses it",
      {
        fences: new Map([
          [REVIEWER, { programs: [], kinds: [], denyProviders: [] }],
        ]),
      },
    ],
  ];

  test.each(
    Object.entries(given).flatMap(([how, fallbacks]) =>
      REASONS.map(([why, setup]) => [how, why, fallbacks, setup] as const),
    ),
  )(
    "in %s, reads as an account given where %s",
    async (_how, _why, fallbacks, setup) => {
      const { models } = await bench({ ...standard(), ...fallbacks, ...setup });
      const starts = models().startsOn(GARDEN, REVIEWER);
      expect(["runs", "refused"]).toContain(starts.kind);
      const spawn = models().resolveSpawn(GARDEN, REVIEWER, null);
      if (starts.kind === "refused") expect(whyOf(spawn)).toBe(starts.why);
    },
  );

  test("reads as none given where no account is", async () => {
    const [empty, nothing] = await Promise.all([
      bench({
        ...standard(),
        ladders: MAPS.map((one) =>
          one.kind === "accounts" ? { ...one, start: null, cards: [] } : one,
        ),
      }),
      bench({ ...standard(), ladders: [] }),
    ]);
    expect([
      empty.models().startsOn(GARDEN, REVIEWER),
      nothing.models().startsOn(GARDEN, REVIEWER),
    ]).toEqual([{ kind: "none", map: NAME }, { kind: "unserved" }]);
  });

  test("a pool whose models are all banned says so, and where to change it", async () => {
    const { models } = await bench({
      ...standard(),
      ...given["a pool"],
      banned: ["*" as ModelId],
    });
    const why =
      "Every model shared runs the role reviewer on here is banned: change Banned models, or the choices under Model defaults, in Settings.";
    expect([
      models().startsOn(GARDEN, REVIEWER),
      whyOf(models().resolveSpawn(GARDEN, REVIEWER, null)),
    ]).toEqual([{ kind: "refused", map: NAME, why }, why]);
  });
});

describe("a start on each machine an Accounts map's cards run on", () => {
  const ROWAN = ProgramName.spelled("rowan-code");
  const ALDER = ProgramName.spelled("alder-code");
  const card = (id: string, program: ProgramName) => ({
    id: CardId.spelled(id),
    program,
    credential: { kind: "own" } as const,
    serves: [{ kind: "default" } as const],
    restore: true,
    at: { x: 0, y: 0 },
  });
  const shared: FallbackItem = {
    kind: "accounts",
    name: LadderName.spelled("shared"),
    applies: { kind: "everything" },
    start: CardId.spelled("rowan"),
    cards: [card("rowan", ROWAN), card("alder", ALDER)],
    lines: [],
  };
  const listedFor = (program: ProgramName, machine: string): Usable => ({
    kind: "elsewhere",
    why: `the program ${program} is listed for ${machine}, not for this one, where this Tendy runs`,
  });
  const on = (program: ProgramName): Route =>
    route(program, { kind: "own" }, null);
  const startOn = async (elsewhere: readonly [ProgramName, string][]) => {
    const { models } = await bench({
      ...standard(),
      ladders: [shared],
      refusing: new Map(
        elsewhere.map(([program, machine]) => [
          program,
          listedFor(program, machine),
        ]),
      ),
    });
    return models().resolveSpawn(GARDEN, BUILDER, null);
  };

  test("a start takes the card that runs on its machine: the start card where it runs, else the first other card in the map's order that does, joined by an arrow or not", async () => {
    const onFernhill = await startOn([[ALDER, "oakbank"]]);
    const onOakbank = await startOn([[ROWAN, "fernhill"]]);
    expect([routeOf(onFernhill), routeOf(onOakbank)]).toEqual([
      on(ROWAN),
      on(ALDER),
    ]);
  });

  test("what a start takes on this machine and what the reading says agree: a card here that cannot run the role's tools is refused with its reason, and so are a fence that refuses every card and a map with no card here", async () => {
    const why =
      "rowan-code cannot run a Tendy whose role holds none of its program's own tools";
    const unfit = {
      ...standard(),
      ladders: [shared],
      refusing: new Map([[ALDER, listedFor(ALDER, "oakbank")]]),
      cannotRun: new Map([[ROWAN, why]]),
    };
    const fenced = {
      ...standard(),
      ladders: [
        { ...shared, applies: { kind: "roles", roles: [BUILDER] } } as const,
      ],
      fences: new Map([
        [BUILDER, { programs: [], kinds: [], denyProviders: [] }],
      ]),
    };
    const elsewhere = {
      ...standard(),
      ladders: [shared],
      refusing: new Map([
        [ROWAN, listedFor(ROWAN, "fernhill")],
        [ALDER, listedFor(ALDER, "oakbank")],
      ]),
    };
    const both = await Promise.all(
      [unfit, fenced, elsewhere].map(async (setup) => {
        const { models } = await bench(setup);
        const spawn = models().resolveSpawn(GARDEN, BUILDER, null);
        const reading: unknown = models().startsOn(GARDEN, BUILDER);
        return [spawn.kind === "refused" && spawn.refusal.why, reading];
      }),
    );
    const unfitWhy = `No card of the Accounts map shared can run the role builder: ${why}.`;
    const fencedWhy =
      "Every card of the Accounts map shared is refused on this machine for the role builder: the role's fence refuses them. Change the map under Model defaults, or the fence.";
    const elsewhereWhy =
      "The Accounts map shared has no account that runs on birchwood, where this Tendy runs: add one for birchwood to it under Model defaults.";
    expect(both).toEqual([
      [
        unfitWhy,
        { kind: "refused", map: LadderName.spelled("shared"), why: unfitWhy },
      ],
      [
        fencedWhy,
        { kind: "refused", map: LadderName.spelled("shared"), why: fencedWhy },
      ],
      [
        elsewhereWhy,
        {
          kind: "refused",
          map: LadderName.spelled("shared"),
          why: elsewhereWhy,
        },
      ],
    ]);
  });

  test("a start on a machine none of the map's cards runs on is refused naming the map, saying none of its accounts runs there and where to add one", async () => {
    const spawn = await startOn([
      [ROWAN, "fernhill"],
      [ALDER, "oakbank"],
    ]);
    expect(spawn.kind === "refused" && spawn.refusal.why).toBe(
      "The Accounts map shared has no account that runs on birchwood, where this Tendy runs: add one for birchwood to it under Model defaults.",
    );
  });
});

describe("an Accounts map and a Models map", () => {
  const id = (name: string): CardId => CardId.spelled(name);
  const big = { kind: "model", model: ModelId.spelled("big") } as const;
  const small = { kind: "model", model: ModelId.spelled("small") } as const;
  const maps: readonly FallbackItem[] = [
    {
      kind: "accounts",
      name: LadderName.spelled("drawn"),
      applies: { kind: "roles", roles: [BUILDER] },
      start: id("a"),
      cards: [
        {
          id: id("a"),
          program: CLAUDE,
          credential: home("one"),
          serves: [big, small],
          restore: true,
          at: { x: 0, y: 0 },
        },
        {
          id: id("b"),
          program: PI,
          credential: tag("three"),
          serves: [small],
          restore: false,
          at: { x: 0, y: 160 },
        },
      ],
      lines: [{ from: id("a"), on: "usage", to: id("b") }],
    },
    {
      kind: "models",
      name: LadderName.spelled("drawn"),
      applies: { kind: "roles", roles: [BUILDER] },
      start: id("big"),
      cards: [
        { id: id("big"), target: big, effort: null, at: { x: 0, y: 0 } },
        { id: id("small"), target: small, effort: null, at: { x: 0, y: 160 } },
      ],
      lines: [],
    },
  ];
  const onA = {
    program: CLAUDE,
    credential: home("one"),
    model: ModelId.spelled("big"),
    effort: null,
  };
  const onB = {
    program: PI,
    credential: tag("three"),
    model: ModelId.spelled("small"),
    effort: null,
  };
  const wantsBig = {
    map: LadderName.spelled("drawn"),
    target: big,
    effort: null,
    locked: false,
  };

  test("keeps the model a Tendy wants across a restart, so the step down for fit undoes itself when it is back on an account that serves it", async () => {
    const { models, fake, restart } = await bench({
      ...standard(),
      ladders: maps,
    });
    const builder = tendy("builder-1");
    const refusal = spentAt("2026-01-05T10:00:00.000Z");
    await models().mark({ program: CLAUDE, credential: home("one") }, refusal);
    const left = models().decide(
      builder,
      BUILDER,
      { route: onA, startedHere: false },
      { kind: "refused", refusal },
    );
    expect(left).toEqual({
      kind: "move",
      to: onB,
      wanted: wantsBig,
      why: { kind: "left", refusal },
    });
    if (left.kind === "move")
      await models().moved(builder, onA, onB, left.why, left.wanted);
    await restart();
    fake.clock.advance(90 * 60_000);
    expect(
      models().decide(
        builder,
        BUILDER,
        { route: onB, startedHere: false },
        { kind: "idle" },
      ),
    ).toEqual({
      kind: "move",
      to: onA,
      wanted: wantsBig,
      why: { kind: "freed" },
    });
  });

  test("a locked model lasts the program session: a pin, an unpin or a session started anew clears it, and the Tendy wants the map's start again", async () => {
    const { models } = await bench({ ...standard(), ladders: maps });
    const builder = tendy("builder-1");
    const lockedSmall = {
      map: LadderName.spelled("drawn"),
      target: small,
      effort: null,
      locked: true,
    };
    const smallOnA = { ...onA, model: ModelId.spelled("small") };
    const why = { kind: "left", refusal: { kind: "content-refused" } } as const;
    const afterIdle = () =>
      models().decide(
        builder,
        BUILDER,
        { route: onB, startedHere: false },
        { kind: "idle" },
      );
    await models().moved(builder, onA, onB, why, lockedSmall);
    expect(afterIdle()).toMatchObject({ kind: "move", to: smallOnA });
    await models().startedAnew(builder);
    expect(afterIdle()).toMatchObject({
      kind: "move",
      to: onA,
      wanted: wantsBig,
    });
    await models().moved(builder, onA, onB, why, lockedSmall);
    expect(
      (
        await models().pin(
          builder,
          BUILDER,
          { kind: "ladder", ladder: LadderName.spelled("drawn") },
          PERSON,
        )
      ).kind,
    ).toBe("done");
    expect(afterIdle()).toMatchObject({
      kind: "move",
      to: onA,
      wanted: wantsBig,
    });
    await models().moved(builder, onA, onB, why, lockedSmall);
    expect((await models().unpin(builder, BUILDER, PERSON)).kind).toBe("done");
    expect(afterIdle()).toMatchObject({
      kind: "move",
      to: onA,
      wanted: wantsBig,
    });
  });
});

describe("a start no card can take names its real cause", () => {
  const id = (name: string): CardId => CardId.spelled(name);
  const luna = { kind: "model", model: ModelId.spelled("acme/luna") } as const;
  const lunaLarge = {
    id: ModelId.spelled("acme/luna"),
    name: "Luna Large",
    efforts: [],
    defaultEffort: null,
    preferred: true,
    ...UNSAID,
  };
  const piLists: readonly Listing[] = [{ program: PI, models: [lunaLarge] }];
  const accounts = (
    cards: readonly {
      readonly id: CardId;
      readonly program: ProgramName;
      readonly credential: Credential;
      readonly serves: readonly ({ readonly kind: "default" } | typeof luna)[];
    }[],
  ): FallbackItem => ({
    kind: "accounts",
    name: LadderName.spelled("main"),
    applies: { kind: "roles", roles: [BUILDER] },
    start: cards[0]?.id ?? null,
    cards: cards.map((card, at) => ({
      ...card,
      restore: true,
      at: { x: 0, y: 160 * at },
    })),
    lines: [],
  });
  const asksLuna: FallbackItem = {
    kind: "models",
    name: LadderName.spelled("main"),
    applies: { kind: "everything" },
    start: id("luna"),
    cards: [{ id: id("luna"), target: luna, effort: null, at: { x: 0, y: 0 } }],
    lines: [],
  };
  const startWith = async (setup: Setup): Promise<string | false> => {
    const { models } = await bench(setup);
    const spawn = models().resolveSpawn(GARDEN, BUILDER, null);
    return spawn.kind === "refused" && spawn.refusal.why;
  };

  test("a fence that allows everything, one card serving only the program's default, and a Models map asking for another model: the words say no card serves that model, by its name, and where to tick it", async () => {
    const why = await startWith({
      ...standard(),
      listings: piLists,
      ladders: [
        accounts([
          {
            id: id("pi"),
            program: PI,
            credential: tag("two"),
            serves: [{ kind: "default" }],
          },
        ]),
        asksLuna,
      ],
    });
    expect(why).toBe(
      'No card of the Accounts map main serves Luna Large, the model the Models map main asks for, so the role builder cannot start. Tick Luna Large under "Models served…" on the card pi · key tag two, or change the Models map, under Model defaults.',
    );
  });

  test("one card that does not serve the model and one the fence refuses: the words say both, each naming its card", async () => {
    const why = await startWith({
      ...standard(),
      listings: piLists,
      ladders: [
        accounts([
          {
            id: id("pi"),
            program: PI,
            credential: tag("two"),
            serves: [{ kind: "default" }],
          },
          {
            id: id("cc"),
            program: CLAUDE,
            credential: home("one"),
            serves: [{ kind: "default" }, luna],
          },
        ]),
        asksLuna,
      ],
      fences: new Map([
        [BUILDER, { programs: [PI], kinds: [], denyProviders: [] }],
      ]),
    });
    expect(why).toBe(
      'Every card of the Accounts map main is refused on this machine for the role builder: the card pi · key tag two does not serve Luna Large, the model the Models map main asks for, and the role\'s fence refuses the card claude-code · account one. Tick Luna Large under "Models served…" on the card pi · key tag two, or change the Models map, under Model defaults, or change the fence.',
    );
  });

  test("a card whose program lists the model but the fence refuses: the words name both causes and tick nothing", async () => {
    const why = await startWith({
      ...standard(),
      listings: piLists,
      ladders: [
        accounts([
          {
            id: id("pi"),
            program: PI,
            credential: tag("two"),
            serves: [{ kind: "default" }],
          },
        ]),
        asksLuna,
      ],
      fences: new Map([
        [BUILDER, { programs: [CLAUDE], kinds: [], denyProviders: [] }],
      ]),
    });
    expect(why).toBe(
      "Every card of the Accounts map main is refused on this machine for the role builder: the card pi · key tag two does not serve Luna Large, the model the Models map main asks for, and the role's fence refuses the card pi · key tag two. Change which models a card serves, or the Models map, under Model defaults, and change the fence too.",
    );
  });

  test("two cards whose programs list the model: the words tick it on the first card of the map", async () => {
    const why = await startWith({
      ...standard(),
      listings: [...piLists, { program: CLAUDE, models: [lunaLarge] }],
      ladders: [
        accounts([
          {
            id: id("cc"),
            program: CLAUDE,
            credential: home("one"),
            serves: [{ kind: "default" }],
          },
          {
            id: id("pi"),
            program: PI,
            credential: tag("two"),
            serves: [{ kind: "default" }],
          },
        ]),
        asksLuna,
      ],
    });
    expect(why).toBe(
      'No card of the Accounts map main serves Luna Large, the model the Models map main asks for, so the role builder cannot start. Tick Luna Large under "Models served…" on the card claude-code · account one, or change the Models map, under Model defaults.',
    );
  });

  test("one card on a program that does not list the model while another program does: the words point to the cards and the Models map and tick nothing", async () => {
    const why = await startWith({
      ...standard(),
      listings: piLists,
      ladders: [
        accounts([
          {
            id: id("cc"),
            program: CLAUDE,
            credential: home("one"),
            serves: [{ kind: "default" }],
          },
        ]),
        asksLuna,
      ],
    });
    expect(why).toBe(
      "No card of the Accounts map main serves Luna Large, the model the Models map main asks for, so the role builder cannot start. Change which models a card serves, or the Models map, under Model defaults.",
    );
  });

  test.each([
    "is turned off",
    "last failed to list its models",
    "has not answered yet",
  ])(
    "one card whose program %s, so its catalog gives no listing: the words name the model by its handle and tick nothing",
    async () => {
      const why = await startWith({
        ...standard(),
        listings: [],
        ladders: [
          accounts([
            {
              id: id("pi"),
              program: PI,
              credential: tag("two"),
              serves: [{ kind: "default" }],
            },
          ]),
          asksLuna,
        ],
      });
      expect(why).toBe(
        "No card of the Accounts map main serves acme/luna, the model the Models map main asks for, which no program lists now, so the role builder cannot start. Change which models a card serves, or the Models map, under Model defaults.",
      );
    },
  );

  test("a model no kept catalog lists is named by its id, with words saying no program lists it now", async () => {
    const { models } = await bench({
      ...standard(),
      ladders: [
        accounts([
          {
            id: id("pi"),
            program: PI,
            credential: tag("two"),
            serves: [{ kind: "default" }],
          },
        ]),
        asksLuna,
      ],
    });
    const spawn = models().resolveSpawn(GARDEN, BUILDER, null);
    expect(spawn.kind === "refused" && spawn.refusal.why).toBe(
      "No card of the Accounts map main serves acme/luna, the model the Models map main asks for, which no program lists now, so the role builder cannot start. Change which models a card serves, or the Models map, under Model defaults.",
    );
  });

  test("a card that serves the model but the fence refuses it: the words name the fence alone", async () => {
    const why = await startWith({
      ...standard(),
      listings: piLists,
      ladders: [
        accounts([
          { id: id("pi"), program: PI, credential: tag("two"), serves: [luna] },
        ]),
        asksLuna,
      ],
      fences: new Map([
        [BUILDER, { programs: [CLAUDE], kinds: [], denyProviders: [] }],
      ]),
    });
    expect(why).toBe(
      "Every card of the Accounts map main is refused on this machine for the role builder: the role's fence refuses them. Change the map under Model defaults, or the fence.",
    );
  });
});

describe("marks and resets", () => {
  test("a spent tag walks to the next rung and returns at its reset", async () => {
    const { models, fake } = await bench(standard());
    const builder = tendy("builder-1");
    await models().mark(
      { program: PI, credential: tag("two") },
      spentAt("2026-01-05T11:00:00.000Z"),
    );
    const left = models().decide(
      builder,
      BUILDER,
      { route: second, startedHere: true },
      { kind: "refused", refusal: spentAt("2026-01-05T11:00:00.000Z") },
    );
    expect(left).toMatchObject({
      kind: "move",
      to: first,
      why: { kind: "left", refusal: spentAt("2026-01-05T11:00:00.000Z") },
    });
    await models().mark(
      { program: CLAUDE, credential: home("one") },
      spentAt("2026-01-05T12:00:00.000Z"),
    );
    expect(
      models().decide(
        builder,
        BUILDER,
        { route: third, startedHere: false },
        { kind: "idle" },
      ),
    ).toEqual({ kind: "stay" });
    fake.clock.advance(2 * 60 * 60_000);
    expect(
      models().decide(
        builder,
        BUILDER,
        { route: third, startedHere: false },
        { kind: "idle" },
      ),
    ).toMatchObject({ kind: "move", to: second, why: { kind: "freed" } });
  });

  test("a move passes over a rung whose program cannot run the role", async () => {
    const setup = standard();
    setup.cannotRun.set(CLAUDE, "claude-code cannot run it");
    const { models } = await bench(setup);
    await models().mark(
      { program: PI, credential: tag("two") },
      spentAt("2026-01-05T11:00:00.000Z"),
    );
    const left = models().decide(
      tendy("builder-1"),
      BUILDER,
      { route: second, startedHere: true },
      { kind: "refused", refusal: spentAt("2026-01-05T11:00:00.000Z") },
    );
    expect(left).toMatchObject({
      kind: "move",
      to: third,
      why: { kind: "left", refusal: spentAt("2026-01-05T11:00:00.000Z") },
    });
  });

  test("a refused request does not go to a refusal route whose program cannot run the role", async () => {
    const setup: Setup = {
      ...standard(),
      ladders: [
        {
          ...ladder("main", [first, second], [BUILDER]),
          onRefusal: {
            program: CLAUDE,
            credential: home("one"),
            model: ModelId.spelled("careful"),
            effort: null,
            back: "nextMessage",
          },
        },
      ],
    };
    setup.cannotRun.set(CLAUDE, "claude-code cannot run it");
    const { models } = await bench(setup);
    const contentRefused: ModelRefusal = { kind: "content-refused" };
    expect(
      models().decide(
        tendy("builder-1"),
        BUILDER,
        { route: second, startedHere: true },
        { kind: "refused", refusal: contentRefused },
      ),
    ).toEqual({ kind: "stay" });
  });

  test("free_at is the latest end over a credential's marks, and the marks are there after a restart", async () => {
    const { models, restart } = await bench(standard());
    const one = { program: CLAUDE, credential: home("one") };
    await models().mark(one, {
      kind: "spent",
      window: WindowName.spelled("seven_day"),
      resets: "2026-01-09T00:00:00.000Z",
      reason: null,
    });
    await models().mark(one, spentAt("2026-01-05T14:00:00.000Z"));
    await restart();
    expect(models().freeAt(one)?.at).toBe("2026-01-09T00:00:00.000Z");
  });

  test("an added account home is a credential this machine has, after a restart", async () => {
    const setup = { ...standard(), credentials: setupOf() };
    const { models, restart } = await bench(setup);
    expect(models().resolveSpawn(GARDEN, BUILDER, null).kind).toBe("refused");
    expect(await models().addAccount(CLAUDE, home("one"))).toEqual({
      kind: "done",
      done: { added: "one", program: "claude-code" } as never,
    });
    expect((await models().addAccount(CLAUDE, home("one"))).kind).toBe(
      "refused",
    );
    await restart();
    expect(routeOf(models().resolveSpawn(GARDEN, BUILDER, null))).toEqual(
      first,
    );
  });

  test("a key tag is added as a key tag, and a removed account is gone with its marks, after a restart", async () => {
    const { models, restart } = await bench({
      ...standard(),
      credentials: setupOf(),
    });
    const two = { program: PI, credential: tag("two") };
    expect(await models().addAccount(PI, tag("two"))).toEqual({
      kind: "done",
      done: { added: "two", program: "pi" } as never,
    });
    await models().addAccount(CLAUDE, home("one"));
    await models().mark(two, spentAt("2026-01-05T11:00:00.000Z"));
    expect(
      models()
        .accounts()
        .map((one) => one.account),
    ).toEqual([two, { program: CLAUDE, credential: home("one") }]);
    expect(await models().removeAccount(two)).toEqual({
      kind: "done",
      done: { removed: "two", program: "pi" } as never,
    });
    expect((await models().removeAccount(two)).kind).toBe("refused");
    await restart();
    expect([
      models()
        .accounts()
        .map((one) => one.account),
      models().marksOf(two),
    ]).toEqual([[{ program: CLAUDE, credential: home("one") }], []]);
  });

  test("the marks an account is under are those not yet ended, each with the reason the program gave", async () => {
    const { models, fake } = await bench(standard());
    const two = { program: PI, credential: tag("two") };
    await models().mark(two, {
      kind: "spent",
      window: WindowName.spelled("five_hour"),
      resets: "2026-01-05T11:00:00.000Z",
      reason: "out of extra usage",
    });
    await models().mark(two, { kind: "signed-out" });
    expect(models().marksOf(two)).toEqual([
      {
        account: two,
        window: WindowName.spelled("five_hour"),
        until: "2026-01-05T11:00:00.000Z",
        end: "known",
        reason: "out of extra usage",
      },
      {
        account: two,
        window: WindowName.spelled("signed_out"),
        until: null,
        end: "known",
        reason: null,
      },
    ]);
    fake.clock.advance(3 * 60 * 60_000);
    expect(
      models()
        .marksOf(two)
        .map((one) => one.window),
    ).toEqual([WindowName.spelled("signed_out")]);
  });

  test("an added account's daily reset frees a spend on that window, after a restart", async () => {
    const { models, restart } = await bench({
      ...standard(),
      credentials: setupOf(),
    });
    const one = { program: CLAUDE, credential: home("one") };
    await models().addAccount(CLAUDE, home("one"));
    const noon = parseReset("five_hour", "12:00", "Europe/Berlin");
    if (noon.kind === "refused") throw new Error(noon.why);
    expect(
      (
        await models().schedule({ program: PI, credential: tag("two") }, [
          noon.reset,
        ])
      ).kind,
    ).toBe("refused");
    expect((await models().schedule(one, [noon.reset])).kind).toBe("done");
    await restart();
    await models().mark(one, spentAt(null));
    expect(models().freeAt(one)?.at).toBe("2026-01-05T11:00:00.000Z");
  });

  test("a mark kept before Tend told guessed ends apart, with an end, is read as a known end", async () => {
    const { models, writer, restart } = await bench(standard());
    const one = { program: CLAUDE, credential: home("one") };
    await writer().commit(
      () =>
        new Map([
          [
            partKey(["models", "marks"]),
            [
              {
                account: one,
                window: "five_hour",
                until: "2026-01-05T10:00:00.000Z",
                reason: null,
              },
            ],
          ],
        ]),
    );
    await restart();
    expect([models().marksOf(one), models().freeAt(one)?.at]).toEqual([
      [
        {
          account: one,
          window: WindowName.spelled("five_hour"),
          until: "2026-01-05T10:00:00.000Z",
          end: "known",
          reason: null,
        },
      ],
      "2026-01-05T10:00:00.000Z",
    ]);
    const legacy = models().spent(one)!;
    expect(await models().retryQuota(one, legacy)).toBe(true);
    await models().mark(one, spentAt(legacy.until));
    await restart();
    expect(await models().retryQuota(one, legacy)).toBe(false);
    expect(models().freeAt(one)?.at).toBe("2026-01-05T10:00:00.000Z");
  });

  test.each([null, "2026-01-07T16:00:00.000Z"])(
    "a saved refusal survives restart and only its current occurrence can be retried (%s)",
    async (resets) => {
      const { models, restart } = await bench(standard());
      const account = accountOf(first);
      await models().mark(account, spentAt(resets));
      const previous = models().spent(account)!;
      await restart();
      expect(models().spent(account)).toEqual(previous);
      expect(await models().retryQuota(account, previous)).toBe(true);
      await models().mark(account, spentAt(resets));
      const current = models().spent(account)!;
      await restart();
      expect(await models().retryQuota(account, previous)).toBe(false);
      expect(models().spent(account)).toEqual(current);
      expect(
        await Promise.all([
          models().retryQuota(account, current),
          models().retryQuota(account, current),
        ]),
      ).toEqual([true, false]);
    },
  );

  test("a replacement and a stale retry in the same write batch leave the replacement held", async () => {
    const { models } = await bench(standard());
    const account = accountOf(first);
    const refused = spentAt("2026-01-07T16:00:00.000Z");
    await models().mark(account, refused);
    const old = models().spent(account)!;
    const [, released] = await Promise.all([
      models().mark(account, refused),
      models().retryQuota(account, old),
    ]);
    expect(released).toBe(false);
    expect(models().freeAt(account)?.at).toBe("2026-01-07T16:00:00.000Z");
  });

  test("a limit that named no reset, on an account that declares none, is held to a guessed end an hour on, after a restart", async () => {
    const { models, restart } = await bench(standard());
    const one = { program: CLAUDE, credential: home("one") };
    await models().mark(one, spentAt(null));
    await restart();
    expect([models().freeAt(one)?.at, models().marksOf(one)]).toEqual([
      "2026-01-05T10:00:00.000Z",
      [
        {
          account: one,
          window: WindowName.spelled("five_hour"),
          until: "2026-01-05T10:00:00.000Z",
          end: "guessed",
          reason: null,
        },
      ],
    ]);
  });

  test("a guess refused again as the last one runs out is twice as long; one whose last guess ran out long ago is an hour again", async () => {
    const { models, fake } = await bench(standard());
    const one = { program: CLAUDE, credential: home("one") };
    await models().mark(one, spentAt(null));
    fake.clock.advance(60 * 60_000);
    await models().mark(one, spentAt(null));
    const doubled = models().freeAt(one)?.at;
    fake.clock.advance(3 * 24 * 60 * 60_000);
    await models().mark(one, spentAt(null));
    expect([doubled, models().freeAt(one)?.at]).toEqual([
      "2026-01-05T12:00:00.000Z",
      "2026-01-08T11:00:00.000Z",
    ]);
  });
});

describe("a map applied to a garden", () => {
  test("applies to that garden's own Tendy as well as to everything inside it", async () => {
    const own = tendy("garden-own");
    const gardenMap: FallbackItem = {
      kind: "accounts",
      name: LadderName.spelled("its-own"),
      applies: { kind: "gardens", gardens: [own] },
      start: CardId.spelled("a"),
      cards: [
        {
          id: CardId.spelled("a"),
          program: PI,
          credential: tag("three"),
          serves: [{ kind: "default" }],
          restore: true,
          at: { x: 0, y: 0 },
        },
      ],
      lines: [],
    };
    const { models } = await bench({
      ...standard(),
      ladders: [...standard().ladders, gardenMap],
    });
    expect(
      models().decide(
        own,
        REVIEWER,
        { route: first, startedHere: false },
        { kind: "idle" },
      ),
    ).toMatchObject({ kind: "move", to: route(PI, tag("three"), null) });
  });
});

describe("pins", () => {
  const pinned = (): Setup => ({
    ...standard(),
    ladders: [
      ladder("main", [first, second], [BUILDER]),
      ladder("us-only", [third], []),
    ],
  });
  const onLadder = (name: string): PinnedOn => ({
    kind: "ladder",
    ladder: LadderName.spelled(name),
  });
  const picked = (program: ProgramName, model: string | null): PinnedOn => ({
    kind: "route",
    route: {
      program,
      credential: { kind: "own" },
      model: model === null ? null : ModelId.spelled(model),
      effort: null,
    },
  });
  const own = (program: ProgramName, model: string | null): Route =>
    route(program, { kind: "own" }, model);

  test("a pinned Tendy walks only its pinned ladder's rungs until it is unpinned", async () => {
    const { models } = await bench(pinned());
    const builder = tendy("builder-1");
    const pin = await models().pin(
      builder,
      BUILDER,
      onLadder("us-only"),
      PERSON,
    );
    expect(pin.kind).toBe("done");
    expect(
      models().decide(
        builder,
        BUILDER,
        { route: first, startedHere: true },
        { kind: "idle" },
      ),
    ).toMatchObject({ kind: "move", to: third, why: { kind: "freed" } });
    expect((await models().unpin(builder, BUILDER, PERSON)).kind).toBe("done");
    expect(
      models().decide(
        builder,
        BUILDER,
        { route: third, startedHere: false },
        { kind: "idle" },
      ),
    ).toMatchObject({ kind: "move", to: first, why: { kind: "freed" } });
    expect((await models().unpin(builder, BUILDER, PERSON)).kind).toBe(
      "refused",
    );
  });

  test("a Tendy pinned on a picked route walks it as a ladder of one rung, on the program's own sign-in, with the model and effort it names", async () => {
    const { models } = await bench(pinned());
    const builder = tendy("builder-1");
    const pin = await models().pin(
      builder,
      BUILDER,
      picked(PI, "sonnet"),
      PERSON,
    );
    expect(pin.kind).toBe("done");
    expect(
      models().decide(
        builder,
        BUILDER,
        { route: first, startedHere: true },
        { kind: "idle" },
      ),
    ).toMatchObject({
      kind: "move",
      to: own(PI, "sonnet"),
      why: { kind: "freed" },
    });
    expect(
      models().decide(
        builder,
        BUILDER,
        { route: own(PI, "sonnet"), startedHere: false },
        { kind: "idle" },
      ),
    ).toEqual({ kind: "stay" });
    expect(
      routeOf(
        models().resolveSpawn(GARDEN, BUILDER, {
          on: picked(PI, null),
          by: PERSON,
        }),
      ),
    ).toEqual(own(PI, null));
  });

  test("a banned model is refused to everyone (both Tendies and humans), while any other model is allowed", async () => {
    const { models } = await bench({
      ...pinned(),
      banned: [ModelId.spelled("sonnet")],
    });
    const builder = tendy("builder-1");
    const byTendy: Hand = { kind: "tendy", tendy: builder };
    const banned = picked(PI, "sonnet");
    const refusal: Refusal = {
      kind: { kind: "denied" },
      why: "Picking sonnet was refused: it is listed under Banned models. Pick another model.",
    };
    const routeOn = (on: PinnedOn) => (on.kind === "route" ? on.route : null)!;
    const refusedTo = (on: PinnedOn, by: Hand) =>
      models().pickRefusal(GARDEN, BUILDER, routeOn(on), by);
    expect([
      refusedTo(banned, byTendy),
      refusedTo(banned, PERSON),
      refusedTo(banned, { kind: "tend" }),
      refusedTo(picked(PI, "haiku"), byTendy),
      refusedTo(picked(PI, null), byTendy),
    ]).toEqual([refusal, refusal, refusal, null, null]);
    expect(
      models().resolveSpawn(GARDEN, BUILDER, { on: banned, by: byTendy }),
    ).toEqual({ kind: "refused", refusal });
    expect(await models().pin(builder, BUILDER, banned, byTendy)).toEqual({
      kind: "refused",
      refusal,
    });
    expect(await models().pin(builder, BUILDER, banned, PERSON)).toEqual({
      kind: "refused",
      refusal,
    });
    expect(models().pinned(builder)).toBeNull();
  });

  test("naming no model is refused when the default on the program's last list is banned; with another default it is let through", async () => {
    const listed = (preferred: string) => [
      {
        program: PI,
        models: ["sonnet", "haiku"].map((id) => ({
          id: ModelId.spelled(id),
          name: id,
          efforts: [],
          defaultEffort: null,
          preferred: id === preferred,
          ...UNSAID,
        })),
      },
    ];
    const byTendy: Hand = { kind: "tendy", tendy: tendy("builder-1") };
    const unnamed = {
      program: PI,
      credential: { kind: "own" },
      model: null,
      effort: null,
    } as const;
    const refusedOn = async (preferred: string) =>
      (
        await bench({
          ...pinned(),
          banned: [ModelId.spelled("sonnet")],
          offered: listed(preferred),
        })
      )
        .models()
        .pickRefusal(GARDEN, BUILDER, unnamed, byTendy);
    expect([await refusedOn("sonnet"), await refusedOn("haiku")]).toEqual([
      {
        kind: { kind: "denied" },
        why: "Picking the program's default was refused: its default is sonnet, which is listed under Banned models. Name another model.",
      },
      null,
    ]);
  });

  test("a picked route whose own sign-in is spent holds there, as a ladder's last rung does, and is freed at the reset", async () => {
    const { models, fake } = await bench(pinned());
    const builder = tendy("builder-1");
    await models().pin(builder, BUILDER, picked(PI, null), PERSON);
    await models().mark(
      { program: PI, credential: { kind: "own" } },
      spentAt("2026-01-05T11:00:00.000Z"),
    );
    expect(
      models().decide(
        builder,
        BUILDER,
        { route: own(PI, null), startedHere: false },
        { kind: "refused", refusal: spentAt("2026-01-05T11:00:00.000Z") },
      ),
    ).toEqual({
      kind: "hold",
      until: { at: "2026-01-05T11:00:00.000Z", end: "known" },
    });
    fake.clock.advance(2 * 60 * 60_000);
    expect(
      models().decide(
        builder,
        BUILDER,
        { route: own(PI, null), startedHere: false },
        { kind: "wake" },
      ),
    ).toEqual({ kind: "stay" });
  });

  test("a pin is kept across a restart, with who pinned it and when, a ladder or a picked route alike", async () => {
    const { models, restart } = await bench(pinned());
    const by: Hand = { kind: "tendy", tendy: tendy("lead-1") };
    await models().pin(tendy("builder-1"), BUILDER, onLadder("us-only"), by);
    await models().pin(
      tendy("builder-2"),
      BUILDER,
      picked(PI, "sonnet"),
      PERSON,
    );
    await restart();
    expect(models().pinned(tendy("builder-1"))).toEqual({
      on: onLadder("us-only"),
      by,
      at: "2026-01-05T09:00:00.000Z",
    });
    expect(models().pinned(tendy("builder-2"))).toEqual({
      on: picked(PI, "sonnet"),
      by: PERSON,
      at: "2026-01-05T09:00:00.000Z",
    });
    expect(
      models().decide(
        tendy("builder-2"),
        BUILDER,
        { route: first, startedHere: true },
        { kind: "idle" },
      ),
    ).toMatchObject({
      kind: "move",
      to: own(PI, "sonnet"),
      why: { kind: "freed" },
    });
  });

  test("a pin laid over what a Tendy had is taken off again to give that back, across a restart: the pin it had with who pinned it, or none", async () => {
    const { models, restart } = await bench(pinned());
    const by: Hand = { kind: "tendy", tendy: tendy("lead-1") };
    const [held, free] = [tendy("builder-1"), tendy("builder-2")];
    const over = picked(PI, "haiku");
    await models().pin(held, BUILDER, onLadder("us-only"), by);
    for (const one of [held, free, held])
      expect((await models().layOver(one, BUILDER, over, PERSON)).kind).toBe(
        "done",
      );
    await restart();
    expect(
      [held, free].map((one) => [
        models().pinned(one)?.on,
        models().laidOver(one),
      ]),
    ).toEqual([
      [over, true],
      [over, true],
    ]);
    for (const one of [held, free])
      expect((await models().takeOff(one, BUILDER, PERSON)).kind).toBe("done");
    expect(
      [held, free].map((one) => [
        models().pinned(one)?.on ?? null,
        models().pinned(one)?.by ?? null,
        models().laidOver(one),
      ]),
    ).toEqual([
      [onLadder("us-only"), by, false],
      [null, null, false],
    ]);
    expect((await models().takeOff(free, BUILDER, PERSON)).kind).toBe(
      "refused",
    );
  });

  test("a pin or an unpin of the person's own ends one laid over, and a refused one leaves what was there", async () => {
    const { models } = await bench(pinned());
    const over = picked(PI, "haiku");
    const [pins, unpins, refuses] = ["one", "two", "three"].map((name) =>
      tendy(name),
    ) as [TendyId, TendyId, TendyId];
    for (const one of [pins, unpins])
      await models().layOver(one, BUILDER, over, PERSON);
    await models().pin(pins, BUILDER, picked(PI, "sonnet"), PERSON);
    await models().unpin(unpins, BUILDER, PERSON);
    const refused = await models().layOver(
      refuses,
      BUILDER,
      onLadder("nowhere"),
      PERSON,
    );
    expect([
      refused.kind,
      [pins, unpins, refuses].map((one) => [
        models().pinned(one)?.on ?? null,
        models().laidOver(one),
      ]),
    ]).toEqual([
      "refused",
      [
        [picked(PI, "sonnet"), false],
        [null, false],
        [null, false],
      ],
    ]);
  });

  test("a pin kept in the old shape, a ladder's name alone, is refused when read, never taken as a ladder", async () => {
    const { models, writer } = await bench(pinned());
    const builder = tendy("builder-1");
    await writer().commit(
      () =>
        new Map([
          [
            partKey(["models", "tendies", builder]),
            {
              pin: {
                ladder: "us-only",
                by: PERSON,
                at: "2026-01-05T09:00:00.000Z",
              },
              retry: null,
              landing: null,
            },
          ],
        ]),
    );
    expect(() => models().pinned(builder)).toThrow(
      `the models part models/tendies/${builder} does not read`,
    );
  });

  test("a pin to a ladder the role's fence crosses is refused naming the fence; one to no ladder names the ladders there are", async () => {
    const setup = pinned();
    setup.fences.set(BUILDER, { ...ANYTHING, programs: [CLAUDE] });
    const { models } = await bench(setup);
    const crossing = await models().pin(
      tendy("builder-1"),
      BUILDER,
      onLadder("us-only"),
      PERSON,
    );
    expect(crossing.kind === "refused" && crossing.refusal.why).toBe(
      "The Accounts map us-only crosses the fence of the role builder: the card pi · key tag three: the program pi is outside its fence. Take the role off the map or change the card.",
    );
    const unknown = await models().pin(
      tendy("builder-1"),
      BUILDER,
      onLadder("nowhere"),
      PERSON,
    );
    expect(unknown.kind === "refused" && unknown.refusal.kind).toEqual({
      kind: "unknown",
      closest: ["main", "us-only"],
    });
  });

  test("a fence's refusals and crossings name each program as a person reads it, never by its kept name", async () => {
    const setup: Setup = {
      ...pinned(),
      shown: (program) => (program === PI ? "Pi" : "Claude Code"),
    };
    setup.fences.set(BUILDER, { ...ANYTHING, programs: [CLAUDE] });
    setup.fences.set(REVIEWER, {
      programs: [CLAUDE, PI],
      kinds: [{ program: CLAUDE, kinds: ["home"] }],
      denyProviders: [],
    });
    const { models } = await bench(setup);
    const builder = tendy("builder-1");
    const answers = [
      await models().pin(builder, BUILDER, onLadder("us-only"), PERSON),
      await models().pin(builder, BUILDER, picked(PI, null), PERSON),
      await models().pin(builder, REVIEWER, picked(CLAUDE, null), PERSON),
    ];
    expect(
      answers.map((one) => one.kind === "refused" && one.refusal.why),
    ).toEqual([
      "The Accounts map us-only crosses the fence of the role builder: the card Pi · key tag three: the program Pi is outside its fence. Take the role off the map or change the card.",
      "Picking Pi was refused: for the role builder, the program Pi is outside its fence.",
      "Picking Claude Code was refused: for the role reviewer, Claude Code on its own sign-in is outside its fence.",
    ]);
    expect(models().crossings(GARDEN)).toEqual([
      {
        role: BUILDER,
        ladder: LadderName.spelled("main"),
        why: "the card Pi · key tag two: the program Pi is outside its fence",
      },
    ]);
  });

  test("a pick outside the role's fence is refused in the fence's words, by program, by its own sign-in and by provider, and nothing is kept", async () => {
    const setup = pinned();
    setup.fences.set(BUILDER, {
      programs: [CLAUDE, PI],
      kinds: [{ program: CLAUDE, kinds: ["home"] }],
      denyProviders: ["acme"],
    });
    setup.fences.set(REVIEWER, { ...ANYTHING, programs: [CLAUDE] });
    const { models } = await bench(setup);
    const builder = tendy("builder-1");
    const answers = [
      await models().pin(builder, REVIEWER, picked(PI, null), PERSON),
      await models().pin(builder, BUILDER, picked(CLAUDE, null), PERSON),
      await models().pin(builder, BUILDER, picked(PI, "acme/large"), PERSON),
    ];
    expect(
      answers.map((one) =>
        one.kind === "refused" ? [one.refusal.kind, one.refusal.why] : one.kind,
      ),
    ).toEqual([
      [
        { kind: "denied" },
        "Picking pi was refused: for the role reviewer, the program pi is outside its fence.",
      ],
      [
        { kind: "denied" },
        "Picking claude-code was refused: for the role builder, claude-code on its own sign-in is outside its fence.",
      ],
      [
        { kind: "denied" },
        "Picking pi was refused: for the role builder, the provider acme is outside its fence.",
      ],
    ]);
    expect(models().pinned(builder)).toBeNull();
  });

  test("a pick of a program the garden does not list, one turned off, and one listed for another machine is refused in the words the program's entry gives", async () => {
    const setup = pinned();
    setup.refusing.set(PI, {
      kind: "refused",
      why: "the program pi is turned off: turn it on under Programs in the garden's settings",
    });
    setup.refusing.set(CLAUDE, {
      kind: "elsewhere",
      why: "the program claude-code is listed for devbox, not for the machine you sit at, where this Tendy runs",
    });
    const { models } = await bench(setup);
    const answers = [
      await models().pin(tendy("b"), BUILDER, picked(PI, null), PERSON),
      await models().pin(tendy("b"), BUILDER, picked(CLAUDE, null), PERSON),
    ];
    expect(
      answers.map((one) =>
        one.kind === "refused" ? [one.refusal.kind, one.refusal.why] : one.kind,
      ),
    ).toEqual([
      [
        { kind: "invalid" },
        "Picking pi was refused: the program pi is turned off: turn it on under Programs in the garden's settings.",
      ],
      [
        { kind: "invalid" },
        "Picking claude-code was refused: the program claude-code is listed for devbox, not for the machine you sit at, where this Tendy runs.",
      ],
    ]);
    expect(
      models().pickRefusal(
        GARDEN,
        BUILDER,
        { program: PI, credential: { kind: "own" }, model: null, effort: null },
        PERSON,
      )?.why,
    ).toBe(
      "Picking pi was refused: the program pi is turned off: turn it on under Programs in the garden's settings.",
    );
    expect(
      models().resolveSpawn(GARDEN, BUILDER, {
        on: picked(PI, null),
        by: PERSON,
      }),
    ).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "invalid" },
        why: "Picking pi was refused: the program pi is turned off: turn it on under Programs in the garden's settings.",
      },
    });
  });

  test("a pick on an account this machine has starts on that account; one naming an account it does not have is refused naming it, never run on the machine's own sign-in", async () => {
    const { models } = await bench(pinned());
    const onTwo: PinnedOn = {
      kind: "route",
      route: {
        program: PI,
        credential: { kind: "tag", name: "two" },
        model: null,
        effort: null,
      },
    };
    const onGone: PinnedOn = {
      kind: "route",
      route: {
        program: CLAUDE,
        credential: { kind: "home", name: "gone" },
        model: null,
        effort: null,
      },
    };
    expect(
      models().resolveSpawn(GARDEN, BUILDER, { on: onTwo, by: PERSON }),
    ).toEqual({ kind: "route", route: route(PI, tag("two"), null) });
    expect(
      models().resolveSpawn(GARDEN, BUILDER, { on: onGone, by: PERSON }),
    ).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "invalid" },
        why: "Picking claude-code with the account gone was refused: this machine has no claude-code account named gone: add it under Accounts and secrets in this machine's settings.",
      },
    });
    expect((await models().pin(tendy("b"), BUILDER, onGone, PERSON)).kind).toBe(
      "refused",
    );
  });

  test("a model or effort is not checked against what the program last said it offers: the program is the authority", async () => {
    const { models } = await bench(pinned());
    const pin = await models().pin(
      tendy("b"),
      BUILDER,
      {
        kind: "route",
        route: {
          program: PI,
          credential: { kind: "own" },
          model: ModelId.spelled("made-up"),
          effort: Effort.spelled("extreme"),
        },
      },
      PERSON,
    );
    expect(pin.kind).toBe("done");
  });

  test("unpinning goes back to the garden's ladder for the role; with no ladder serving it, unpinning is refused in words that say so and the pin stays", async () => {
    const setup = { ...pinned(), ladders: [ladder("us-only", [third], [])] };
    const { models } = await bench(setup);
    const builder = tendy("builder-1");
    await models().pin(builder, BUILDER, picked(PI, null), PERSON);
    const refused = await models().unpin(builder, BUILDER, PERSON);
    expect(
      refused.kind === "refused" && [refused.refusal.kind, refused.refusal.why],
    ).toEqual([
      { kind: "invalid" },
      "builder-1 stays pinned: no defaults in this garden serve the role builder, so unpinned it would have no route. Choose an account for the role under Model defaults first, or pick another route.",
    ]);
    expect(models().pinned(builder)?.on).toEqual(picked(PI, null));
  });

  test("pinning on a model routes across the pool's accounts in priority order and falls back when spent", async () => {
    const { models } = await bench(pinned());
    const builder = tendy("builder-1");
    const onSonnet: PinnedOn = {
      kind: "model",
      pool: null,
      model: ModelId.spelled("sonnet"),
      effort: null,
    };
    expect((await models().pin(builder, BUILDER, onSonnet, PERSON)).kind).toBe(
      "done",
    );
    expect(
      routeOf(
        models().resolveSpawn(GARDEN, BUILDER, { on: onSonnet, by: PERSON }),
      ),
    ).toEqual({
      ...first,
      model: ModelId.spelled("sonnet"),
      effort: null,
    });
    await models().mark(
      { program: first.program, credential: first.credential },
      spentAt("2026-01-05T11:00:00.000Z"),
    );
    expect(
      models().decide(
        builder,
        BUILDER,
        {
          route: { ...first, model: ModelId.spelled("sonnet"), effort: null },
          startedHere: true,
        },
        { kind: "refused", refusal: spentAt("2026-01-05T11:00:00.000Z") },
      ),
    ).toMatchObject({
      kind: "move",
      to: { ...second, model: ModelId.spelled("sonnet"), effort: null },
    });
  });

  test("a pin or an unpin moves a Tendy at once: it goes to the best free rung of what it is now pinned on, holds when all are spent, and stays when it is there already", async () => {
    const { models } = await bench(pinned());
    const builder = tendy("builder-1");
    await models().pin(builder, BUILDER, picked(PI, "sonnet"), PERSON);
    expect(
      models().decide(
        builder,
        BUILDER,
        { route: first, startedHere: true },
        { kind: "pinned" },
      ),
    ).toMatchObject({
      kind: "move",
      to: own(PI, "sonnet"),
      why: { kind: "pinned" },
    });
    expect(
      models().decide(
        builder,
        BUILDER,
        { route: own(PI, "sonnet"), startedHere: true },
        { kind: "pinned" },
      ),
    ).toEqual({ kind: "stay" });
    await models().unpin(builder, BUILDER, PERSON);
    expect(
      models().decide(
        builder,
        BUILDER,
        { route: own(PI, "sonnet"), startedHere: true },
        { kind: "pinned" },
      ),
    ).toMatchObject({ kind: "move", to: first, why: { kind: "pinned" } });
    await models().mark(
      { program: CLAUDE, credential: home("one") },
      spentAt("2026-01-05T11:00:00.000Z"),
    );
    await models().mark(
      { program: PI, credential: tag("two") },
      spentAt("2026-01-05T10:00:00.000Z"),
    );
    expect(
      models().decide(
        builder,
        BUILDER,
        { route: own(PI, "sonnet"), startedHere: true },
        { kind: "pinned" },
      ),
    ).toEqual({
      kind: "hold",
      until: { at: "2026-01-05T10:00:00.000Z", end: "known" },
    });
  });

  test("a pinned ladder skips an account already marked spent even if the Tendy is running on it", async () => {
    const { models } = await bench(pinned());
    const builder = tendy("builder-1");
    const on = onLadder("main");
    await models().mark(accountOf(first), spentAt(null));
    expect((await models().pin(builder, BUILDER, on, PERSON)).kind).toBe(
      "done",
    );
    const repin = (route: Route) =>
      models().decide(
        builder,
        BUILDER,
        { route, startedHere: true },
        { kind: "pinned" },
      );
    const move = { kind: "move", to: second, why: { kind: "pinned" } };
    expect([
      routeOf(models().resolveSpawn(GARDEN, BUILDER, { on, by: PERSON })),
      repin(first),
      repin(third),
      repin(second),
    ]).toMatchObject([second, move, move, { kind: "stay" }]);
    expect(
      routeOf(
        models().resolveSpawn(GARDEN, BUILDER, {
          on: { kind: "route", route: first },
          by: PERSON,
        }),
      ),
    ).toEqual(first);
  });

  test("a pin on another model or effort of the account a Tendy runs on moves it there at once, and a pin on the route it runs on keeps it", async () => {
    const { models } = await bench(pinned());
    const builder = tendy("builder-1");
    await models().pin(builder, BUILDER, picked(PI, "sonnet"), PERSON);
    expect(
      models().decide(
        builder,
        BUILDER,
        { route: own(PI, "opus"), startedHere: true },
        { kind: "pinned" },
      ),
    ).toMatchObject({
      kind: "move",
      to: own(PI, "sonnet"),
      why: { kind: "pinned" },
    });
    await models().pin(
      builder,
      BUILDER,
      {
        kind: "route",
        route: {
          program: PI,
          credential: { kind: "own" },
          model: ModelId.spelled("sonnet"),
          effort: Effort.spelled("high"),
        },
      },
      PERSON,
    );
    expect(
      models().decide(
        builder,
        BUILDER,
        { route: own(PI, "sonnet"), startedHere: true },
        { kind: "pinned" },
      ),
    ).toMatchObject({
      kind: "move",
      to: { ...own(PI, "sonnet"), effort: "high" },
      why: { kind: "pinned" },
    });
    expect(
      models().decide(
        builder,
        BUILDER,
        {
          route: { ...own(PI, "sonnet"), effort: Effort.spelled("high") },
          startedHere: true,
        },
        { kind: "pinned" },
      ),
    ).toEqual({ kind: "stay" });
  });

  test("pinnable lists only the ladders the role's fence lets a pin name", async () => {
    const setup = pinned();
    setup.fences.set(BUILDER, { ...ANYTHING, programs: [PI] });
    setup.ladders = [...setup.ladders, ladder("pi-only", [second], [])];
    const { models } = await bench(setup);
    expect(models().pinnable(GARDEN, BUILDER)).toEqual([
      LadderName.spelled("us-only"),
      LadderName.spelled("pi-only"),
    ]);
    expect(models().pinnable(GARDEN, REVIEWER)).toEqual([
      LadderName.spelled("main"),
      LadderName.spelled("us-only"),
      LadderName.spelled("pi-only"),
    ]);
  });

  test("no rung outside the role's fence is walked, even on a pinned ladder", async () => {
    const setup = {
      ...standard(),
      ladders: [ladder("main", [first, second, third], [BUILDER])],
    };
    setup.fences.set(BUILDER, { ...ANYTHING, denyProviders: ["acme"] });
    const { models } = await bench(setup);
    await models().mark(
      { program: CLAUDE, credential: home("one") },
      spentAt("2026-01-05T11:00:00.000Z"),
    );
    expect(
      models().decide(
        tendy("b"),
        BUILDER,
        { route: first, startedHere: true },
        { kind: "refused", refusal: spentAt(null) },
      ),
    ).toMatchObject({
      kind: "move",
      to: third,
      why: { kind: "left", refusal: spentAt(null) },
    });
  });

  test("crossings name every ladder that crosses the fence of a role it serves", async () => {
    const setup = standard();
    setup.fences.set(BUILDER, { ...ANYTHING, programs: [CLAUDE] });
    const { models } = await bench(setup);
    expect(models().crossings(GARDEN)).toEqual([
      {
        role: BUILDER,
        ladder: LadderName.spelled("main"),
        why: "the card pi · key tag two: the program pi is outside its fence",
      },
    ]);
  });
});

describe("retries", () => {
  test("ten Tendies spent on one credential with one reported reset wake spread over the jitter window", async () => {
    const { models } = await bench(standard());
    const reset = "2026-01-05T11:00:00.000Z";
    const decisions = [];
    for (let at = 0; at < 10; at += 1)
      decisions.push(
        await models().retry(tendy(`builder-${at}`), spentAt(reset), 0),
      );
    const wakes = decisions.map((decision) =>
      decision.kind === "at" ? Date.parse(decision.at) : Number.NaN,
    );
    expect(
      wakes.every(
        (wake) =>
          wake >= Date.parse(reset) && wake < Date.parse(reset) + JITTER_MS,
      ),
    ).toBe(true);
    expect(new Set(wakes).size).toBe(10);
  });

  test("a spend-limit failure is never retried, and the last retry decision says why after a restart", async () => {
    const { models, restart } = await bench(standard());
    expect(
      await models().retry(tendy("builder-1"), { kind: "spend-limit" }, 0),
    ).toEqual({
      kind: "never",
      why: "a credit or spend limit never frees by itself",
    });
    await restart();
    expect(models().lastRetry(tendy("builder-1"))).toEqual({
      at: "2026-01-05T09:00:00.000Z",
      refusal: { kind: "spend-limit" },
      retried: 0,
      decision: {
        kind: "never",
        why: "a credit or spend limit never frees by itself",
      },
    });
  });
});

describe("the landing record", () => {
  test("says where a Tendy went, why and until when, and clears once it is back as asked", async () => {
    const { models } = await bench(standard());
    const builder = tendy("builder-1");
    expect(models().land(builder, first)).toEqual({
      requested: { program: CLAUDE, model: ModelId.spelled("big") },
      landed: { program: CLAUDE, model: ModelId.spelled("big") },
      reason: "asAsked",
      until: { kind: "checking" },
    });
    await models().mark(
      { program: CLAUDE, credential: home("one") },
      spentAt("2026-01-05T11:00:00.000Z"),
    );
    await models().moved(
      builder,
      first,
      second,
      { kind: "left", refusal: spentAt("2026-01-05T11:00:00.000Z") },
      null,
    );
    expect(models().land(builder, second)).toEqual({
      requested: { program: CLAUDE, model: ModelId.spelled("big") },
      landed: { program: PI, model: ModelId.spelled("acme/large") },
      reason: "budgetSpent",
      until: { kind: "at", at: "2026-01-05T11:00:00.000Z" },
    });
    await models().moved(builder, second, third, { kind: "freed" }, null);
    expect(models().land(builder, third).requested).toEqual({
      program: CLAUDE,
      model: ModelId.spelled("big"),
    });
    await models().moved(builder, third, first, { kind: "freed" }, null);
    expect(models().land(builder, first).reason).toBe("asAsked");
  });

  test("a route that names no model lands as the program's own choice, kept as null on disk and read back after a restart", async () => {
    const { models, restart } = await bench(standard());
    const builder = tendy("builder-1");
    const own = { ...first, model: null };
    const elsewhere = { ...second, model: null };
    expect(models().land(builder, own)).toEqual({
      requested: { program: CLAUDE, model: null },
      landed: { program: CLAUDE, model: null },
      reason: "asAsked",
      until: { kind: "checking" },
    });
    await models().moved(
      builder,
      own,
      elsewhere,
      { kind: "left", refusal: { kind: "rate-limited", resets: null } },
      null,
    );
    await restart();
    expect([
      models().land(builder, elsewhere).requested,
      models().land(builder, elsewhere).landed,
    ]).toEqual([
      { program: CLAUDE, model: null },
      { program: PI, model: null },
    ]);
  });

  test("a signed-out move waits on a sign-in", async () => {
    const { models } = await bench(standard());
    await models().mark(
      { program: CLAUDE, credential: home("one") },
      { kind: "signed-out" },
    );
    await models().moved(
      tendy("builder-1"),
      first,
      second,
      { kind: "left", refusal: { kind: "signed-out" } },
      null,
    );
    expect(models().land(tendy("builder-1"), second).until).toEqual({
      kind: "signIn",
      account: "one",
    });
  });
});

describe("the spent limit a Tendy's conversation shows", () => {
  const ONE = { program: CLAUDE, credential: home("one") };
  const spentWhy: ModelRefusal = {
    kind: "spent",
    window: WindowName.spelled("five_hour"),
    resets: "2026-01-05T11:00:00.000Z",
    reason: "out of extra usage",
  };

  test("is none before an account of its refused it", async () => {
    const { models } = await bench(standard());
    expect(models().limit(tendy("builder-1"), first)).toBeNull();
  });

  test("names the account, the limit's kind, when it frees and the program's reason, and is held while the Tendy stays on that account", async () => {
    const { models } = await bench(standard());
    await models().mark(ONE, spentWhy);
    models().refusedOn(tendy("builder-1"), ONE, spentWhy);
    expect([
      models().limit(tendy("builder-1"), first),
      models().limit(tendy("builder-2"), first),
    ]).toEqual([
      {
        kind: "spent",
        account: "one",
        limit: "five-hour window",
        frees: "2026-01-05T11:00:00.000Z",
        reason: "out of extra usage",
        then: {
          kind: "held",
          until: { kind: "at", at: "2026-01-05T11:00:00.000Z" },
        },
      },
      null,
    ]);
  });

  test("says where the Tendy moved once it runs on another account, by the model's label, or by the short name the composer shows when its program lists none", async () => {
    const movedTo = async (setup: Setup) => {
      const { models } = await bench(setup);
      await models().mark(ONE, spentAt("2026-01-05T11:00:00.000Z"));
      models().refusedOn(
        tendy("builder-1"),
        ONE,
        spentAt("2026-01-05T11:00:00.000Z"),
      );
      return models().limit(tendy("builder-1"), second);
    };
    const large = {
      id: ModelId.spelled("acme/large"),
      name: "Acme Large",
      efforts: [],
      defaultEffort: null,
      preferred: true,
      ...UNSAID,
    };
    expect(await movedTo(standard())).toEqual({
      kind: "spent",
      account: "one",
      limit: "five-hour window",
      frees: "2026-01-05T11:00:00.000Z",
      reason: null,
      then: { kind: "moved", to: "pi large" },
    });
    expect(
      await movedTo({
        ...standard(),
        listings: [{ program: PI, models: [large] }],
      }),
    ).toEqual({
      kind: "spent",
      account: "one",
      limit: "five-hour window",
      frees: "2026-01-05T11:00:00.000Z",
      reason: null,
      then: { kind: "moved", to: "pi Acme Large" },
    });
  });

  test("a later mark never borrows a weekly reason from an earlier refusal", async () => {
    const { models } = await bench(standard());
    const id = tendy("builder-1");
    const old = {
      ...spentWhy,
      reason: "You've hit your weekly limit",
      window: WindowName.spelled("usage"),
    };
    await models().mark(ONE, old);
    models().refusedOn(id, ONE, old);
    await models().mark(ONE, { ...old, reason: "Usage exhausted" });
    expect(models().limit(id, first)).toMatchObject({
      limit: "usage limit",
      reason: "Usage exhausted",
    });
  });

  test("a limit whose end Tend guessed frees at no time and is held with no end known", async () => {
    const { models } = await bench(standard());
    const one = { program: CLAUDE, credential: home("one") };
    await models().mark(one, spentAt(null));
    models().refusedOn(tendy("builder-1"), one, spentAt(null));
    expect([
      models().limit(tendy("builder-1"), first),
      models().land(tendy("builder-1"), first).until,
    ]).toMatchObject([
      { frees: null, then: { kind: "held", until: { kind: "checking" } } },
      { kind: "checking" },
    ]);
  });

  test("a limit with no known end frees at no time and is held with no end known, and an own sign-in is named by its program", async () => {
    const { models } = await bench(standard());
    const own = { program: CLAUDE, credential: { kind: "own" } as Credential };
    const spend: ModelRefusal = { kind: "spend-limit" };
    await models().mark(own, spend);
    models().refusedOn(tendy("builder-1"), own, spend);
    expect(
      models().limit(tendy("builder-1"), {
        ...first,
        credential: { kind: "own" },
      }),
    ).toEqual({
      kind: "spent",
      account: "claude-code",
      limit: "spend-limit limit",
      frees: null,
      reason: null,
      then: { kind: "held", until: { kind: "checking" } },
    });
  });

  test("is gone once the account frees, for a refusal that leaves no mark, for a sign-out, and when the Tendy is forgotten", async () => {
    const { models, fake } = await bench(standard());
    const shown = (refusal: ModelRefusal, name: string) => {
      models().refusedOn(tendy(name), ONE, refusal);
      return models().limit(tendy(name), first);
    };
    await models().mark(ONE, { kind: "signed-out" });
    const signedOut = shown({ kind: "signed-out" }, "builder-1");
    const overloaded = shown({ kind: "overloaded" }, "builder-2");
    await models().mark(ONE, spentAt("2026-01-05T11:00:00.000Z"));
    models().refusedOn(
      tendy("builder-3"),
      ONE,
      spentAt("2026-01-05T11:00:00.000Z"),
    );
    await models().forget(tendy("builder-3"));
    const forgotten = models().limit(tendy("builder-3"), first);
    models().refusedOn(
      tendy("builder-4"),
      ONE,
      spentAt("2026-01-05T11:00:00.000Z"),
    );
    const before = models().limit(tendy("builder-4"), first)?.kind;
    fake.clock.advance(
      Date.parse("2026-01-05T11:00:00.000Z") - fake.clock.now(),
    );
    expect([
      signedOut,
      overloaded,
      forgotten,
      before,
      models().limit(tendy("builder-4"), first),
    ]).toEqual([null, null, null, "spent", null]);
  });
});

describe("the fallback steps a Tendy's route press shows", () => {
  test("are its map's accounts in order: the one it runs on now, one spent until the time it frees or with no time when none is known, one free, and one that runs on another machine", async () => {
    const setup = {
      ...standard(),
      ladders: [
        ladder(
          "main",
          [first, second, third, route(CLAUDE, home("away"), "big")],
          [BUILDER],
        ),
      ],
      credentials: setupOf(home("one"), tag("two"), tag("three"), home("away")),
    };
    setup.refusing.set(CLAUDE, {
      kind: "elsewhere",
      why: "the program claude-code is listed for devbox",
    });
    const { models, fake } = await bench(setup);
    const account = { program: PI, credential: tag("three") };
    const reset = "2026-01-05T14:00:00.000Z";
    await models().mark(account, spentAt(reset));
    await models().mark(account, spentAt(null));
    const steps = models().steps(tendy("builder-1"), BUILDER, second);
    fake.clock.advance(Date.parse(reset) - fake.clock.now());
    await models().mark(account, spentAt(null));
    const unknown = models().steps(tendy("builder-1"), BUILDER, second);
    expect([steps, unknown.map((one) => [one.state, one.frees])]).toEqual([
      [
        { route: second, state: "now", frees: null },
        { route: third, state: "spent", frees: "2026-01-05T14:00:00.000Z" },
        {
          route: {
            program: CLAUDE,
            credential: home("one"),
            model: null,
            effort: null,
          },
          state: "elsewhere",
          frees: null,
        },
        {
          route: {
            program: CLAUDE,
            credential: home("away"),
            model: null,
            effort: null,
          },
          state: "elsewhere",
          frees: null,
        },
      ],
      [
        ["now", null],
        ["spent", null],
        ["elsewhere", null],
        ["elsewhere", null],
      ],
    ]);
  });

  test.each(["an old list", "a new one"])(
    "in %s, an account that runs on another machine follows those that run here, and says so",
    async (shape) => {
      const setup = standard();
      setup.refusing.set(CLAUDE, {
        kind: "elsewhere",
        why: "the program claude-code is listed for devbox",
      });
      if (shape === "a new one") {
        setup.pools = poolsOfKept(itemsIn(setup));
        setup.ladders = [];
      }
      const { models } = await bench(setup);
      expect(
        models()
          .steps(tendy("builder-1"), BUILDER, second)
          .map((one) => [accountOf(one.route), one.state]),
      ).toEqual([
        [accountOf(second), "now"],
        [accountOf(third), "free"],
        [accountOf(first), "elsewhere"],
      ]);
    },
  );

  test("in a new list, an account of a program that is turned off is not said to run on another machine", async () => {
    const setup = standard();
    setup.pools = poolsOfKept(itemsIn(setup));
    setup.ladders = [];
    setup.refusing.set(CLAUDE, { kind: "refused", why: "it is turned off" });
    const { models } = await bench(setup);
    expect(
      models()
        .steps(tendy("builder-1"), BUILDER, second)
        .map((one) => one.state),
    ).toEqual(["now", "free"]);
  });

  test("an account a list names twice, for two models, is one step", async () => {
    const { models } = await bench({
      ...standard(),
      ladders: [
        ladder(
          "main",
          [second, route(PI, tag("two"), "acme/small"), third],
          [BUILDER],
        ),
      ],
    });
    expect(
      models()
        .steps(tendy("builder-1"), BUILDER, second)
        .map((one) => one.state),
    ).toEqual(["now", "free"]);
  });

  test("a route it runs on that its map does not reach leads the steps, and the map's free accounts follow it", async () => {
    const { models } = await bench(standard());
    const away = route(CLAUDE, home("five"), "big");
    expect(
      models()
        .steps(tendy("builder-1"), BUILDER, away)
        .map((one) => [one.route, one.state]),
    ).toEqual([
      [away, "now"],
      [first, "free"],
      [second, "free"],
      [third, "free"],
    ]);
  });
});

describe("forget", () => {
  test("drops a Tendy's pin, last retry decision and landing, on disk as in memory", async () => {
    const setup = {
      ...standard(),
      ladders: [
        ladder("main", [first, second], [BUILDER]),
        ladder("us-only", [third], []),
      ],
    };
    const { models, restart, writer } = await bench(setup);
    const builder = tendy("builder-1");
    const other = tendy("builder-2");
    await models().pin(
      builder,
      BUILDER,
      { kind: "ladder", ladder: LadderName.spelled("us-only") },
      PERSON,
    );
    await models().pin(
      other,
      BUILDER,
      { kind: "ladder", ladder: LadderName.spelled("us-only") },
      PERSON,
    );
    await models().retry(builder, { kind: "overloaded" }, 0);
    await models().moved(
      builder,
      first,
      second,
      { kind: "left", refusal: { kind: "overloaded" } },
      null,
    );
    const keys = writer().doc().keys().length;
    await models().forget(builder);
    expect(writer().doc().keys().length).toBe(keys - 1);
    await restart();
    expect(models().pinned(builder)).toBeNull();
    expect(models().lastRetry(builder)).toBeNull();
    expect(models().land(builder, first).reason).toBe("asAsked");
    expect(models().pinned(other)?.on).toEqual({
      kind: "ladder",
      ladder: LadderName.spelled("us-only"),
    });
  });
});

test("a Tendy's model-only choice keeps the account order and a temporary choice restores the previous one", async () => {
  const { models, restart } = await bench(standard());
  const id = tendy("builder-1");
  const on = {
    kind: "order",
    accounts: null,
    models: [{ model: ModelId.spelled("big"), effort: null }],
  } as const;
  expect((await models().pin(id, BUILDER, on, PERSON)).kind).toBe("done");
  await restart();
  const picks = models().pinned(id);
  expect(picks?.on).toEqual(on);
  expect(routeOf(models().resolveSpawn(GARDEN, BUILDER, picks))).toEqual(first);
  const limited = models().decide(
    id,
    BUILDER,
    { route: first, startedHere: true },
    { kind: "refused", refusal: spentAt(null) },
  );
  expect(limited).toMatchObject({
    kind: "move",
    to: { program: PI, credential: tag("two"), model: "big" },
  });
  const next = {
    kind: "order",
    accounts: [{ program: PI, credential: tag("two") }],
    models: [{ model: ModelId.spelled("acme/large"), effort: null }],
  } as const;
  expect((await models().forTurn(id, BUILDER, next, PERSON)).kind).toBe("done");
  expect(models().pinned(id)?.on).toEqual(next);
  await models().finishTurn(id);
  expect(models().pinned(id)).toEqual(picks);
});

test("role model choices use the accounts inherited from older garden settings", async () => {
  const { models } = await bench({
    ...standard(),
    pools: [
      {
        kind: "fallbacks",
        name: LadderName.spelled("Writer"),
        applies: { kind: "roles", roles: [BUILDER] },
        accounts: [],
        models: [
          {
            target: { kind: "model", model: ModelId.spelled("selected") },
            effort: null,
          },
        ],
      },
    ],
  });
  expect(routeOf(models().resolveSpawn(GARDEN, BUILDER, null))).toEqual({
    ...first,
    model: ModelId.spelled("selected"),
  });
});

test("a disabled program cannot win against an enabled account in the picker or at launch", async () => {
  const settings = standard();
  settings.pools = poolsOfKept(itemsIn(settings));
  settings.ladders = [];
  settings.refusing.set(CLAUDE, { kind: "refused", why: "Turned off" });
  const { models } = await bench(settings);
  const options = models().options(GARDEN, null, BUILDER, {
    banned: [],
    maps: [],
    ladders: [],
    entries: [CLAUDE, PI].map((name) => ({
      name,
      kind: "pi",
      shown: name,
      on: name === PI,
      models: null,
      accounts: [],
    })),
  });
  expect(options.available[0]?.reason).toBe("Turned off");
  expect(options.next?.program).toBe(PI);
  expect(routeOf(models().resolveSpawn(GARDEN, BUILDER, null)).program).toBe(
    PI,
  );
});

test("an eligible Gardener choice can skip an unavailable backup program", async () => {
  const settings = standard();
  settings.pools = poolsOfKept(itemsIn(settings));
  settings.ladders = [];
  settings.refusing.set(CLAUDE, { kind: "refused", why: "Turned off" });
  const { models } = await bench(settings);
  const id = tendy("builder-1");
  const catalog = {
    banned: [],
    maps: [],
    ladders: [],
    entries: [CLAUDE, PI].map((name) => ({
      name,
      kind: "pi",
      shown: name,
      on: name === PI,
      models: null,
      accounts: name === PI ? [tag("two"), tag("three")] : [home("one")],
    })),
  };
  const v = {
    ...models().options(GARDEN, id, BUILDER, catalog),
    catalog,
    current: null,
    machine: "local",
    custom: false,
    temporary: false,
    issue: null,
  };
  expect(v.next?.program).toBe(PI);
  const chosen = selection(
    {
      kind: "select",
      duration: "turn",
      program: PI,
      account: "three",
      effort: null,
      model: null,
    },
    v,
  );
  expect(chosen).not.toBeNull();
  const saved = await models().forTurn(id, BUILDER, chosen!, PERSON);
  expect(saved).toMatchObject({ kind: "done" });
  expect(
    routeOf(models().resolveSpawn(GARDEN, BUILDER, models().pinned(id)))
      .credential,
  ).toEqual(tag("three"));
});

test("promoting a model at high effort retains its low-effort fallback", async () => {
  const settings = standard(),
    id = tendy("builder-1");
  settings.pools = poolsOfKept(itemsIn(settings));
  settings.ladders = [];
  const { models } = await bench(settings);
  const catalog = {
    banned: [],
    maps: [],
    ladders: [],
    entries: [CLAUDE, PI].map((name) => ({
      name,
      kind: "pi",
      shown: name,
      on: true,
      models: null,
      accounts: name === PI ? [tag("two"), tag("three")] : [home("one")],
    })),
  };
  const v = {
    ...models().options(GARDEN, id, BUILDER, catalog),
    catalog,
    current: null,
    machine: "local",
    custom: false,
    temporary: false,
    issue: null,
  };
  const foo = ModelId.spelled("foo"),
    bar = ModelId.spelled("bar");
  const order = {
    accounts: v.order.accounts,
    models: [
      { model: bar, effort: null },
      { model: foo, effort: Effort.spelled("high") },
      { model: foo, effort: Effort.spelled("low") },
    ],
  };
  const chosen = selection(
    {
      kind: "select",
      duration: "turn",
      program: null,
      account: null,
      effort: null,
      model: foo,
    },
    { ...v, order, inherited: order },
  );
  if (chosen?.kind !== "order") throw new Error("Expected the saved order");
  expect(chosen?.models?.map((x) => x.effort)).toEqual([
    Effort.spelled("high"),
    null,
    Effort.spelled("low"),
  ]);
});

for (const why of ["content-refused", "rate-limited"] as const)
  test("a late " + why + " move cannot override a newer pick", async () => {
    const settings = standard();
    settings.pools = poolsOfKept(itemsIn(settings));
    settings.ladders = [];
    const { models } = await bench(settings);
    const id = tendy("builder-1");
    const order = (names: string[]) => ({
      kind: "order" as const,
      accounts: null,
      models: names.map((name) => ({
        model: ModelId.spelled(name),
        effort: null,
      })),
    });
    const first = order(["a", "b"]),
      replacement = order(["c", "a", "b"]);
    expect((await models().pin(id, BUILDER, first, PERSON)).kind).toBe("done");
    const route = routeOf(
      models().resolveSpawn(GARDEN, BUILDER, models().pinned(id)),
    );
    const refusal: ModelRefusal =
      why === "content-refused" ? { kind: why } : { kind: why, resets: null };
    const picked = models().pinned(id);
    const move = models().decide(
      id,
      BUILDER,
      { route, startedHere: true },
      { kind: "refused", refusal },
    );
    expect(move.kind).toBe("move");
    if (move.kind !== "move") throw Error("no move");
    expect((await models().pin(id, BUILDER, replacement, PERSON)).kind).toBe(
      "done",
    );
    await models().moved(id, route, move.to, move.why, move.wanted, picked);
    expect(
      models().decide(
        id,
        BUILDER,
        { route: move.to, startedHere: false },
        { kind: "pinned" },
      ),
    ).toMatchObject({ kind: "move", to: { model: "c" } });
  });

describe("a linked machine can start the previous daemon after an order was saved", () => {
  const id = tendy("t-rolling");
  const key = partKey(["models", "tendies", id]);
  const extra = partKey(["models", "tendies", id, "choices"]);
  const firstOrder = {
    kind: "order",
    accounts: [accountOf(first)],
    models: [{ model: first.model, effort: null }],
  } as const;
  const nextOrder = {
    kind: "order",
    accounts: [accountOf(second)],
    models: [{ model: second.model, effort: null }],
  } as const;
  const oldRow = (route: Route | null, at = "2026-01-05T09:00:00.000Z") => ({
    pin:
      route === null
        ? null
        : {
            on: { kind: "route" as const, route },
            by: PERSON,
            at,
          },
    retry: null,
    over: null,
    landing: null,
    warnedOff: null,
    wanted: null,
  });
  test("old rows stay readable, a one-turn choice never becomes permanent, and restart keeps the entire order", async () => {
    const { models, writer, restart } = await bench(standard());
    const stored = () => writer().doc().part(key);
    await models().pin(id, BUILDER, { kind: "route", route: first }, PERSON);
    expect(stored()).toEqual(oldRow(first));
    expect(writer().doc().part(extra)).toBeNull();
    await models().pin(id, BUILDER, firstOrder, PERSON);
    expect(stored()).toEqual(oldRow(first));
    await models().forTurn(id, BUILDER, nextOrder, PERSON);
    expect(stored()).toEqual(oldRow(first));
    await restart();
    expect(models().temporary(id)).toBe(true);
    expect(models().pinned(id)?.on).toEqual(nextOrder);
    await models().finishTurn(id);
    expect(models().pinned(id)?.on).toEqual(firstOrder);
    await models().layOver(id, BUILDER, nextOrder, PERSON);
    expect(stored()).toEqual({
      ...oldRow(second),
      over: { pin: oldRow(first).pin },
    });
    await restart();
    await models().takeOff(id, BUILDER, PERSON);
    expect(models().pinned(id)?.on).toEqual(firstOrder);
    await models().forget(id);
    expect([stored(), writer().doc().part(extra)]).toEqual([null, null]);
  });
  test.each([
    ["a replaced route", oldRow(third)],
    [
      "reselecting the same route later",
      oldRow(first, "2026-01-05T09:10:00.000Z"),
    ],
    ["an unpin", oldRow(null)],
    ["forgetting", null],
  ] as const)("a previous daemon's edit wins after %s", async (_what, row) => {
    const { models, writer, restart } = await bench(standard());
    await models().pin(id, BUILDER, firstOrder, PERSON);
    await models().forTurn(id, BUILDER, nextOrder, PERSON);
    expect(writer().doc().part(extra)).not.toBeNull();
    await writer().commit(() => new Map([[key, row]]));
    await restart();
    expect(models().temporary(id)).toBe(false);
    expect(models().pinned(id)).toEqual(row?.pin ?? null);
    await models().startedAnew(id);
    expect(writer().doc().part(extra)).toBeNull();
  });
});

describe("the nearest garden's model defaults win, whichever shape each garden keeps them in", () => {
  const OWN = { kind: "own" } as const;
  type Applies = Pool["applies"];
  const EVERYTHING: Applies = { kind: "everything" };
  const FOR_BUILDER: Applies = { kind: "roles", roles: [BUILDER] };
  const accountsMap = (
    name: string,
    program: ProgramName,
    applies: Applies,
  ): Json => ({
    kind: "accounts",
    name,
    applies: applies as unknown as Json,
    start: "a",
    cards: [
      {
        id: "a",
        program,
        credential: OWN,
        serves: ["big", "small"].map((model) => ({ kind: "model", model })),
        restore: true,
        at: { x: 0, y: 0 },
      },
    ],
    lines: [],
  });
  const modelsMap = (name: string, model: string, applies: Applies): Json => ({
    kind: "models",
    name,
    applies: applies as unknown as Json,
    start: "m",
    cards: [
      {
        id: "m",
        target: { kind: "model", model },
        effort: null,
        at: { x: 0, y: 0 },
      },
    ],
    lines: [],
  });
  const pool = (
    name: string,
    program: ProgramName | null,
    model: string | null,
    applies: Applies,
  ): Json => ({
    kind: "fallbacks",
    name,
    applies: applies as unknown as Json,
    accounts: program === null ? [] : [{ program, credential: OWN }],
    models:
      model === null
        ? []
        : [{ target: { kind: "model", model }, effort: null }],
  });
  const old = (
    name: string,
    program: ProgramName,
    model: string,
    applies: Applies,
  ): readonly Json[] => [
    accountsMap(name, program, applies),
    modelsMap(name, model, applies),
  ];
  const fresh = (
    name: string,
    program: ProgramName,
    model: string,
    applies: Applies,
  ): readonly Json[] => [pool(name, program, model, applies)];
  const SHAPES = { "an old list": old, "a new one": fresh };

  const over = async (...gardens: readonly (readonly Json[])[]) =>
    (await bench(standard(), { defaults: () => gardens.flat() })).models();
  const banning = async (bans: readonly ModelBan[], ...kept: readonly Json[]) =>
    (
      await bench(standard(), { defaults: () => kept, bans: () => bans })
    ).models();
  const startOf = (choices: Models, role: RoleId) => {
    const spawn = choices.resolveSpawn(GARDEN, role, null);
    return spawn.kind === "refused"
      ? spawn.refusal.why
      : `${spawn.route.program} ${spawn.route.model}`;
  };

  test.each(
    Object.entries(SHAPES).flatMap(([garden, near]) =>
      Object.entries(SHAPES).flatMap(([above, far]) =>
        (["Garden", "Standard"] as const).flatMap((name) =>
          (
            [
              ["everything", EVERYTHING],
              ["the Builder", FOR_BUILDER],
            ] as const
          ).map(
            ([reach, applies]) =>
              [garden, above, name, reach, near, far, applies] as const,
          ),
        ),
      ),
    ),
  )(
    "%s in the garden under %s in Home, the garden's named %s and applying to %s",
    async (_garden, _above, name, _reach, near, far, applies) => {
      const choices = await over(
        near(name, CLAUDE, "big", applies),
        far("Standard", PI, "small", applies),
      );
      expect([
        choices.startsOn(GARDEN, BUILDER),
        choices.serving(GARDEN, BUILDER),
        startOf(choices, BUILDER),
      ]).toEqual([
        { kind: "runs", map: LadderName.spelled(name), program: CLAUDE },
        LadderName.spelled(name),
        "claude-code big",
      ]);
    },
  );

  test("an older accounts list with no models list starts the first model it serves that is not banned, and says every one is banned only when all are", async () => {
    const ban = (model: string): ModelBan => ({ model, on: EVERYWHERE_BAN });
    const alone = accountsMap("Main", CLAUDE, EVERYTHING);
    const starts = async (...bans: readonly ModelBan[]) =>
      startOf(await banning(bans, alone), BUILDER).split(" To start")[0];
    expect([
      await starts(),
      await starts(ban("big")),
      await starts(ban("small")),
      await starts(ban("big"), ban("small")),
    ]).toEqual([
      "claude-code big",
      "claude-code small",
      "claude-code big",
      "Every model Main runs the role builder on here is banned: change Banned models, or the choices under Model defaults, in Settings.",
    ]);
  });

  test("the bans a role leaves behind are told by the model a start would take, also from an older accounts list with no models list", async () => {
    const shared = old("Shared", PI, "big", EVERYTHING);
    const mine = accountsMap("Mine", CLAUDE, FOR_BUILDER);
    const onSet = (model: string, set: string): ModelBan => ({
      model,
      on: { kind: "pool", pool: LadderName.spelled(set) },
    });
    const left = async (...bans: readonly ModelBan[]) => {
      const next = [mine, ...shared.slice(0, 1)];
      const choices = await banning(bans, ...next);
      return [
        startOf(choices, BUILDER),
        choices
          .bansLeft(GARDEN, BUILDER, shared, next)
          .map(({ set, model }) => `${model} on ${set}`),
      ];
    };
    expect([
      await left(onSet("big", "Shared")),
      await left(onSet("big", "Shared"), onSet("big", "Mine")),
    ]).toEqual([
      ["claude-code big", ["big on Shared"]],
      ["claude-code small", []],
    ]);
  });

  test("a new list that does not read leaves a garden on its older lists, on the accounts each says serve its models", async () => {
    const [accounts, models] = old("Main", CLAUDE, "unserved", EVERYTHING);
    const unread = {
      ...(pool("Later", PI, "big", FOR_BUILDER) as object),
      accounts: "none",
    };
    const alone = await over([accounts!, models!]);
    const beside = await over([unread, accounts!, models!]);
    expect(startOf(beside, BUILDER)).toBe(startOf(alone, BUILDER));
    expect(startOf(beside, BUILDER)).toContain("serves unserved");
  });

  test("two halves of an older list with the longest name a list may have still read where they serve different roles", async () => {
    const name = "m".repeat(128);
    const choices = await over(
      [modelsMap(name, "big", FOR_BUILDER)],
      [
        accountsMap(name, CLAUDE, EVERYTHING),
        pool("Reviews", PI, null, { kind: "roles", roles: [REVIEWER] }),
      ],
    );
    expect(startOf(choices, BUILDER)).toBe("claude-code big");
  });

  test("a Tendy put on an older list by name runs that list's models, also where they serve another role", async () => {
    const choices = await over([
      accountsMap("Main", CLAUDE, EVERYTHING),
      modelsMap("Main", "small", FOR_BUILDER),
      pool("Other", null, "big", { kind: "roles", roles: [REVIEWER] }),
    ]);
    expect(
      routeOf(
        choices.resolveSpawn(GARDEN, REVIEWER, {
          on: { kind: "ladder", ladder: LadderName.spelled("Main") },
          by: PERSON,
        }),
      ),
    ).toEqual(route(CLAUDE, OWN, "small"));
  });

  const REVIEWS = pool("Reviews", PI, null, {
    kind: "roles",
    roles: [REVIEWER],
  });
  test.each<readonly [string, readonly (readonly Json[])[], RoleId, string]>([
    [
      "models kept in the garden run on the accounts kept in Home",
      [
        [modelsMap("Main", "big", EVERYTHING)],
        [accountsMap("Main", CLAUDE, EVERYTHING), REVIEWS],
      ],
      BUILDER,
      "claude-code big",
    ],
    [
      "accounts kept in the garden run the models kept in Home",
      [
        [accountsMap("Main", CLAUDE, EVERYTHING)],
        [modelsMap("Main", "big", EVERYTHING), REVIEWS],
      ],
      BUILDER,
      "claude-code big",
    ],
    [
      "the garden's models leave the accounts of a new list of the same name in Home",
      [
        [modelsMap("Main", "big", EVERYTHING)],
        [pool("Main", CLAUDE, "small", EVERYTHING)],
      ],
      BUILDER,
      "claude-code big",
    ],
    [
      "a new list with models alone leaves the accounts of an older one of its name in Home",
      [
        [pool("Main", null, "big", EVERYTHING)],
        [accountsMap("Main", CLAUDE, EVERYTHING)],
      ],
      BUILDER,
      "claude-code big",
    ],
    [
      "a new list with models alone leaves the accounts of a new one of its name in Home",
      [
        [pool("Main", null, "big", EVERYTHING)],
        [pool("Main", CLAUDE, "small", EVERYTHING)],
      ],
      BUILDER,
      "claude-code big",
    ],
    [
      "accounts in the garden hide those of their name in the garden above, also for a role they do not serve",
      [
        [pool("Main", PI, null, FOR_BUILDER)],
        [pool("Main", PI, "small", EVERYTHING)],
        [pool("Other", CLAUDE, null, EVERYTHING)],
      ],
      REVIEWER,
      "claude-code small",
    ],
    [
      "accounts of a garden between win over Home's of the same name as the garden's models",
      [
        [modelsMap("Main", "big", EVERYTHING)],
        [pool("Between", CLAUDE, null, EVERYTHING)],
        [accountsMap("Main", PI, EVERYTHING)],
      ],
      BUILDER,
      "claude-code big",
    ],
    [
      "models of a garden between win over Home's of the same name as the garden's accounts",
      [
        [accountsMap("Main", CLAUDE, EVERYTHING)],
        [pool("Between", null, "big", EVERYTHING)],
        [modelsMap("Main", "small", EVERYTHING)],
      ],
      BUILDER,
      "claude-code big",
    ],
    [
      "models limited to a role stay limited to it beside accounts for every role",
      [
        [modelsMap("Main", "big", FOR_BUILDER)],
        [
          accountsMap("Main", CLAUDE, EVERYTHING),
          pool("Fixing", PI, null, {
            kind: "roles",
            roles: [RoleId.spelled("fixer")],
          }),
        ],
      ],
      REVIEWER,
      "claude-code null",
    ],
    [
      "accounts limited to a role stay limited to it beside models for every role",
      [
        [accountsMap("Main", PI, FOR_BUILDER)],
        [
          modelsMap("Main", "big", EVERYTHING),
          pool("Standard", CLAUDE, null, EVERYTHING),
        ],
      ],
      REVIEWER,
      "claude-code big",
    ],
  ])("%s", async (_what, gardens, role, starts) => {
    expect(startOf(await over(...gardens), role)).toBe(starts);
  });
});

describe("a ban holds wherever a start chooses its model, whichever form the model defaults are kept in", () => {
  const named = (name: string) => ModelId.spelled(name);
  const twoModels = () => [
    ladder(
      "main",
      [route(PI, tag("two"), "big"), route(PI, tag("two"), "small")],
      [BUILDER],
    ),
  ];
  const everywhere = { model: "big", on: EVERYWHERE_BAN };
  const onSet = (set: string): ModelBan => ({
    model: "big",
    on: { kind: "pool", pool: LadderName.spelled(set) },
  });
  const under = async (shape: string, bans: readonly ModelBan[]) => {
    const setup: Setup = { ...standard(), ladders: twoModels() };
    if (shape === "a new list") {
      setup.pools = poolsOfKept(itemsIn(setup));
      setup.ladders = [];
    }
    return bench(setup, { bans: () => bans });
  };

  test.each(
    ["an old list", "a new list"].flatMap((shape) =>
      (
        [
          ["everywhere", everywhere, "small"],
          ["on its list", onSet("main"), "small"],
          ["on another list", onSet("other"), "big"],
          [
            "on its program",
            { model: "big", on: { kind: "program", program: PI } },
            "small",
          ],
        ] as const
      ).map(([where, ban, runs]) => [shape, where, ban, runs] as const),
    ),
  )(
    "in %s, with its first model banned %s",
    async (shape, _where, ban, runs) => {
      const { models } = await under(shape, [ban]);
      expect(routeOf(models().resolveSpawn(GARDEN, BUILDER, null)).model).toBe(
        named(runs),
      );
    },
  );

  test("in either form, a list with every model banned starts nothing and says so, until the ban is lifted", async () => {
    const said = await Promise.all(
      ["an old list", "a new list"].map(async (shape) => {
        const bans = [{ model: "*", on: EVERYWHERE_BAN }];
        const { models } = await under(shape, bans);
        const why = whyOf(models().resolveSpawn(GARDEN, BUILDER, null));
        const held = models().held(GARDEN, BUILDER);
        bans.pop();
        return [
          why?.split(" To start")[0],
          held?.split(" To start")[0],
          models().held(GARDEN, BUILDER),
        ];
      }),
    );
    const why =
      "Every model main runs the role builder on here is banned: change Banned models, or the choices under Model defaults, in Settings.";
    expect(said).toEqual([
      [why, why, null],
      [why, why, null],
    ]);
  });

  test("in an old list, a Tendy leaves a spent account for a model that is not banned, and is not put back on a pick banned since", async () => {
    const bans: ModelBan[] = [];
    const { models } = await bench(standard(), { bans: () => bans });
    const id = tendy("builder-1");
    const picked = { kind: "route", route: first } as const;
    expect((await models().pin(id, BUILDER, picked, PERSON)).kind).toBe("done");
    bans.push({ model: String(first.model), on: EVERYWHERE_BAN });
    const back = models().decide(
      id,
      BUILDER,
      { route: second, startedHere: false },
      { kind: "pinned" },
    );
    await models().unpin(id, BUILDER, PERSON);
    bans.push({ model: String(second.model), on: EVERYWHERE_BAN });
    const onward = models().decide(
      id,
      BUILDER,
      { route: first, startedHere: true },
      { kind: "refused", refusal: spentAt(null) },
    );
    expect([back.kind === "move" ? back.to : null, onward]).toMatchObject([
      null,
      { kind: "move", to: { model: third.model } },
    ]);
  });
});

test.each([
  {
    by: "program",
    program: CLAUDE,
    account: null,
    credential: { kind: "own" },
  },
  { by: "account", program: null, account: "one", credential: home("one") },
])(
  "a Gardener can pick by $by without naming a model",
  async ({ program, account, credential }) => {
    const setup = standard();
    setup.ladders = [];
    setup.providers = {
      machine: "local",
      entries: () => [
        { kind: "claude-code", name: CLAUDE, models: [] },
        { kind: "pi", name: PI, models: [] },
      ],
      defaults: () => [],
      matches: () => [],
    };
    const { models } = await bench(setup);
    const id = tendy("builder-1");
    const catalog = { entries: [], maps: [], banned: [], ladders: [] };
    const options = {
      ...models().options(GARDEN, id, BUILDER, catalog),
      catalog,
      machine: "local",
      current: null,
      custom: false,
      temporary: false,
      issue: null,
    };
    const pick = {
      kind: "select" as const,
      duration: "turn" as const,
      program,
      account,
      model: null,
      effort: null,
    };
    expect(
      selection({ ...pick, effort: Effort.spelled("high") }, options),
    ).toBeNull();
    expect(
      selection({ ...pick, program: PI, account: null }, options),
    ).toBeNull();
    const chosen = selection(pick, options);
    expect(chosen).not.toBeNull();
    expect((await models().forTurn(id, BUILDER, chosen!, PERSON)).kind).toBe(
      "done",
    );
    expect(models().options(GARDEN, id, BUILDER, catalog).next).toEqual({
      program: CLAUDE,
      credential,
      model: null,
      effort: null,
    });
  },
);

test("a Gardener cannot recreate a provider lock belonging to a different machine", () => {
  const offer = {
    id: ModelId.spelled("claude-opus-4-6"),
    name: "Opus",
    efforts: [],
    preferred: true,
    defaultEffort: null,
    ...UNSAID,
  };
  const account = { program: CLAUDE, credential: { kind: "own" as const } };
  const pick = { model: offer.id, effort: null };
  const order = { models: [pick], accounts: [account] };
  const options = {
    machine: "local",
    approved: null,
    order,
    inherited: order,
    catalog: { entries: [], maps: [], banned: [], ladders: [] },
    current: null,
    next: null,
    available: [{ account, models: [offer.id], reason: null, until: null }],
    issue: null,
    custom: false,
    temporary: false,
    providers: {
      connections: [
        {
          account,
          offers: [offer],
          billing: "subscription" as const,
          defaultAllowed: true,
          lockable: true,
          instance: null,
        },
      ],
      personal: null,
      legacy: false,
      matches: [],
      keys: [],
      source: "role" as const,
      defaults: {
        ...pick,
        lock: { machine: "remote", account, instance: null },
      },
    },
  };
  expect(
    selection(
      {
        kind: "select",
        duration: "turn",
        program: CLAUDE,
        account: "own",
        ...pick,
      },
      options,
    ),
  ).toBeNull();
});

const providerBench = async () => {
  const model = ModelId.spelled("claude-opus-4-6");
  const offer = {
    ...UNSAID,
    id: model,
    name: "Claude Opus 4.6",
    preferred: true,
    efforts: [],
    defaultEffort: null,
  };
  const key = { program: CLAUDE, credential: tag("api.eu") };
  const { models, fake } = await bench({
    ...standard(),
    ladders: [],
    credentials: [
      {
        account: key,
        resets: [],
        api: {
          label: "EU",
          endpoint: "https://eu.example.com",
          executable: "/claude",
        },
      },
    ],
    providers: {
      machine: "local",
      entries: () => [{ kind: "claude-code", name: CLAUDE, models: [offer] }],
      defaults: () => [{ role: null, model, effort: null, lock: null }],
      matches: () => [],
    },
  });
  return { m: models(), id: tendy("builder-1"), model, key, clock: fake.clock };
};
test("a transient failure stays skipped during redelivery but not the next turn", async () => {
  const { m, id, key } = await providerBench();
  const from = routeOf(m.resolveSpawn(GARDEN, BUILDER, null));
  expect(from.credential.kind).toBe("own");
  await m.retry(id, { kind: "overloaded" }, 0);
  const decision = m.decide(
    id,
    BUILDER,
    { route: from, startedHere: true },
    { kind: "refused", refusal: { kind: "overloaded" } },
  );
  if (decision.kind !== "move") throw Error("Expected another provider");
  expect(decision.to).toMatchObject(key);
  await m.moved(id, from, decision.to, decision.why, decision.wanted);
  expect(m.providerStart(id, BUILDER)).toEqual({
    kind: "route",
    route: decision.to,
  });
  await m.finishTurn(id);
  expect(m.providerStart(id, BUILDER)).toEqual({ kind: "route", route: from });
});
test("a stale picker cannot replace a saved single-provider route with unrestricted routing", async () => {
  const { m, id, model } = await providerBench();
  const saved = {
    kind: "route" as const,
    route: route(CLAUDE, { kind: "own" }, model),
  };
  expect((await m.pin(id, BUILDER, saved, PERSON)).kind).toBe("done");
  const choice = { kind: "choice" as const, model, effort: null, lock: null };
  expect((await m.pin(id, BUILDER, choice, PERSON)).kind).toBe("refused");
  expect(m.pinned(id)?.on).toEqual(saved);
  await m.unpin(id, BUILDER, PERSON);
  expect((await m.pin(id, BUILDER, choice, PERSON)).kind).toBe("done");
});

test("a transient refusal still has a wake when the next provider is signed out", async () => {
  const { m, id, key, clock } = await providerBench();
  const from = routeOf(m.resolveSpawn(GARDEN, BUILDER, null));
  const overload = { kind: "overloaded" as const };
  const retry = await m.retry(id, overload, 0);
  if (retry.kind !== "at") throw Error("Expected a timed retry");
  const decision = m.decide(
    id,
    BUILDER,
    { route: from, startedHere: true },
    { kind: "refused", refusal: overload },
  );
  if (decision.kind !== "move") throw Error("Expected another provider");
  await m.moved(id, from, decision.to, decision.why, decision.wanted);
  const refusal = { kind: "signed-out" as const };
  await m.mark(key, refusal);
  await m.retry(id, refusal, 1);
  const current = { route: decision.to, startedHere: false };
  expect(
    m.decide(id, BUILDER, current, { kind: "refused", refusal }),
  ).toMatchObject({ kind: "hold", until: { at: retry.at } });
  clock.advance(15000);
  expect(m.decide(id, BUILDER, current, { kind: "wake" })).toMatchObject({
    kind: "move",
    to: from,
  });
});

const replacedSignIn = async () => {
  const { m, id, model } = await providerBench();
  const credential = home("office");
  const account = { program: CLAUDE, credential };
  await m.addAccount(CLAUDE, credential);
  const instance =
    m.accounts().find((a) => sameAccount(a.account, account))?.instance ?? null;
  const lock = { machine: "local", account, instance };
  expect(
    (
      await m.pin(
        id,
        BUILDER,
        { kind: "choice", model, effort: null, lock },
        PERSON,
      )
    ).kind,
  ).toBe("done");
  expect(m.providerStart(id, BUILDER)).toMatchObject({
    kind: "route",
    route: account,
  });
  const current = routeOf(m.providerStart(id, BUILDER)!);
  await m.removeAccount(account);
  expect(m.providerStart(id, BUILDER)?.kind).toBe("refused");
  await m.addAccount(CLAUDE, credential);
  expect(m.providerStart(id, BUILDER)?.kind).toBe("refused");
  const replacement = m
    .accounts()
    .find((a) => sameAccount(a.account, account))!.instance!;
  expect(
    (
      await m.pin(
        id,
        BUILDER,
        {
          kind: "choice",
          model,
          effort: null,
          lock: { ...lock, instance: replacement },
        },
        PERSON,
      )
    ).kind,
  ).toBe("done");
  return {
    m,
    id,
    retired: current,
    replacement: routeOf(m.providerStart(id, BUILDER)!),
  };
};

test("recreating a removed sign-in with the same name does not revive its old lock", async () => {
  const { m, id, retired } = await replacedSignIn();
  expect(
    m.decide(
      id,
      BUILDER,
      { route: retired, startedHere: true },
      { kind: "pinned" },
    ),
  ).toMatchObject({ kind: "move", freshSession: true });
});

test("a retired sign-in's late refusal cannot block its replacement", async () => {
  const { m, id, retired, replacement } = await replacedSignIn();
  const refusal = spentAt(null);
  await m.mark(accountOf(retired), refusal);
  m.refusedOn(id, accountOf(retired), refusal);
  expect(m.providerStart(id, BUILDER)).toEqual({
    kind: "route",
    route: replacement,
  });
  await m.mark(accountOf(replacement), refusal);
  expect(m.limit(id, replacement)).toBeNull();
});

test("a retired sign-in cannot clear its replacement's quota", async () => {
  const { m, id, retired, replacement } = await replacedSignIn();
  const current = accountOf(replacement);
  await m.mark(current, spentAt(null));
  const limits = m.turnLimits();
  const allowed = {
    kind: "limit-allowed" as const,
    window: WindowName.spelled("five_hour"),
    resets: null,
  };
  expect(await limits.answered(accountOf(retired))).toBe(false);
  expect(await limits.allowed(accountOf(retired), allowed)).toBe(false);
  expect(m.providerStart(id, BUILDER)?.kind).toBe("refused");
  expect(await limits.allowed(current, allowed)).toBe(true);
  expect(m.providerStart(id, BUILDER)).toEqual({
    kind: "route",
    route: replacement,
  });
});
