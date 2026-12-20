import { describe, expect, test } from "bun:test";

import { decodeWith } from "./decode";
import {
  appliesClash,
  repeatsNearer,
  type AppliesNamer,
  fallbackItemCodec,
  isMapOfAKind,
  keptFallbacksOf,
  limitOf,
  limitsReportedBy,
  machineStartOf,
  modelRunBy,
  pairOfChain,
  pairOfLadder,
  refusalTakes,
  securityMoveOf,
  type AccountCondition,
  type AccountsMap,
  type FallbackItem,
  type KeptLadder,
  type ModelsMap,
} from "./fallback-maps";
import {
  CardId,
  Effort,
  LadderName,
  ModelId,
  ProgramName,
  RoleId,
  TendyId,
} from "./ids";
import {
  pickedCredential,
  REST,
  samePicked,
  type Picked,
  type PickedCredential,
} from "./picks";

const CLAUDE = ProgramName.spelled("claude-code");
const PI = ProgramName.spelled("pi");
const home = (name: string): PickedCredential => ({ kind: "home", name });
const OWN: PickedCredential = { kind: "own" };
const route = (
  program: ProgramName,
  credential: PickedCredential,
  model: string | null,
): Picked => ({
  program,
  credential,
  model: model === null ? null : ModelId.spelled(model),
  effort: null,
});

const ladder = (
  rungs: readonly Picked[],
  change: Partial<KeptLadder<PickedCredential>>,
): KeptLadder<PickedCredential> => ({
  name: LadderName.spelled("main"),
  rungs,
  onWarning: "stay",
  returnOnReset: true,
  onRefusal: null,
  serves: [REST],
  ...change,
});

const accountsOf = (
  maps: readonly FallbackItem<PickedCredential>[],
): AccountsMap<PickedCredential> =>
  maps.find(
    (one): one is AccountsMap<PickedCredential> => one.kind === "accounts",
  )!;
const modelsOf = (maps: readonly FallbackItem<PickedCredential>[]): ModelsMap =>
  maps.find((one): one is ModelsMap => one.kind === "models")!;
const drawn = (map: {
  readonly lines: readonly {
    readonly from: CardId;
    readonly on: string;
    readonly to: CardId;
  }[];
}): readonly string[] =>
  map.lines.map((one) => `${one.from} ${one.on} ${one.to}`);
const served = (map: AccountsMap<PickedCredential>): readonly string[] =>
  map.cards.map(
    (one) =>
      `${one.id} ${one.program}/${one.credential.kind === "own" ? "own" : one.credential.name}: ${one.serves.map((target) => (target.kind === "default" ? "default" : target.model)).join(", ")}${one.restore ? " restores" : ""}`,
  );
const models = (map: ModelsMap): readonly string[] =>
  map.cards.map(
    (one) =>
      `${one.id} ${one.target.kind === "default" ? "default" : one.target.model}${one.effort === null ? "" : ` ${one.effort}`}`,
  );

const oak = route(CLAUDE, home("one"), "oak");
const premium = route(CLAUDE, home("two"), "oak");
const large = route(PI, OWN, "acme/large");

describe("a ladder read as an Accounts map and a Models map", () => {
  test("of rungs on different accounts: one account card per rung in order, each serving its rung's model, restoring when the ladder goes back on the reset", () => {
    const read = pairOfLadder(ladder([oak, premium, large], {}), samePicked);
    const accounts = accountsOf(read.maps);
    expect([
      read.inexact,
      accounts.name,
      accounts.start,
      accounts.applies,
    ]).toEqual([
      null,
      LadderName.spelled("main"),
      CardId.spelled("account-1"),
      { kind: "everything" },
    ]);
    expect(served(accounts)).toEqual([
      "account-1 claude-code/one: oak restores",
      "account-2 claude-code/two: oak restores",
      "account-3 pi/own: acme/large restores",
    ]);
  });

  test("joins each account to the next on any refusal and each below the first back to it, the line back first, so a refused Tendy tries from the top as the ladder did", () => {
    expect(
      drawn(
        accountsOf(
          pairOfLadder(
            ladder([oak, premium, large], { returnOnReset: false }),
            samePicked,
          ).maps,
        ),
      ),
    ).toEqual([
      "account-1 any-refusal account-2",
      "account-2 any-refusal account-1",
      "account-2 any-refusal account-3",
      "account-3 any-refusal account-1",
    ]);
  });

  test("that stays on the fallback restores nowhere; one that writes a handoff on a warning joins the accounts on warned the same way", () => {
    const stays = accountsOf(
      pairOfLadder(
        ladder([oak, large], { returnOnReset: false, onWarning: "handOff" }),
        samePicked,
      ).maps,
    );
    expect([
      stays.cards.map((one) => one.restore),
      drawn(stays).filter((one) => one.includes("warned")),
    ]).toEqual([
      [false, false],
      ["account-1 warned account-2", "account-2 warned account-1"],
    ]);
  });

  test("its Models map has each model the rungs run once, in rung order, with no line: the first rung's model is the start", () => {
    const pair = modelsOf(
      pairOfLadder(ladder([oak, premium, large], {}), samePicked).maps,
    );
    expect([models(pair), pair.start, pair.lines, pair.applies]).toEqual([
      ["model-1 oak", "model-2 acme/large"],
      CardId.spelled("model-1"),
      [],
      { kind: "everything" },
    ]);
  });

  test("a rung with no model runs the program's default, a card of its own; set-up's main reads exactly", () => {
    const read = pairOfLadder(ladder([route(PI, OWN, null)], {}), samePicked);
    expect([
      read.inexact,
      served(accountsOf(read.maps)),
      models(modelsOf(read.maps)),
    ]).toEqual([
      null,
      ["account-1 pi/own: default restores"],
      ["model-1 default"],
    ]);
  });

  test("keeps the efforts apart: one model at two efforts is two cards", () => {
    const high = {
      ...oak,
      credential: home("two"),
      effort: Effort.spelled("high"),
    };
    expect(
      models(modelsOf(pairOfLadder(ladder([oak, high], {}), samePicked).maps)),
    ).toEqual(["model-1 oak", "model-2 oak high"]);
  });

  test("applies to the roles it served, or to everything when it served every other role", () => {
    const builder = RoleId.spelled("builder");
    expect([
      accountsOf(
        pairOfLadder(ladder([oak], { serves: [builder] }), samePicked).maps,
      ).applies,
      modelsOf(pairOfLadder(ladder([oak], { serves: [REST] }), samePicked).maps)
        .applies,
      accountsOf(pairOfLadder(ladder([oak], { serves: [] }), samePicked).maps)
        .applies,
    ]).toEqual([
      { kind: "roles", roles: [builder] },
      { kind: "everything" },
      { kind: "roles", roles: [] },
    ]);
  });

  test("that served roles and every other role reads as a map for those roles and a map for every other role, named in plain words after it, and says so", () => {
    const builder = RoleId.spelled("builder");
    const read = pairOfLadder(
      ladder([oak], { serves: [builder, REST] }),
      samePicked,
    );
    expect([
      read.maps.map(
        (one) =>
          `${one.kind} ${one.name} ${one.applies.kind === "roles" ? one.applies.roles.join(",") : one.applies.kind}`,
      ),
      read.inexact,
    ]).toEqual([
      [
        "accounts main builder",
        "models main builder",
        "accounts main for every other role everything",
        "models main for every other role everything",
      ],
      "the old fallback list main served the role builder and every other role, so it reads as two maps: main, for builder, and main for every other role",
    ]);
  });

  test("two rungs on one account are one card serving both models, and the reading says it is not the same", () => {
    const elm = route(CLAUDE, home("one"), "elm");
    const read = pairOfLadder(ladder([oak, large, elm], {}), samePicked);
    expect([served(accountsOf(read.maps)), read.inexact]).toEqual([
      [
        "account-1 claude-code/one: oak, elm restores",
        "account-2 pi/own: acme/large restores",
      ],
      "steps 1 and 3 of the old fallback list main are on one account, so one card serves both models and a usage refusal no longer changes model within it",
    ]);
  });

  test("a refusal fallback on the rung's own account: the account serves its model too, each rung's model has a security line to it, and the reading says a block now locks", () => {
    const read = pairOfLadder(
      ladder([oak, large], {
        onRefusal: {
          program: CLAUDE,
          credential: null,
          model: ModelId.spelled("ash"),
          effort: null,
          back: "stay",
        },
      }),
      samePicked,
    );
    expect([
      served(accountsOf(read.maps)),
      models(modelsOf(read.maps)),
      drawn(modelsOf(read.maps)),
    ]).toEqual([
      [
        "account-1 claude-code/one: oak, ash restores",
        "account-2 pi/own: acme/large restores",
        "account-3 claude-code/own: ash",
      ],
      ["model-1 oak", "model-2 acme/large", "model-3 ash"],
      ["model-1 security-blocker model-3", "model-2 security-blocker model-3"],
    ]);
    expect(read.inexact).toBe(
      "the old fallback list main falls back on a refused request, and a security blocker now locks that model for the rest of the session",
    );
  });

  test("a refusal fallback that came back on the next message says that it no longer comes back", () => {
    const read = pairOfLadder(
      ladder([oak], {
        onRefusal: {
          program: CLAUDE,
          credential: null,
          model: ModelId.spelled("ash"),
          effort: null,
          back: "nextMessage",
        },
      }),
      samePicked,
    );
    expect(read.inexact).toBe(
      "the old fallback list main falls back on a refused request, and a security blocker now locks that model for the rest of the session: it no longer comes back on the next message",
    );
  });
});

describe("what a usage limit's window reads as", () => {
  test("five hours, weekly or seven days, a budget, and anything else as a usage limit", () => {
    expect(
      [
        "five_hour",
        "5_hour",
        "seven_day",
        "7_day",
        "weekly",
        "seven_day_opus",
        "budget",
        "usage",
        "primary",
        "1_day",
      ].map(limitOf),
    ).toEqual([
      "five-hour",
      "five-hour",
      "weekly",
      "weekly",
      "weekly",
      "weekly",
      "budget",
      "usage",
      "usage",
      "usage",
    ]);
  });
});

describe("the usage limits a program reports, by its kind", () => {
  test("are its adapter's, and a kind Tend has no adapter for reports none", () => {
    expect(
      ["claude-code", "pi", "opencode", "my-own-agent", "constructor"].map(
        limitsReportedBy,
      ),
    ).toEqual([
      ["five-hour", "weekly", "usage"],
      ["budget", "usage"],
      [],
      [],
      [],
    ]);
  });
});

describe("a chain of routes", () => {
  test("is an Accounts map of one card per account, each falling to the next and restoring, and a Models map of the models in order", () => {
    const [accounts, models] = pairOfChain(
      LadderName.spelled("main"),
      [oak, large],
      [REST],
      samePicked,
    );
    expect([
      accounts!.kind,
      served(accounts as AccountsMap<PickedCredential>),
      models!.kind,
      modelsOf([models!]).start,
    ]).toEqual([
      "accounts",
      [
        "account-1 claude-code/one: oak restores",
        "account-2 pi/own: acme/large restores",
      ],
      "models",
      CardId.spelled("model-1"),
    ]);
  });
});

const accountCard = (
  id: string,
  program: ProgramName,
  credential: PickedCredential,
) => ({
  id,
  program,
  credential,
  serves: [{ kind: "default" }],
  restore: true,
  at: { x: 0, y: 0 },
});
const accountsItem = (change: Record<string, unknown>) => ({
  kind: "accounts",
  name: "main",
  applies: { kind: "everything" },
  start: "a",
  cards: [accountCard("a", CLAUDE, home("one")), accountCard("b", PI, OWN)],
  lines: [{ from: "a", on: "five-hour", to: "b" }],
  ...change,
});
const modelsItem = (change: Record<string, unknown>) => ({
  kind: "models",
  name: "main",
  applies: { kind: "everything" },
  start: "m",
  cards: [
    {
      id: "m",
      target: { kind: "model", model: "oak" },
      effort: null,
      at: { x: 0, y: 0 },
    },
    {
      id: "n",
      target: { kind: "default" },
      effort: null,
      at: { x: 0, y: 160 },
    },
  ],
  lines: [{ from: "m", on: "security-blocker", to: "n" }],
  ...change,
});
const codec = fallbackItemCodec(pickedCredential, samePicked, String);
const refusal = (item: unknown): string | null => {
  const read = decodeWith(codec, item);
  return read.kind === "refused" ? read.why : null;
};

describe("an Accounts map or a Models map as kept", () => {
  test("reads with every field it was written with", () => {
    expect([
      refusal(accountsItem({})),
      refusal(modelsItem({})),
      refusal(
        accountsItem({ applies: { kind: "gardens", gardens: ["home"] } }),
      ),
    ]).toEqual([null, null, null]);
  });

  test("is refused, in words naming what is wrong, for each malformed shape", () => {
    const words = [
      refusal(
        accountsItem({
          cards: [
            accountCard("a", CLAUDE, home("one")),
            accountCard("a", PI, OWN),
          ],
        }),
      ),
      refusal(
        accountsItem({
          cards: [
            accountCard("a", CLAUDE, home("one")),
            accountCard("b", CLAUDE, home("one")),
          ],
        }),
      ),
      refusal(
        accountsItem({ lines: [{ from: "a", on: "five-hour", to: "z" }] }),
      ),
      refusal(
        accountsItem({ lines: [{ from: "a", on: "five-hour", to: "a" }] }),
      ),
      refusal(
        accountsItem({
          lines: [
            { from: "a", on: "five-hour", to: "b" },
            { from: "a", on: "five-hour", to: "b" },
          ],
        }),
      ),
      refusal(accountsItem({ start: null })),
      refusal(accountsItem({ start: "z" })),
      refusal(
        accountsItem({
          cards: [
            { ...accountCard("a", CLAUDE, home("one")), serves: [] },
            accountCard("b", PI, OWN),
          ],
        }),
      ),
      refusal(
        accountsItem({
          lines: [{ from: "a", on: "security-blocker", to: "b" }],
        }),
      ),
      refusal(modelsItem({ lines: [{ from: "m", on: "five-hour", to: "n" }] })),
      refusal(
        modelsItem({
          cards: [
            {
              id: "m",
              target: { kind: "default" },
              effort: null,
              at: { x: 0, y: 0 },
            },
            {
              id: "n",
              target: { kind: "default" },
              effort: null,
              at: { x: 0, y: 0 },
            },
          ],
        }),
      ),
    ];
    expect(words.map((one) => one !== null)).toEqual(words.map(() => true));
    expect(words.slice(0, 8)).toEqual([
      "value: the Accounts map main gives two cards one id: claude-code · account one and pi · The machine's own sign-in",
      "value: the Accounts map main has two cards on claude-code · account one",
      "value: the Accounts map main has a line from claude-code · account one to a card it does not have",
      "value: the Accounts map main has a line from claude-code · account one to itself",
      "value: the Accounts map main has the line from claude-code · account one on 5h limit reached to pi · The machine's own sign-in twice",
      "value: the Accounts map main has cards and no start",
      "value: the Accounts map main starts on a card it does not have",
      "value: the card claude-code · account one of the Accounts map main serves no model: tick at least one",
    ]);
    expect(words[10]).toBe(
      "value: the Models map main has two cards for the program's default · default effort",
    );
  });
});

describe("two maps of one kind applying to the same Tendies", () => {
  const accounts = (name: string, applies: unknown) =>
    decodeWith(codec, accountsItem({ name, applies }));
  const models = (name: string, applies: unknown) =>
    decodeWith(codec, modelsItem({ name, applies }));
  const kept = (
    ...reads: ReturnType<typeof accounts>[]
  ): readonly FallbackItem<PickedCredential>[] =>
    reads.flatMap((one) => (one.kind === "decoded" ? [one.value] : []));

  const NAMED: AppliesNamer = {
    role: (role) => (role === "builder" ? "Builder" : "Fixer"),
    garden: (garden) => (garden === TendyId.spelled("home") ? "Home" : "Moss"),
  };

  test("are refused for one role, one garden, or both everything, each named by the words the caller hands in; one of each kind is not", () => {
    const builder = { kind: "roles", roles: ["builder"] };
    expect([
      appliesClash(
        kept(
          accounts("a", builder),
          accounts("b", { kind: "roles", roles: ["fixer", "builder"] }),
        ),
        NAMED,
      ),
      appliesClash(
        kept(
          accounts("a", { kind: "gardens", gardens: ["home"] }),
          accounts("b", { kind: "gardens", gardens: ["home"] }),
        ),
        NAMED,
      ),
      appliesClash(
        kept(
          models("a", { kind: "everything" }),
          models("b", { kind: "everything" }),
        ),
        NAMED,
      ),
      appliesClash(kept(accounts("a", builder), models("b", builder)), NAMED),
    ]).toEqual([
      "the Accounts maps a and b both apply to the role Builder: a role takes one",
      "the Accounts maps a and b both apply to the garden Home: a garden takes one",
      "the Models maps a and b both apply to everything: one map of a kind applies to everything",
      null,
    ]);
  });

  test("a map kept further up is left out only where a nearer map repeats it whole: one that a fence or a pin by name may still reach stays", () => {
    const builder = { kind: "roles", roles: ["builder"] };
    const [farBuilder, farEverything] = kept(
      accounts("x", builder),
      accounts("z", { kind: "everything" }),
    );
    expect([
      repeatsNearer(farBuilder!, kept(accounts("x", builder))),
      repeatsNearer(farBuilder!, kept(accounts("a", builder))),
      repeatsNearer(
        farEverything!,
        kept(accounts("a", { kind: "everything" })),
      ),
      repeatsNearer(farBuilder!, kept(models("x", builder))),
    ]).toEqual([true, false, false, false]);
  });
});

describe("a kept item", () => {
  const read = keptFallbacksOf(pickedCredential, samePicked, String);

  test("of the new shape reads as itself; a ladder reads as its two maps", () => {
    const mine = read(accountsItem({}));
    const old = read(ladder([oak, large], {}) as unknown);
    expect([
      mine.kind === "decoded"
        ? mine.value.maps.map((one) => one.kind)
        : mine.why,
      old.kind === "decoded" ? old.value.maps.map((one) => one.kind) : old.why,
    ]).toEqual([["accounts"], ["accounts", "models"]]);
  });

  test("is of a kind when it says its kind; a ladder and a map of whole routes are not", () => {
    expect([
      isMapOfAKind(accountsItem({})),
      isMapOfAKind(modelsItem({})),
      isMapOfAKind(ladder([oak], {})),
      isMapOfAKind({
        name: "drawn",
        serves: [],
        start: null,
        cards: [],
        lines: [],
      }),
    ]).toEqual([true, true, false, false]);
  });

  test("that does not read says why", () => {
    expect(read({ kind: "accounts" })).toEqual({
      kind: "refused",
      why: expect.stringContaining("name"),
    });
  });

  test("that is neither a ladder nor a map of a kind is refused in plain words, a map of whole routes included", () => {
    expect([
      read({ name: "drawn", serves: [], start: null, cards: [], lines: [] }),
      read(7),
    ]).toEqual([
      {
        kind: "refused",
        why: "it is neither an old fallback list nor an Accounts map or a Models map",
      },
      {
        kind: "refused",
        why: "it is neither an old fallback list nor an Accounts map or a Models map",
      },
    ]);
  });
});

describe("what a machine and an account run", () => {
  const id = (name: string) => CardId.spelled(name);
  const target = (name: string) =>
    ({ kind: "model", model: ModelId.spelled(name) }) as const;
  const card = (name: string) => ({
    id: id(name),
    target: target(name),
    effort: null,
    at: { x: 0, y: 0 },
  });
  const models = {
    start: id("big"),
    cards: [card("big"), card("deep"), card("safe")],
    lines: [{ from: id("big"), on: "security-blocker", to: id("safe") }],
  } as const;
  const every = (): boolean => true;

  test("a machine starts on the map's start when it runs there, otherwise on the first card in the map's order that does", () => {
    const map = {
      start: id("mac"),
      cards: [
        { id: id("mac"), on: "mac" },
        { id: id("box-1"), on: "box" },
        { id: id("box-2"), on: "box" },
      ],
    };
    expect([
      machineStartOf(map, (one) => one.on === "mac"),
      machineStartOf(map, (one) => one.on === "box"),
      machineStartOf(map, () => false),
    ]).toEqual([id("mac"), id("box-1"), null]);
  });

  test("an account runs the wanted card, then the map's cards in their kept order, never by a security line until a block locks it", () => {
    const servesBoth = [target("deep"), target("safe")];
    expect([
      modelRunBy(models, [target("big")], null, every)?.id,
      modelRunBy(models, servesBoth, null, every)?.id,
      modelRunBy(models, servesBoth, { card: id("safe"), locked: true }, every)
        ?.id,
      modelRunBy(models, servesBoth, null, (one) => one.id !== id("deep"))?.id,
    ]).toEqual([id("big"), id("deep"), id("safe"), id("safe")]);
  });

  test("a security block moves an account to the card its line leads to, when the account serves it", () => {
    expect([
      securityMoveOf(models, [target("big"), target("safe")], id("big"), every)
        ?.id ?? null,
      securityMoveOf(models, [target("big")], id("big"), every),
      securityMoveOf(
        models,
        [target("deep"), target("safe")],
        id("deep"),
        every,
      ),
    ]).toEqual([id("safe"), null, null]);
  });
});

describe("the lines a refusal takes from a card", () => {
  const id = (name: string) => CardId.spelled(name);
  const line = (from: string, on: AccountCondition, to: string) => ({
    from: id(from),
    on,
    to: id(to),
  });
  const taken = (
    lines: readonly ReturnType<typeof line>[],
    exact: readonly AccountCondition[],
  ): readonly string[] =>
    lines
      .filter(refusalTakes(lines, exact))
      .map((one) => `${one.from} ${one.on} ${one.to}`);

  test("are the lines named for the refusal, else for any other limit when it is a limit, else for any limit or error", () => {
    const lines = [
      line("a", "any-refusal", "b"),
      line("a", "weekly", "c"),
      line("b", "usage", "c"),
    ];
    expect([
      taken(lines, ["weekly"]),
      taken(lines, ["five-hour"]),
      taken(lines, ["overloaded"]),
    ]).toEqual([
      ["a weekly c", "b usage c"],
      ["a any-refusal b", "b usage c"],
      ["a any-refusal b"],
    ]);
  });

  test("a line for any other limit takes every limit no line from its card names, and no error", () => {
    const lines = [line("a", "usage", "b"), line("a", "five-hour", "c")];
    expect([
      taken(lines, ["weekly"]),
      taken(lines, ["five-hour"]),
      taken(lines, ["overloaded"]),
    ]).toEqual([["a usage b"], ["a five-hour c"], []]);
  });
});
