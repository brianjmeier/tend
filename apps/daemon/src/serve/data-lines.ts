import { deflateRawSync } from "node:zlib";

import whole from "../../../../packages/protocol/fixtures/data.json";
import {
  lineBetween,
  textsOf,
  type Lists,
  type Texts,
} from "../../../../packages/protocol/src/index";
import {
  packedFirst,
  takenApart,
  type Shared,
} from "../../../../packages/protocol/src/packed";
import type { StartingBoard } from "../../../../packages/tend/src/starts";
import type { Clock } from "../../../../packages/world/src/index";
import type { Pulse } from "./pulse";

type Latest = {
  readonly sequence: number;
  readonly raw: Lists;
  readonly texts: Texts;
  whole: Uint8Array | null;
  packed: Uint8Array | null;
  took: number;
  readonly diffs: WeakMap<Texts, Uint8Array>;
};

const textsReusing = (
  next: Lists,
  prevRaw: Lists | null,
  prevTexts: Texts | null,
): Texts => {
  if (prevRaw === null || prevTexts === null) return textsOf(next);
  const out: Record<string, readonly string[]> = {};
  for (const part in next) {
    if (!Object.hasOwn(next, part)) continue;
    const nextItems = next[part]!;
    const prevItems = Object.hasOwn(prevRaw, part) ? prevRaw[part] : undefined;
    const prevPartTexts = Object.hasOwn(prevTexts, part)
      ? prevTexts[part]
      : undefined;
    if (prevItems === nextItems && prevPartTexts !== undefined) {
      if (part === "__proto__")
        Object.defineProperty(out, part, {
          value: prevPartTexts,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      else out[part] = prevPartTexts;
      continue;
    }
    const len = nextItems.length;
    const arr = new Array<string>(len);
    for (let i = 0; i < len; i += 1) {
      const item = nextItems[i];
      arr[i] =
        prevItems !== undefined &&
        prevPartTexts !== undefined &&
        i < prevItems.length &&
        prevItems[i] === item
          ? prevPartTexts[i]!
          : JSON.stringify(item);
    }
    if (part === "__proto__")
      Object.defineProperty(out, part, {
        value: arr,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    else out[part] = arr;
  }
  return out;
};

const encoder = new TextEncoder();

export type FirstLine = "plain" | "packed";

const namesIn = (value: unknown): readonly string[] => {
  if (typeof value !== "object" || value === null) return [];
  const under = Object.values(value).flatMap(namesIn);
  return Array.isArray(value) ? under : [...Object.keys(value), ...under];
};

/** The names Tend gives to the parts of its gardens, as the wire's own sample has them. */
const OWN_NAMES: ReadonlySet<string> = new Set([
  "kind",
  "sequence",
  "data",
  ...namesIn(whole),
]);

/** Most Tendies keep the board they started with. Sizes then tell that nobody has written on it, and never what anyone wrote. */
const sharedBoards = (boards: readonly StartingBoard[]): Shared =>
  new Map([
    [
      ".data.tendies.board.template",
      boards.map(({ layout }) => JSON.stringify(layout)),
    ],
    [
      ".data.descriptions.text",
      boards.flatMap(({ program }) =>
        program === null ? [] : [JSON.stringify(program)],
      ),
    ],
  ]);

const packedOf = (line: string, shared: Shared): Uint8Array => {
  const { frame, values } = takenApart(
    line,
    (name) => OWN_NAMES.has(name),
    shared,
  );
  const plain = encoder.encode(frame);
  return packedFirst({
    bytes: deflateRawSync(plain),
    length: plain.length,
    values: encoder.encode(values),
  });
};

export const dataLines = (
  pulse: Pulse,
  data: () => Lists,
  startingBoards: () => readonly StartingBoard[],
  clock: Pick<Clock, "monotonic">,
  drew: (tookMs: number) => void,
): ((first: FirstLine, signal: AbortSignal) => AsyncGenerator<Uint8Array>) => {
  let latest: Latest | null = null;
  let streams = 0;

  const latestAt = (sequence: number): Latest => {
    if (latest === null || latest.sequence < sequence) {
      const nextRaw = data();
      latest = {
        sequence,
        raw: nextRaw,
        texts: textsReusing(
          nextRaw,
          latest?.raw ?? null,
          latest?.texts ?? null,
        ),
        whole: null,
        packed: null,
        took: 0,
        diffs: new WeakMap(),
      };
    }
    return latest;
  };

  const firstFrom = (first: FirstLine, now: Latest): Uint8Array => {
    const line = (): string =>
      `${lineBetween(null, now.texts, now.sequence)}\n`;
    return first === "packed"
      ? (now.packed ??= packedOf(line(), sharedBoards(startingBoards())))
      : (now.whole ??= encoder.encode(line()));
  };

  const lineFrom = (
    first: FirstLine,
    now: Latest,
    sent: Texts | null,
  ): Uint8Array => {
    if (sent === null) return firstFrom(first, now);
    const kept = now.diffs.get(sent);
    if (kept !== undefined) return kept;
    const line = encoder.encode(
      `${lineBetween(sent, now.texts, now.sequence)}\n`,
    );
    now.diffs.set(sent, line);
    return line;
  };

  return async function* (first, signal) {
    let sent: Texts | null = null;
    let seen: number | null = pulse.sequence();
    streams += 1;
    try {
      while (seen !== null) {
        const from = clock.monotonic();
        const now = latestAt(seen);
        const line = lineFrom(first, now, sent);
        now.took += clock.monotonic() - from;
        drew(now.took);
        yield line;
        sent = now.texts;
        seen = await pulse.after(now.sequence, signal);
      }
    } finally {
      streams -= 1;
      if (streams === 0) drew(0);
    }
  };
};
