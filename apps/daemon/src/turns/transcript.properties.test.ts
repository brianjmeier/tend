import { describe, expect, test } from "bun:test";

import type { Random } from "../../../../packages/world/src/index";
import {
  FAKE_START,
  manualClock,
  memFiles,
  seededRandom,
} from "../../../../packages/world/src/fake";
import {
  SEGMENT_BYTES,
  type TurnEdge,
} from "../../../../packages/protocol/src/index";
import { KEPT_BYTES, kept } from "./caps";
import {
  lastEdge,
  rowLine,
  transcript,
  WHOLES_BYTES,
  type Edge,
  type Last,
  type TurnRow,
} from "./transcript";

const PATH = "/tend/turns/t-builder/rows.ndjson";
const SEED = 20261204n;
const WHOLE = { kind: "whole" } as const;

type Draw = {
  readonly below: (n: number) => number;
  readonly pick: <T>(from: readonly T[]) => T;
  readonly coin: () => boolean;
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
  };
};

const at = (seconds: number): string =>
  new Date(FAKE_START + seconds * 1_000).toISOString();

const WORDS = [
  "build the shelf",
  "é",
  "naïve café",
  "😀 done",
  "日本語の行",
  "a\nb",
  " ",
] as const;

type Meaning =
  | { readonly kind: "edge"; readonly edge: Edge }
  | { readonly kind: "bound"; readonly at: string }
  | { readonly kind: "neither" };

type Line = { readonly text: string; readonly meaning: Meaning };

const NEITHER: Meaning = { kind: "neither" };

const EDGES: readonly TurnEdge[] = ["opened", "ended", "stopped"];

const rowsOf = (draw: Draw): readonly TurnRow[] => {
  const words = draw.pick(WORDS);
  return [
    {
      kind: "person",
      words: `${words} "kind":"turn"`,
      id: null,
      files: [],
      pointed: [],
      how: { kind: "typed", from: "here" },
    },
    { kind: "mail", from: { kind: "tend" }, words, about: { kind: "nothing" } },
    { kind: "agent", words, ended: WHOLE },
    { kind: "turn", edge: draw.pick(EDGES) },
    { kind: "startedOver" },
  ];
};

const meaningOf = (row: TurnRow, seconds: number): Meaning => {
  if (row.kind === "turn")
    return { kind: "edge", edge: { edge: row.edge, at: at(seconds) } };
  return row.kind === "startedOver"
    ? { kind: "bound", at: at(seconds) }
    : NEITHER;
};

const lineDrawn = (draw: Draw): Line => {
  const roll = draw.below(7);
  if (roll === 5)
    return {
      text: `{"at":"${draw.pick(WORDS)}", not json}\n`,
      meaning: NEITHER,
    };
  if (roll === 6) return { text: "\n", meaning: NEITHER };
  const row = rowsOf(draw)[roll]!;
  const seconds = draw.below(20);
  return { text: rowLine(at(seconds), row), meaning: meaningOf(row, seconds) };
};

const forwardOracle = (lines: readonly Line[], bytes: number): Last => {
  const last = lines
    .filter((line) => line.meaning.kind !== "neither")
    .at(-1)?.meaning;
  if (last?.kind === "edge") return { kind: "edge", edge: last.edge };
  if (last?.kind === "bound") return { kind: "fresh", at: last.at };
  return bytes > 0 ? { kind: "unmarked" } : { kind: "none" };
};

const conversationDrawn = (
  draw: Draw,
): { readonly bytes: Uint8Array; readonly lines: readonly Line[] } => {
  const lines = Array.from({ length: draw.below(12) }, () => lineDrawn(draw));
  const whole = new TextEncoder().encode(
    lines.map((line) => line.text).join(""),
  );
  const torn = new TextEncoder().encode(lineDrawn(draw).text);
  const tail = draw.coin()
    ? torn.subarray(0, draw.below(Math.max(1, torn.length - 1)))
    : new Uint8Array();
  const bytes = new Uint8Array(whole.length + tail.length);
  bytes.set(whole);
  bytes.set(tail, whole.length);
  return { bytes, lines };
};

describe("a conversation's last turn edge, over drawn conversations", () => {
  test("any chunk size gives what one whole read gives, and both give what a forward scan gives", async () => {
    const draw = drawing(seededRandom(SEED));
    const wrong: unknown[] = [];
    for (let one = 0; one < 150; one += 1) {
      const { bytes, lines } = conversationDrawn(draw);
      const files = memFiles();
      await files.writePrivate(PATH, bytes);
      const expected = JSON.stringify(forwardOracle(lines, bytes.length));
      const chunks = [
        1 + draw.below(4),
        1 + draw.below(64),
        1 + draw.below(bytes.length + 2),
        bytes.length + 1,
      ];
      const found = await Promise.all(
        chunks.map((chunk) => lastEdge(files, PATH, chunk)),
      );
      if (found.some((answer) => JSON.stringify(answer) !== expected))
        wrong.push({
          text: new TextDecoder().decode(bytes),
          chunks,
          found,
          expected,
        });
    }
    expect(wrong).toEqual([]);
  });
});

const PIECES = ["a", "é", "€", "😀", "\n", "日"] as const;

const textDrawn = (draw: Draw): string => {
  const runs: string[] = [];
  let bytes = 0;
  const target = KEPT_BYTES + SEGMENT_BYTES + draw.below(2 * SEGMENT_BYTES);
  while (bytes < target) {
    const piece = draw.pick(PIECES);
    const run = piece.repeat(1 + draw.below(SEGMENT_BYTES / 4));
    runs.push(run);
    bytes += new TextEncoder().encode(run).length;
  }
  return runs.join("");
};

describe("the whole of a cut text, read in segments, over drawn texts", () => {
  test("no segment splits a character or passes 64 KiB, and the segments rejoined are the text", async () => {
    const draw = drawing(seededRandom(SEED + 1n));
    const wrong: unknown[] = [];
    for (let one = 0; one < 6; one += 1) {
      const whole = textDrawn(draw);
      const made = kept(whole);
      const store = transcript(
        memFiles(),
        manualClock(FAKE_START),
        PATH,
        WHOLES_BYTES,
      );
      const [row] = await store.keep([
        {
          row: {
            kind: "tool",
            tool: "read",
            called: {
              kind: "program",
              does: "read",
              title: "read",
              gist: "",
              served: null,
            },
            input: { kind: "unsaid" },
            output: made.text,
            outcome: { kind: "done" },
            cut: made.cut,
            edits: { files: [], cut: WHOLE, added: 0, removed: 0 },
          },
          wholes:
            made.whole === null ? [] : [{ part: "output", text: made.whole }],
        },
      ]);
      const segments: string[] = [];
      let from: number | null = 0;
      while (from !== null) {
        const read = await store.whole(row!.n, "output", from);
        if (read.kind === "refused") throw new Error(read.why);
        segments.push(read.segment.text);
        from = read.segment.next;
      }
      const oversized = segments.filter(
        (segment) => new TextEncoder().encode(segment).length > SEGMENT_BYTES,
      );
      const broken = segments.filter((segment) => segment.includes("�"));
      if (segments.join("") !== whole || oversized.length + broken.length > 0)
        wrong.push({
          length: whole.length,
          segments: segments.length,
          oversized: oversized.length,
          broken: broken.length,
        });
    }
    expect(wrong).toEqual([]);
  });
});
