import { describe, expect, test } from "bun:test";
import {
  fieldsRefusal,
  kindRefusal,
  ProgramName,
  type Json,
} from "../../../../packages/protocol/src/index";
import {
  LADDERS_LIST,
  laddersIn,
  laddersRefusal,
  readLadders,
  unlistedRefusal,
} from "./ladders";
import { ANYTHING, decide, pairIn, walkOf } from "./routing";

const RUNG = {
  program: "stand-in",
  credential: { kind: "own" },
  model: null,
  effort: null,
};
const WHOLE = {
  name: "main",
  rungs: [RUNG],
  onWarning: "handOff",
  returnOnReset: false,
  onRefusal: { ...RUNG, credential: null, back: "stay" },
  serves: ["rest"],
};
const ACCOUNT = {
  id: "a",
  program: "stand-in",
  credential: { kind: "own" },
  serves: [{ kind: "default" }],
  restore: true,
  at: { x: 0, y: 0 },
};
const MAP = {
  kind: "accounts",
  name: "branching",
  applies: { kind: "roles", roles: ["builder"] },
  start: "a",
  cards: [
    ACCOUNT,
    { ...ACCOUNT, id: "b", program: "pi", at: { x: 184, y: 160 } },
  ],
  lines: [{ from: "a", on: "rate-limited", to: "b" }],
};
const ONE_MAP = {
  name: "drawn",
  serves: ["builder"],
  start: "a",
  cards: [{ id: "a", route: RUNG, at: { x: 0, y: 0 } }],
  lines: [],
};
const NOT_A_MAP = "fallback 3 is not a fallback pool or map: write each as one";

const without = (field: string): Json =>
  Object.fromEntries(
    Object.entries(WHOLE).filter(([key]) => key !== field),
  ) as Json;

const whyOf = (value: Json): string => {
  const read = readLadders(value, String);
  return read.kind === "refused" ? read.why : "read";
};

const PAIR = [
  {
    kind: "accounts",
    name: "pair",
    applies: { kind: "roles", roles: ["fixer"] },
    start: "a",
    cards: [
      {
        id: "a",
        program: "stand-in",
        credential: { kind: "own" },
        serves: [{ kind: "default" }],
        restore: true,
        at: { x: 0, y: 0 },
      },
    ],
    lines: [],
  },
  {
    kind: "models",
    name: "pair",
    applies: { kind: "roles", roles: ["fixer"] },
    start: "m",
    cards: [
      {
        id: "m",
        target: { kind: "default" },
        effort: null,
        at: { x: 0, y: 0 },
      },
    ],
    lines: [],
  },
];

const named = (value: Json): unknown => {
  const read = readLadders(value, String);
  return read.kind === "read"
    ? read.maps.map((one) => `${one.kind} ${one.name}`)
    : read.why;
};

describe("a kept ladder", () => {
  test("reads as its Accounts map and its Models map", () => {
    expect(named([WHOLE])).toEqual(["accounts main", "models main"]);
  });

  test("is read but never written: a write takes Accounts maps and Models maps only", () => {
    expect([laddersRefusal([...PAIR, WHOLE]), laddersRefusal(PAIR)]).toEqual([
      NOT_A_MAP,
      null,
    ]);
  });

  test("is refused when a rule is not chosen: the warning, the return, or where a refusal route goes after", () => {
    const refusals = [
      without("onWarning"),
      without("returnOnReset"),
      { ...WHOLE, onRefusal: { ...RUNG, credential: null } },
      { ...WHOLE, onWarning: "compact" },
    ].map((one) => readLadders([one], String).kind);
    expect(refusals).toEqual(["refused", "refused", "refused", "refused"]);
  });
});

describe("an item that is neither a ladder nor a map of a kind", () => {
  test("does not read, and is refused on a write in the same plain words as a ladder", () => {
    expect(named([ONE_MAP])).toBe(
      "fallback map 1 does not read: it is neither an old fallback list nor an Accounts map or a Models map",
    );
    expect(laddersRefusal([...PAIR, ONE_MAP])).toBe(NOT_A_MAP);
  });
});

describe("the fallback maps kept", () => {
  test("read as written: Accounts maps and a Models map beside a kept ladder", () => {
    expect(named([WHOLE, MAP, ...PAIR])).toEqual([
      "accounts main",
      "models main",
      "accounts branching",
      "accounts pair",
      "models pair",
    ]);
    expect(laddersRefusal(PAIR)).toBeNull();
  });

  test("that do not read are refused naming which and why; two of one kind and name are refused, and so are two of one kind for one role", () => {
    expect(whyOf([WHOLE, { ...MAP, start: "c" }])).toBe(
      "fallback map 2 does not read: value: the Accounts map branching starts on a card it does not have",
    );
    expect(whyOf([MAP, { ...MAP }])).toBe(
      "two Accounts maps are named branching: give each its own name",
    );
    expect(whyOf([...PAIR, { ...PAIR[0], name: "other" }])).toBe(
      "the Accounts maps pair and other both apply to the role fixer: a role takes one",
    );
  });

  test("a map may hold one space between words in its name, a doubled space is refused, and two maps of one kind differing only by spacing are refused", () => {
    const spaced = { ...MAP, name: "Meadow accounts" };
    expect(laddersRefusal([spaced])).toBeNull();
    expect(named([spaced])).toEqual(["accounts Meadow accounts"]);
    expect(
      laddersRefusal([{ ...spaced, name: "Meadow  accounts" }]),
    ).not.toBeNull();
    expect(
      whyOf([
        spaced,
        {
          ...spaced,
          name: "Meadowaccounts",
          applies: { kind: "roles", roles: ["fixer"] },
        },
      ]),
    ).toBe(
      "two Accounts maps are named Meadow accounts and Meadowaccounts, which differ only by spacing: give each its own name",
    );
  });

  test("are read by routing whole, and one that does not read is passed over", () => {
    expect(
      laddersIn([
        MAP,
        {
          ...MAP,
          name: "broken",
          lines: [{ from: "a", on: "usage", to: "z" }],
        },
        ONE_MAP,
        WHOLE,
      ]).map((one) => `${one.kind} ${one.name}`) as unknown,
    ).toEqual(["accounts branching", "accounts main", "models main"]);
  });

  test("naming a program not listed for the garden are refused naming the card", () => {
    expect(
      unlistedRefusal(laddersIn([MAP]), [ProgramName.spelled("stand-in")]),
    ).toBe(
      "the Accounts map branching has a card on the program pi, which is not listed under Programs for this garden: list it there first",
    );
    expect(
      unlistedRefusal(laddersIn([MAP]), [
        ProgramName.spelled("stand-in"),
        ProgramName.spelled("pi"),
      ]),
    ).toBeNull();
  });
});

describe("the maps as Settings writes them today", () => {
  test("are written, read, and walked on their lines: overloaded on the first account goes to the second", () => {
    const first = PAIR[0]!;
    const accounts = {
      ...first,
      applies: { kind: "everything" },
      cards: [
        ...first.cards,
        { ...first.cards[0]!, id: "b", program: "pi", at: { x: 184, y: 160 } },
      ],
      lines: [{ from: "a", on: "overloaded", to: "b" }],
    };
    const drawn = [accounts, { ...PAIR[1]!, applies: { kind: "everything" } }];
    const read = readLadders(drawn, String);
    if (read.kind === "refused") throw new Error(read.why);
    const walk = walkOf(
      pairIn(read.maps),
      ANYTHING,
      () => true,
      () => null,
    );
    const refusal = { kind: "overloaded" } as const;
    const on = (program: string) =>
      ({
        program,
        credential: { kind: "own" },
        model: null,
        effort: null,
      }) as never;
    expect([
      laddersRefusal(drawn),
      decide(
        {
          route: on("stand-in"),
          wanted: null,
          startedHere: true,
          warnedOff: null,
        },
        { kind: "refused", refusal },
        walk,
        { at: "2026-01-05T09:00:00.000Z" as never, marks: [] },
      ),
    ]).toEqual([
      null,
      {
        kind: "move",
        to: on("pi"),
        wanted: {
          map: "pair",
          target: { kind: "default" },
          effort: null,
          locked: false,
        } as never,
        why: { kind: "left", refusal },
      },
    ]);
  });
});

describe("a fallback pool's fields", () => {
  test("are drawable, its name typed and the rest kept as JSON for the pools' own editor, start as a fallback pool, and take every pool, ladder and map kept", () => {
    expect(fieldsRefusal(LADDERS_LIST)).toBeNull();
    expect(
      LADDERS_LIST.fields.map((field) => [
        field.path.join("."),
        field.control.kind,
      ]),
    ).toEqual([
      ["name", "text"],
      ["kind", "json"],
      ["applies", "json"],
      ["accounts", "json"],
      ["models", "json"],
    ]);
    expect([
      LADDERS_LIST.starts,
      kindRefusal(LADDERS_LIST, [WHOLE, MAP, ...PAIR]),
    ]).toEqual([
      {
        kind: "fallbacks",
        name: "",
        applies: { kind: "everything" },
        accounts: [],
        models: [],
      },
      null,
    ]);
  });
});
