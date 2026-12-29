import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

import { WHOLE } from "./comments";
import {
  lazy,
  list,
  shaped,
  shapeNamed,
  struct,
  text,
  type CodecShape,
  type Shaped,
} from "./decode";
import { BuildId } from "./health";
import {
  NOT_THE_CODE,
  PHONE_CALLS,
  PHONE_NOT_PAIRED,
  PHONE_REVOKED,
  PHONE_UNPAIRED,
} from "./phone";
import { PROCEDURES } from "./procedures";
import {
  codecsOf,
  isWireHealthPath,
  THIS_WIRE,
  WIRE_MARK,
  WIRE_SHAPES,
  wireHealthPath,
  wireMarkOf,
  wireMet,
  type WireCodecs,
  type WireParts,
} from "./wire";

const changed = (
  parts: WireParts,
  change: (copy: { -readonly [K in keyof WireParts]: WireParts[K] }) => void,
): string => {
  const copy = structuredClone(parts) as {
    -readonly [K in keyof WireParts]: WireParts[K];
  };
  change(copy);
  return wireMarkOf(copy);
};

test("the wire's mark is worked out from the wire itself, so the same wire gives the same mark and nothing is kept by hand", () => {
  expect([WIRE_MARK, wireMarkOf(structuredClone(THIS_WIRE))]).toEqual([
    wireMarkOf(THIS_WIRE),
    WIRE_MARK,
  ]);
  expect(WIRE_MARK).toMatch(/^[a-z2-7]{13}$/);
});

test("a change to a call a phone makes, to any shape's fixture, to what a phone signs, or to a label a pairing derives under moves the mark; a call a phone never makes does not", () => {
  const phoneCall = [...PHONE_CALLS][0]!;
  const marks = [
    changed(THIS_WIRE, (copy) => {
      copy.calls = {
        ...copy.calls,
        [phoneCall]: {
          input: { stranger: 1 },
          answer: copy.calls[phoneCall]!.answer,
        },
      };
    }),
    changed(THIS_WIRE, (copy) => {
      copy.shapes = { ...copy.shapes, health: [] };
    }),
    changed(THIS_WIRE, (copy) => {
      copy.line = { ...copy.line, signed: ["tend-phone-line/3"] };
    }),
    changed(THIS_WIRE, (copy) => {
      copy.line = { ...copy.line, derived: copy.line.derived.slice(1) };
    }),
  ];
  expect(marks.filter((mark) => mark === WIRE_MARK)).toEqual([]);
  expect(Object.keys(THIS_WIRE.calls).sort()).toEqual([...PHONE_CALLS].sort());
});

test("the sentences both ends compare as text are part of the mark, and rewording one moves it", () => {
  expect(THIS_WIRE.line.said).toEqual([
    PHONE_UNPAIRED,
    PHONE_REVOKED,
    PHONE_NOT_PAIRED,
    NOT_THE_CODE,
  ]);
  const reworded = changed(THIS_WIRE, (copy) => {
    copy.line = {
      ...copy.line,
      said: [
        PHONE_UNPAIRED,
        PHONE_REVOKED,
        PHONE_NOT_PAIRED,
        `${NOT_THE_CODE}!`,
      ],
    };
  });
  expect(reworded).not.toBe(WIRE_MARK);
});

test("the packed stream is not part of the mark, so a phone and a computer of which only one knows it still meet", () => {
  expect(THIS_WIRE.streams).toEqual([
    ["GET", "/v1/data/stream"],
    ["POST", "/v1/live"],
  ]);
});

test("the order keys are written in does not move the mark", () => {
  const turned = {
    line: THIS_WIRE.line,
    shapes: THIS_WIRE.shapes,
    calls: Object.fromEntries(Object.entries(THIS_WIRE.calls).reverse()),
    streams: THIS_WIRE.streams,
    codecs: {
      procedures: Object.fromEntries(
        Object.entries(THIS_WIRE.codecs.procedures).reverse(),
      ),
      named: THIS_WIRE.codecs.named,
    },
  } as WireParts;
  expect(wireMarkOf(turned)).toBe(WIRE_MARK);
});

test("a daemon on the same wire is met; on another, the side on the older version is behind, and when the versions cannot be ordered neither is named", () => {
  const ours = { wire: WIRE_MARK, version: "0.1.4" };
  const told = (wire: string | null, build: string) =>
    wireMet(ours, { wire, build: BuildId.spelled(build) });
  expect([
    told(WIRE_MARK, "0.1.9+abc"),
    told("aaaaaaaaaaaaa", "0.1.9+abc"),
    told("aaaaaaaaaaaaa", "0.1.2+abc"),
    told(null, "0.1.2+abc"),
    told("aaaaaaaaaaaaa", "demo"),
    told("aaaaaaaaaaaaa", "0.1.4+abc"),
  ]).toEqual([
    { kind: "met" },
    { kind: "differs", behind: "phone", ours: "0.1.4", theirs: "0.1.9+abc" },
    { kind: "differs", behind: "daemon", ours: "0.1.4", theirs: "0.1.2+abc" },
    { kind: "differs", behind: "daemon", ours: "0.1.4", theirs: "0.1.2+abc" },
    { kind: "differs", behind: "unknown", ours: "0.1.4", theirs: "demo" },
    { kind: "differs", behind: "unknown", ours: "0.1.4", theirs: "0.1.4+abc" },
  ]);
});

test("a phone asks for its own wire at the health path with one query, the wire's mark and nothing else", () => {
  expect([
    wireHealthPath(WIRE_MARK),
    isWireHealthPath(wireHealthPath(WIRE_MARK)),
    isWireHealthPath(wireHealthPath("36q4hnmhriyto")),
  ]).toEqual([`/v1/health?wire=${WIRE_MARK}`, true, true]);
});

test("anything near the asked health that is not exactly one mark of 13 base32 letters is not it", () => {
  const near = [
    "/v1/health",
    "/v1/health?",
    "/v1/health?wire=",
    "/v1/health?wire=36q4hnmhriyt",
    "/v1/health?wire=36q4hnmhriytoo",
    "/v1/health?wire=36Q4HNMHRIYTO",
    "/v1/health?wire=36q4hnmhriyt1",
    "/v1/health?wire=36q4hnmhriyto&wire=36q4hnmhriyto",
    "/v1/health?wire=36q4hnmhriyto#",
    "/v1/health?Wire=36q4hnmhriyto",
    "/v1/health/?wire=36q4hnmhriyto",
    "/v1/rpc/tendies.list?wire=36q4hnmhriyto",
    "/v1/health?wire=%3636q4hnmhriyt",
  ];
  expect(near.filter(isWireHealthPath)).toEqual([]);
});

test("every fixture of a shape is part of the mark, and the procedures' fixtures only through the calls a phone makes", () => {
  const names = [
    ...new Bun.Glob("*.json").scanSync(
      fileURLToPath(new URL("../fixtures", import.meta.url)),
    ),
  ].map((name) => name.replace(/\.json$/, ""));
  expect(Object.keys(WIRE_SHAPES).sort()).toEqual(
    names.filter((name) => !name.startsWith("procedure-")).sort(),
  );
});

type Codec = {
  readonly input: Shaped<unknown>;
  readonly answer: Shaped<unknown>;
};

type Shapes = { readonly input: CodecShape; readonly answer: CodecShape };

type Fields = Readonly<Record<string, CodecShape>>;

const ALL = PROCEDURES as Readonly<Record<string, Codec>>;

const markWith = (name: string, change: (now: Shapes) => Shapes): string => {
  const now = ALL[name]!;
  const moved = change({ input: now.input.shape, answer: now.answer.shape });
  return wireMarkOf({
    ...THIS_WIRE,
    codecs: codecsOf({
      ...ALL,
      [name]: {
        input: shaped(moved.input, now.input.decode),
        answer: shaped(moved.answer, now.answer.decode),
      },
    }),
  });
};

const fieldsOf = (shape: CodecShape): Fields => {
  const fields = (shape as { readonly struct: Fields | undefined }).struct;
  if (fields === undefined)
    throw new Error(`${JSON.stringify(shape)} is not a struct's shape`);
  return fields;
};

const withFields = (
  shape: CodecShape,
  change: (fields: Fields) => Fields,
): CodecShape => {
  const alternatives = (shape as { readonly either?: readonly CodecShape[] })
    .either;
  return alternatives
    ? { either: alternatives.map((branch) => withFields(branch, change)) }
    : { struct: change(fieldsOf(shape)) };
};

const RECORDED = "packages/protocol/fixtures/procedure-codecs.json";

const WRITE = "bun run write:codecs";

test(`every procedure's input and answer is recorded as a shape in ${RECORDED}, and the record is today's`, () => {
  const now = codecsOf(PROCEDURES);
  const sides = (
    codecs: WireCodecs,
  ): readonly (readonly [string, string])[] => [
    ...Object.entries(codecs.named).map(
      ([name, shape]) =>
        [`the shape named ${name}`, JSON.stringify(shape)] as const,
    ),
    ...Object.entries(codecs.procedures).flatMap(
      ([name, codec]) =>
        [
          [`${name} input`, JSON.stringify(codec.input)],
          [`${name} answer`, JSON.stringify(codec.answer)],
        ] as const,
    ),
  ];
  const recorded = new Map(sides(THIS_WIRE.codecs));
  const today = new Map(sides(now));
  const moved = [...today]
    .filter(([side, shape]) => recorded.get(side) !== shape)
    .map(
      ([side, shape]) =>
        `${side} is now ${shape}: run ${WRITE} to write it in ${RECORDED}, and the wire's mark moves with it`,
    );
  const gone = [...recorded.keys()]
    .filter((side) => !today.has(side))
    .map(
      (side) =>
        `${side} is gone: run ${WRITE} to take it out of ${RECORDED}, and the wire's mark moves with it`,
    );
  expect([...moved, ...gone]).toEqual([]);
  expect(THIS_WIRE.codecs).toEqual(now);
});

test("a request changed without moving the mark is caught: tendies.start taking a repository again, or its works gaining a kind, and tendies.rename taking a field though no phone calls it", () => {
  const repositoryAgain = ({ input, answer }: Shapes): Shapes => ({
    input: withFields(input, ({ works: _works, ...rest }) => ({
      ...rest,
      repository: { nullable: "text" },
    })),
    answer,
  });
  const worksGrown = ({ input, answer }: Shapes): Shapes => ({
    input: withFields(input, (fields) => ({
      ...fields,
      works: {
        union: {
          ...(fields.works as { readonly union: Fields }).union,
          cloud: { url: "text" },
        },
      },
    })),
    answer,
  });
  const marks = [(now: Shapes) => now, repositoryAgain, worksGrown].map(
    (change) => markWith("tendies.start", change),
  );
  const renameGrown = markWith("tendies.rename", ({ input, answer }) => ({
    input: withFields(input, (fields) => ({ ...fields, reason: "text" })),
    answer,
  }));
  expect([
    marks.map((mark) => mark === WIRE_MARK),
    PHONE_CALLS.has("tendies.rename"),
    renameGrown === WIRE_MARK,
  ]).toEqual([[true, false, false], false, false]);
});

test("an answer changed without moving the mark is caught: folders.list answering one more field", () => {
  const grown = markWith("folders.list", ({ input, answer }) => ({
    input,
    answer: withFields(answer, (fields) => ({
      ...fields,
      repositories: { list: "text" },
    })),
  }));
  expect([
    markWith("folders.list", (now) => now) === WIRE_MARK,
    grown === WIRE_MARK,
  ]).toEqual([true, false]);
});

test("a word a request takes, a field turning nullable, or a shape named apart changing moves the mark", () => {
  const marks = [
    markWith("folders.list", ({ input, answer }) => ({
      input: withFields(input, (fields) => ({ ...fields, at: "text" })),
      answer,
    })),
    markWith("folders.look", ({ input, answer }) => ({
      input,
      answer: withFields(answer, (fields) => ({
        ...fields,
        kind: { words: ["bare", "plain", "repository"] },
      })),
    })),
    wireMarkOf({
      ...THIS_WIRE,
      codecs: {
        ...THIS_WIRE.codecs,
        named: {
          ...THIS_WIRE.codecs.named,
          refusal: { struct: { why: "text" } },
        },
      },
    }),
  ];
  expect(marks.filter((mark) => mark === WIRE_MARK)).toEqual([]);
});

const isFill = (shape: unknown, fill: Fields): boolean =>
  typeof shape === "object" &&
  shape !== null &&
  !Array.isArray(shape) &&
  Object.hasOwn(shape, "of") &&
  Object.entries(fill).every(
    ([key, kept]) =>
      JSON.stringify((shape as Fields)[key]) === JSON.stringify(kept),
  );

const withoutFill = (
  shape: unknown,
  fill: Fields,
): { readonly shape: unknown; readonly found: number } => {
  if (isFill(shape, fill)) {
    const inner = withoutFill((shape as Fields).of, fill);
    return { shape: inner.shape, found: inner.found + 1 };
  }
  if (typeof shape !== "object" || shape === null) return { shape, found: 0 };
  const entries = Object.entries(shape).map(
    ([key, one]) => [key, withoutFill(one, fill)] as const,
  );
  const kept = entries.map(([key, one]) => [key, one.shape] as const);
  return {
    shape: Array.isArray(shape)
      ? kept.map(([, one]) => one)
      : Object.fromEntries(kept),
    found: entries.reduce((sum, [, one]) => sum + one.found, 0),
  };
};

test("a value an older wire left out and is filled by hand is part of the mark, so taking the fill away moves it", () => {
  const fills: readonly Fields[] = [
    { filledSince: { on: WHOLE } },
    { filledSince: { pressed: [] } },
    { kindFilledSince: { kind: "working", since: { silentFor: null } } },
    { keptSince: "stalled read as working" },
    { filledSince: { kind: "garden" } },
    { kindFilledSince: { kind: "setting", since: { says: null } } },
  ];
  const taken = fills.map((fill) => {
    const without = withoutFill(THIS_WIRE.codecs, fill);
    return [
      without.found > 0,
      wireMarkOf({ ...THIS_WIRE, codecs: without.shape as WireCodecs }) ===
        WIRE_MARK,
    ];
  });
  expect(taken).toEqual(fills.map(() => [true, false]));
});

test("a lazy codec reads a shape named where it is defined, and one that names no shape is refused", () => {
  const place = shapeNamed("place", struct({ name: text }));
  const named = {
    here: { input: list(lazy("place", () => place)), answer: place },
  };
  const unnamed = {
    here: { input: lazy("nowhere", () => text), answer: text },
  };
  expect(codecsOf(named)).toEqual({
    named: { place: { struct: { name: "text" } } },
    procedures: {
      here: { input: { list: { "#": "place" } }, answer: { "#": "place" } },
    },
  });
  expect(() => codecsOf(unnamed)).toThrow(
    "a lazy codec reads the shape named nowhere, which no procedure's codec names: name it with shapeNamed where it is defined",
  );
});

test("two shapes named alike that differ are refused, so one name never hides a change", () => {
  const twice = {
    one: { input: shapeNamed("place", text), answer: text },
    other: { input: shapeNamed("place", list(text)), answer: text },
  };
  expect(() => codecsOf(twice)).toThrow(
    "two shapes go by the name place: name each one apart",
  );
});
