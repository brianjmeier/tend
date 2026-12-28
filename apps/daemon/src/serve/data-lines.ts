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
} from "../../../../packages/protocol/src/packed";
import type { Clock } from "../../../../packages/world/src/index";
import type { Pulse } from "./pulse";

type Latest = {
  readonly sequence: number;
  readonly texts: Texts;
  whole: Uint8Array | null;
  packed: Uint8Array | null;
  took: number;
  readonly diffs: WeakMap<Texts, Uint8Array>;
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

const packedOf = (line: string): Uint8Array => {
  const { frame, values } = takenApart(line, (name) => OWN_NAMES.has(name));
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
  clock: Pick<Clock, "monotonic">,
  drew: (tookMs: number) => void,
): ((first: FirstLine, signal: AbortSignal) => AsyncGenerator<Uint8Array>) => {
  let latest: Latest | null = null;
  let streams = 0;

  const latestAt = (sequence: number): Latest => {
    if (latest === null || latest.sequence < sequence)
      latest = {
        sequence,
        texts: textsOf(data()),
        whole: null,
        packed: null,
        took: 0,
        diffs: new WeakMap(),
      };
    return latest;
  };

  const firstFrom = (first: FirstLine, now: Latest): Uint8Array => {
    const line = (): string =>
      `${lineBetween(null, now.texts, now.sequence)}\n`;
    return first === "packed"
      ? (now.packed ??= packedOf(line()))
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
