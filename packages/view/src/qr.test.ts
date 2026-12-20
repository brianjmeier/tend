import { describe, expect, test } from "bun:test";

import {
  QR_BLOCKS_M,
  qrByteCapacity,
  qrCodeOf,
  qrDataPath,
  qrErrorCodewords,
  qrFormatBits,
  qrFunctionGrid,
  qrMasked,
  qrVersionBits,
  type QrCode,
} from "./qr";

const binary = (value: number, length: number): string =>
  value.toString(2).padStart(length, "0");

const FORMAT_FIRST: readonly (readonly [number, number])[] = [
  [8, 0],
  [8, 1],
  [8, 2],
  [8, 3],
  [8, 4],
  [8, 5],
  [8, 7],
  [8, 8],
  [7, 8],
  [5, 8],
  [4, 8],
  [3, 8],
  [2, 8],
  [1, 8],
  [0, 8],
];

const maskRead = (code: QrCode): number => {
  const bits = FORMAT_FIRST.reduce(
    (value, [x, y], at) => value | ((code.dark[y]![x] ? 1 : 0) << at),
    0,
  );
  return (
    [0, 1, 2, 3, 4, 5, 6, 7].find((mask) => qrFormatBits(mask) === bits) ?? -1
  );
};

const deinterleaved = (
  codewords: readonly number[],
  version: number,
): number[] => {
  const { groups } = QR_BLOCKS_M[version - 1]!;
  const sizes = groups.flatMap(([count, data]) =>
    Array<number>(count).fill(data),
  );
  const blocks = sizes.map(() => [] as number[]);
  let at = 0;
  for (let i = 0; i < Math.max(...sizes); i += 1) {
    sizes.forEach((size, block) => {
      if (i < size) {
        blocks[block]!.push(codewords[at]!);
        at += 1;
      }
    });
  }
  return blocks.flat();
};

const decoded = (code: QrCode): string => {
  const mask = maskRead(code);
  const path = qrDataPath(qrFunctionGrid(code.version));
  const bits = path.map(([x, y]) =>
    code.dark[y]![x] !== qrMasked(mask, x, y) ? 1 : 0,
  );
  const codewords: number[] = [];
  for (let at = 0; at + 8 <= bits.length; at += 8)
    codewords.push(
      bits
        .slice(at, at + 8)
        .reduce((byte: number, bit) => (byte << 1) | bit, 0),
    );
  const data = deinterleaved(codewords, code.version);
  const stream = data.flatMap((byte) => binary(byte, 8).split("").map(Number));
  const read = (from: number, length: number): number =>
    stream
      .slice(from, from + length)
      .reduce((value, bit) => value * 2 + bit, 0);
  const countLength = code.version < 10 ? 8 : 16;
  const length = read(4, countLength);
  const bytes = Array.from({ length }, (_, at) =>
    read(4 + countLength + at * 8, 8),
  );
  return read(0, 4) === 0b0100
    ? new TextDecoder().decode(Uint8Array.from(bytes))
    : "";
};

describe("the parts of a QR code, against published vectors", () => {
  test("Reed-Solomon error words for HELLO WORLD at version 1-M", () => {
    expect(
      qrErrorCodewords(
        [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17],
        10,
      ),
    ).toEqual([196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  });

  test("the format bits of level M for each mask", () => {
    expect(
      [0, 1, 2, 3, 4, 5, 6, 7].map((mask) => binary(qrFormatBits(mask), 15)),
    ).toEqual([
      "101010000010010",
      "101000100100101",
      "101111001111100",
      "101101101001011",
      "100010111111001",
      "100000011001110",
      "100111110010111",
      "100101010100000",
    ]);
  });

  test("the version bits of versions 7 to 10", () => {
    expect(
      [7, 8, 9, 10].map((version) => binary(qrVersionBits(version), 18)),
    ).toEqual([
      "000111110010010100",
      "001000010110111100",
      "001001101010011001",
      "001010010011010011",
    ]);
  });

  test("how many bytes each version holds at level M", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(qrByteCapacity)).toEqual([
      14, 26, 42, 62, 84, 106, 122, 152, 180, 213,
    ]);
  });
});

describe("a whole code", () => {
  const PAIRING =
    "tend://pair?relay=https%3A%2F%2Frelay.example&route=abcdefghijklmnopqrstuvwxyz&code=ABCD2345&seal=abcdefghijklmnopqrstuvwxyz234567";

  test("text of each length reads back from the code drawn, in the smallest version that holds it", () => {
    const texts = [
      "a",
      "x".repeat(26),
      PAIRING,
      "y".repeat(180),
      "z".repeat(213),
    ];
    const codes = texts.map((text) => qrCodeOf(text)!);
    expect([codes.map((code) => code.version), codes.map(decoded)]).toEqual([
      [1, 2, 8, 9, 10],
      texts,
    ]);
  });

  test("the finder patterns sit in three corners, the timing lines alternate, and the dark module is set", () => {
    const code = qrCodeOf(PAIRING)!;
    const ring = (cx: number, cy: number): boolean[] =>
      [-3, -2, -1, 0, 1, 2, 3].map((d) => code.dark[cy + d]![cx]!);
    const finder = [true, false, true, true, true, false, true];
    const last = code.size - 4;
    const timing = Array.from(
      { length: code.size - 16 },
      (_, at) => code.dark[6]![8 + at]!,
    );
    expect([
      ring(3, 3),
      ring(last, 3),
      ring(3, last),
      timing.every((dark, at) => dark === (at % 2 === 0)),
      code.dark[code.size - 8]![8],
    ]).toEqual([finder, finder, finder, true, true]);
  });

  test("text longer than version 10 holds is no code", () => {
    expect(qrCodeOf("w".repeat(214))).toBeNull();
  });
});
