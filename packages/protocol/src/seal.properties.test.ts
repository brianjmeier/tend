import { describe, expect, test } from "bun:test";

import { FAKE_START, fakeWorld, seededRandom } from "../../world/src/fake";
import type { Random } from "../../world/src/index";
import { LINE_PIECE_BYTES, linePieces } from "./phone";
import { ROUTE_FRAME_BOUND } from "./relay";
import {
  SEAL_FRAME_BOUND,
  SEAL_STEP_ABOVE,
  SEAL_STEPS,
  SEAL_TAG_BYTES,
  decodePlain,
  type Seal,
} from "./seal";
import { shaken } from "../test-support/handshake";

const SEED = 20261204n;

type Draw = {
  readonly below: (n: number) => number;
  readonly pick: <T>(from: readonly T[]) => T;
  readonly coin: () => boolean;
  readonly random: Random;
};

const drawing = (random: Random): Draw => {
  const below = (n: number): number => {
    const bytes = new Uint8Array(4);
    random.fill(bytes);
    return new DataView(bytes.buffer).getUint32(0, true) % n;
  };
  return {
    below,
    pick: (from) => from[below(from.length)]!,
    coin: () => below(2) === 0,
    random,
  };
};

const PADDED_BOUND = SEAL_FRAME_BOUND + 1;
const ABOVE = Array.from(
  { length: Math.floor((PADDED_BOUND - 1) / SEAL_STEP_ABOVE) },
  (_, at) => (at + 1) * SEAL_STEP_ABOVE,
);
const BUCKETS: readonly number[] = [
  ...SEAL_STEPS,
  ...ABOVE.filter((step) => step > SEAL_STEPS[SEAL_STEPS.length - 1]!),
  PADDED_BOUND,
];

const bucketOf = (plain: number): number =>
  BUCKETS.find((bucket) => plain + 1 <= bucket)!;

const EDGES = [
  0,
  1,
  254,
  255,
  256,
  1022,
  1023,
  1024,
  4094,
  4095,
  4096,
  16383,
  16384,
  16385,
  65535,
  65536,
  PADDED_BOUND - SEAL_STEP_ABOVE,
  SEAL_FRAME_BOUND - 1,
  SEAL_FRAME_BOUND,
];

const lengthDrawn = (draw: Draw): number => {
  const roll = draw.below(4);
  if (roll === 0) return draw.pick(EDGES);
  if (roll === 1) return draw.below(300);
  if (roll === 2) return draw.below(20_000);
  return draw.below(70_000);
};

const TAILS = [[], [0], [0x80], [0x80, 0, 0], [0, 0x80]] as const;

const plainDrawn = (draw: Draw, length: number): Uint8Array => {
  const plain = new Uint8Array(length);
  if (length <= 4_096) draw.random.fill(plain);
  if (length > 4_096) plain.fill(draw.below(256));
  const tail = draw.pick(TAILS);
  plain.set(tail.slice(0, length), Math.max(0, length - tail.length));
  return plain;
};

const opened = async (): Promise<{
  readonly phone: Seal;
  readonly daemon: Seal;
}> => {
  const crypto = fakeWorld(FAKE_START).world.crypto;
  return shaken(crypto, await crypto.mint("agree"));
};

const sameBytes = (one: Uint8Array, other: Uint8Array): boolean =>
  one.length === other.length && one.every((byte, at) => byte === other[at]);

describe("a seal, over drawn frames", () => {
  test("whatever was sealed, at any length up to what the seal carries, opens as it was, in either direction", async () => {
    const draw = drawing(seededRandom(SEED));
    const { phone, daemon } = await opened();
    const broken: { readonly length: number; readonly from: string }[] = [];
    for (let at = 0; at < 300; at += 1) {
      const plain = plainDrawn(draw, lengthDrawn(draw));
      const [sender, hearer, from] = draw.coin()
        ? [phone, daemon, "phone"]
        : [daemon, phone, "daemon"];
      const heard = await hearer.open(await sender.seal(plain));
      if (!sameBytes(heard, plain)) broken.push({ length: plain.length, from });
    }
    expect(broken).toEqual([]);
  });

  test("a sealed frame's length is its plain length's bucket, whatever its bytes", async () => {
    const draw = drawing(seededRandom(SEED + 1n));
    const { phone } = await opened();
    const wrong: { readonly length: number; readonly sealed: number }[] = [];
    for (let at = 0; at < 300; at += 1) {
      const length = lengthDrawn(draw);
      const sealed =
        (await phone.seal(plainDrawn(draw, length))).length - SEAL_TAG_BYTES;
      if (sealed !== bucketOf(length)) wrong.push({ length, sealed });
    }
    expect(wrong).toEqual([]);
  });

  test("the buckets grow with the plain length and the largest fits a relay frame", () => {
    const lengths = Array.from(
      { length: SEAL_FRAME_BOUND / 997 },
      (_, at) => at * 997,
    )
      .concat(EDGES)
      .sort((one, other) => one - other);
    const buckets = lengths.map(bucketOf);
    expect(
      buckets.filter((bucket, at) => at > 0 && bucket < buckets[at - 1]!),
    ).toEqual([]);
    expect([
      bucketOf(SEAL_FRAME_BOUND) + SEAL_TAG_BYTES,
      ROUTE_FRAME_BOUND,
    ]).toEqual([ROUTE_FRAME_BOUND, ROUTE_FRAME_BOUND]);
  });

  test("a frame one byte past what the seal carries is refused, not cut", async () => {
    const { phone } = await opened();
    await expect(
      phone.seal(new Uint8Array(SEAL_FRAME_BOUND + 1)),
    ).rejects.toThrow("a frame larger than the seal carries");
  });
});

describe("a line's body cut into pieces, over drawn lengths", () => {
  const draw = drawing(seededRandom(SEED + 2n));
  const bodies = Array.from({ length: 40 }, () =>
    plainDrawn(
      draw,
      draw.pick([
        0,
        1,
        LINE_PIECE_BYTES - 6,
        LINE_PIECE_BYTES - 5,
        LINE_PIECE_BYTES,
        draw.below(3 * LINE_PIECE_BYTES),
      ]),
    ),
  );

  test("the pieces rejoined are the body, each under the chunk id it was given", () => {
    const wrong = bodies.flatMap((body, id) => {
      const chunks = linePieces(id, body).map(decodePlain);
      const ids = chunks.map((chunk) =>
        chunk?.kind === "chunk" ? chunk.id : -1,
      );
      const joined = new Uint8Array(
        chunks.reduce(
          (total, chunk) =>
            total + (chunk?.kind === "chunk" ? chunk.data.length : 0),
          0,
        ),
      );
      chunks.reduce((at, chunk) => {
        if (chunk?.kind === "chunk") joined.set(chunk.data, at);
        return at + (chunk?.kind === "chunk" ? chunk.data.length : 0);
      }, 0);
      return ids.every((one) => one === id) && sameBytes(joined, body)
        ? []
        : [body.length];
    });
    expect(wrong).toEqual([]);
  });

  test("every piece seals into a line piece's bytes at most, and only the last is short", () => {
    const wrong = bodies.flatMap((body) => {
      const pieces = linePieces(0, body);
      const sizes = pieces.map((piece) => bucketOf(piece.length));
      const shortBeforeLast = pieces
        .slice(0, -1)
        .some((piece) => bucketOf(piece.length) < LINE_PIECE_BYTES);
      return sizes.every((size) => size <= LINE_PIECE_BYTES) && !shortBeforeLast
        ? []
        : [body.length];
    });
    expect(wrong).toEqual([]);
  });
});
