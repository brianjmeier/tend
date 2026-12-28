import { expect, test } from "bun:test";

import { seededRandom } from "../../world/src/fake";
import {
  packedFirst,
  PART_BOUND,
  packedReader,
  putTogether,
  takenApart,
  type Packed,
  type PackedFirst,
  type Shared,
} from "./packed";

const OWN = new Set(["name", "line", "n"]);
const PLAN = '{"n":[1,"two"]}';
const SHARED: Shared = new Map([
  [".one.line", [PLAN, '"Stack"']],
  [".one.name", ['"Stack"']],
]);
const apart = (line: string) =>
  takenApart(line, (name) => OWN.has(name), SHARED);

const CASES = 3_000;
const LETTERS = [
  "a",
  "0",
  "-",
  '"',
  "\\",
  "\n",
  "\u2028",
  ":",
  ",",
  "$&",
  "é",
  "🌿",
  "\ud800",
  "Stack",
];

const drawn = () => {
  const random = seededRandom(20261227n);
  const below = (n: number): number => {
    const bytes = new Uint8Array(4);
    random.fill(bytes);
    return new DataView(bytes.buffer).getUint32(0) % n;
  };
  const text = (): string =>
    Array.from({ length: below(6) }, () => LETTERS[below(LETTERS.length)]).join(
      "",
    );
  const value = (deep: number): unknown => {
    const kind = below(deep > 3 ? 5 : 7);
    if (kind === 0) return text();
    if (kind === 1) return below(2_000) - 1_000;
    if (kind === 2) return (below(2_000) - 1_000) * 10 ** (below(60) - 30);
    if (kind === 3) return below(2) === 0;
    if (kind === 4) return null;
    const each = Array.from({ length: below(4) }, () => value(deep + 1));
    return kind === 5
      ? each
      : Object.fromEntries(
          each.map((one) => [
            below(2) === 0 ? [...OWN][below(OWN.size)]! : text(),
            one,
          ]),
        );
  };
  return { value: () => value(0) };
};

test("any JSON taken apart goes together again as it was, letter for letter", () => {
  const draw = drawn();
  for (let at = 0; at < CASES; at += 1) {
    const line = `${JSON.stringify({ n: at, one: draw.value() })}\n`;
    const { frame, values } = apart(line);
    expect(putTogether({ frame, values })).toBe(line);
    expect(
      frame.replaceAll(/name|line|n|true|false|ull|[{}[\],:"0@\n]/g, ""),
    ).toBe("");
  }
});

test("the frame holds Tend's own names and nothing that was written: not a text, a number, or a name it does not know", () => {
  expect(
    apart(
      '{"name":"Moss \\"0\\"","n":-1.5e+3,"line":["",true,null],"rent":7}\n',
    ),
  ).toEqual({
    frame: '{"name":"","n":0,"line":["",true,null],"":0}\n',
    values: 'Moss \\"0\\"\n-1.5e+3\n\nrent\n7',
  });
});

test("a shared text crosses once, where it is first used, and after that as which one it was", () => {
  const line = `{"one":[{"line":${PLAN},"name":"Stack"},{"line":"Stack","name":"Stack"},{"line":${PLAN}}]}\n`;
  const { frame, values } = apart(line);
  expect({ frame, values }).toEqual({
    frame: '{"":[{"line":@,"name":@},{"line":@,"name":@},{"line":@}]}\n',
    values: `one\n${PLAN}\n"Stack"\n1\n1\n0`,
  });
  expect(putTogether({ frame, values })).toBe(line);
});

test("a text is shared only where it may be, and only when it is the whole of what stands there", () => {
  for (const one of [
    `{"n":${PLAN}}`,
    `{"line":[{"line":"Stack"}]}`,
    `{"line":"Stack "}`,
    `{"line":"a \\"Stack\\""}`,
    `{"line":{"n":[1,"two"],"name":""}}`,
    `{"Stack":"line"}`,
  ]) {
    const line = `{"one":[${one}]}`;
    const { frame, values } = apart(line);
    expect(frame).not.toContain("@");
    expect(putTogether({ frame, values })).toBe(line);
  }
});

test("a line that names a shared text it has not given is refused", () => {
  for (const values of ["0", "1\n0", '"Stack"\n1'])
    expect(() => putTogether({ frame: "[@,@]", values })).toThrow();
});

test("a short line may repeat its shared texts up to what a part may come to, and no further", () => {
  const text = JSON.stringify("x".repeat(PART_BOUND / 4 - 2));
  const usedTimes = (times: number) => () =>
    putTogether({
      frame: "@".repeat(times),
      values: [text, ...Array<string>(times - 1).fill("0")].join("\n"),
    }).length;
  expect(usedTimes(5)()).toBe(PART_BOUND + text.length);
  expect(usedTimes(6)).toThrow("too much");
});

test("a frame with more or fewer places than there are values is refused", () => {
  for (const values of ["1", "1\n2\n3"])
    expect(() => putTogether({ frame: '["",0]', values })).toThrow();
});

const PACKED: Packed = {
  bytes: Uint8Array.of(9, 8, 7, 10, 0, 255),
  length: 900,
  values: new TextEncoder().encode("Moss\n1"),
};
const AFTER = '{"n":1}\n';

test("however a packed stream is cut into pieces, its reader gives the first line whole and everything after it", () => {
  const whole = Buffer.concat([packedFirst(PACKED), Buffer.from(AFTER)]);
  for (let size = 1; size <= whole.length; size += 1) {
    const read = packedReader();
    const after: number[] = [];
    let packed: Packed | null = null;
    for (let at = 0; at < whole.length; at += size) {
      const piece = whole.subarray(at, at + size);
      const first: PackedFirst | "unusable" | null =
        packed === null ? read(piece) : null;
      if (packed !== null) after.push(...piece);
      else if (first !== null && first !== "unusable") {
        packed = first.packed;
        after.push(...first.rest);
      }
    }
    expect([packed, new TextDecoder().decode(Uint8Array.from(after))]).toEqual([
      PACKED,
      AFTER,
    ]);
  }
});

test("a first line that says any part of it is longer than one may be is unusable as soon as its head is here", () => {
  const says = (...lengths: readonly [number, number, number]) => {
    const head = new Uint8Array(12);
    lengths.forEach((one, at) =>
      new DataView(head.buffer).setUint32(4 * at, one),
    );
    return packedReader()(head);
  };
  const over = PART_BOUND + 1;
  expect([
    says(over, 1, 1),
    says(1, over, 1),
    says(1, 1, over),
    says(1, 0, 1),
    says(PART_BOUND, PART_BOUND, PART_BOUND),
  ]).toEqual(["unusable", "unusable", "unusable", "unusable", null]);
});

test("what the packed stream's path carries stays the same byte for byte, since older phones and computers read it by the same path", () => {
  expect([...packedFirst(PACKED)]).toEqual([
    ...[0, 0, 0, 6],
    ...[0, 0, 3, 132],
    ...[0, 0, 0, 6],
    ...[9, 8, 7, 10, 0, 255],
    ...[77, 111, 115, 115, 10, 49],
  ]);
});
