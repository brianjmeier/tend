import { describe, expect, test } from "bun:test";

import {
  TERMINAL_CHUNK_BYTES,
  TERMINAL_OUTPUT_BOUND,
} from "../../../../packages/protocol/src/index";
import { seededRandom } from "../../../../packages/world/src/fake";
import type { Random } from "../../../../packages/world/src/index";
import { backlog } from "./backlog";

const bytes = (words: string): Uint8Array => new TextEncoder().encode(words);

const randomBytes = (random: Random, length: number): Uint8Array => {
  const made = new Uint8Array(length);
  random.fill(made);
  return made;
};

const byteOf = (random: Random): number => randomBytes(random, 1)[0]!;

const taken = (from: ReturnType<typeof backlog>): string =>
  Buffer.concat(from.take()).toString();

const NOTICE =
  /^\x18\x1b\(B\x1b\[m((?:\x1b\[\?\d+[hl])*)\r\n\[Tend skipped ([\d,]+) KB of output here, which came faster than this screen could show it\.\]\r\n/;

const FLOOD = "x".repeat(99) + "\n";
const flood = bytes(FLOOD.repeat(TERMINAL_OUTPUT_BOUND / 50));

const afterFlood = (
  before: readonly string[],
): { readonly modes: string; readonly rest: string } => {
  const kept = backlog();
  before.forEach((one) => kept.add(bytes(one)));
  kept.add(flood);
  const said = taken(kept);
  const [notice, modes] = NOTICE.exec(said)!;
  return { modes: modes!, rest: said.slice(notice.length) };
};

describe("output its viewer has not read yet", () => {
  test("comes back whole, in order and in pieces of at most 8192 bytes, as long as it fits", () => {
    const random = seededRandom(7n);
    for (let run = 0; run < 100; run += 1) {
      const kept = backlog();
      const printed: Uint8Array[] = [];
      let size = 0;
      while (true) {
        const next = randomBytes(random, 1 + (byteOf(random) << (run % 8)));
        if (size + next.length > TERMINAL_OUTPUT_BOUND || printed.length > 40)
          break;
        size += next.length;
        printed.push(next);
        kept.add(next);
      }
      const chunks = kept.take();
      expect(Buffer.concat(chunks).equals(Buffer.concat(printed))).toBe(true);
      expect(
        chunks.every((chunk) => chunk.length <= TERMINAL_CHUNK_BYTES),
      ).toBe(true);
      expect([kept.isEmpty(), kept.take()]).toEqual([true, []]);
    }
  });

  test("keeps only the newest whole lines past its bound, however it was cut, and says how much is gone", () => {
    const random = seededRandom(11n);
    const lines = Array.from({ length: 40_000 }, (_, at) => `row ${at} é👩‍👧\n`);
    const all = bytes(lines.join(""));
    for (let run = 0; run < 10; run += 1) {
      const kept = backlog();
      for (let at = 0; at < all.length;) {
        const size = 1 + byteOf(random) * (run + 1);
        kept.add(all.subarray(at, at + size));
        at += size;
      }
      const said = taken(kept);
      const [notice, , skipped] = NOTICE.exec(said)!;
      const rest = said.slice(notice.length);
      const first = lines.indexOf(`${rest.slice(0, rest.indexOf("\n"))}\n`);
      expect(rest).toBe(lines.slice(first).join(""));
      const left = bytes(rest).length;
      expect(left).toBeLessThanOrEqual(TERMINAL_OUTPUT_BOUND);
      expect(left).toBeGreaterThan(
        TERMINAL_OUTPUT_BOUND - 2 * TERMINAL_CHUNK_BYTES,
      );
      expect(Number(skipped!.replaceAll(",", ""))).toBe(
        Math.ceil((all.length - left) / 1024),
      );
    }
  });

  test("a million single letters stay in few pieces", () => {
    const kept = backlog();
    const letter = bytes("a");
    for (let at = 0; at < 100_000; at += 1) kept.add(letter);
    expect(kept.take().length).toBeLessThan(20);
  });

  test("speaks of one gap once", () => {
    const kept = backlog();
    kept.add(flood);
    expect(taken(kept)).toMatch(NOTICE);
    kept.add(bytes("next\n"));
    expect(taken(kept)).toBe("next\n");
  });

  test("starts at a sequence or a whole letter where no line ends", () => {
    for (const [printed, start] of [
      ["é", "é"],
      ["\x1b[38;5;31mword ", "\x1b[38;5;31mword "],
    ] as const) {
      const kept = backlog();
      kept.add(bytes(printed.repeat(TERMINAL_OUTPUT_BOUND)));
      const said = taken(kept);
      const rest = said.slice(NOTICE.exec(said)![0].length);
      expect(rest).toStartWith(start);
      expect(rest).not.toContain("\ufffd");
    }
  });
});

describe("what a program had set and the viewer never read", () => {
  test.each([
    ["\x1b[?1049l\x1b[?25h", "\x1b[?1049l\x1b[?25h"],
    ["\x1b[?1049h\x1b[?25l then \x1b[?1049l", "\x1b[?25l\x1b[?1049l"],
    ["\x1b[?1000;1006h", "\x1b[?1000h\x1b[?1006h"],
    ["\x1b[?2026h", "\x1b[?2026h"],
    ["\x1b[?31337h\x1b[?12l\x1b[31m\x1b]0;title\x07", ""],
    ["plain words", ""],
  ])("%j is set again before the notice", (printed, modes) => {
    expect(afterFlood([printed]).modes).toBe(modes);
  });

  test("is known however its sequence was cut", () => {
    const sequence = "\x1b[?1049;25l";
    const filler = "y".repeat(TERMINAL_CHUNK_BYTES);
    for (let cut = 1; cut < sequence.length; cut += 1) {
      const lead = filler.slice(cut);
      expect(
        afterFlood([
          lead + sequence.slice(0, cut),
          sequence.slice(cut) + filler,
        ]).modes,
      ).toBe("\x1b[?1049l\x1b[?25l");
    }
  });

  test("is known when it stood in the piece that is cut to a whole line", () => {
    const kept = backlog();
    kept.add(bytes("z".repeat(TERMINAL_CHUNK_BYTES)));
    kept.add(bytes(`\x1b[?25l${"q".repeat(1_000)}\nfirst\n`));
    kept.add(bytes("w".repeat(TERMINAL_OUTPUT_BOUND - 1_100)));
    const said = taken(kept);
    const [notice, modes] = NOTICE.exec(said)!;
    expect(modes).toBe("\x1b[?25l");
    expect(said.slice(notice.length)).toStartWith("first\n");
  });
});
