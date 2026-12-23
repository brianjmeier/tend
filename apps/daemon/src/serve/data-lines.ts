import {
  lineBetween,
  textsOf,
  type Lists,
  type Texts,
} from "../../../../packages/protocol/src/index";
import type { Clock } from "../../../../packages/world/src/index";
import type { Pulse } from "./pulse";

type Latest = {
  readonly sequence: number;
  readonly texts: Texts;
  whole: Uint8Array | null;
  took: number;
  readonly diffs: WeakMap<Texts, Uint8Array>;
};

const encoder = new TextEncoder();

export const dataLines = (
  pulse: Pulse,
  data: () => Lists,
  clock: Pick<Clock, "monotonic">,
  drew: (tookMs: number) => void,
): ((signal: AbortSignal) => AsyncGenerator<Uint8Array>) => {
  let latest: Latest | null = null;
  let streams = 0;

  const latestAt = (sequence: number): Latest => {
    if (latest === null || latest.sequence < sequence)
      latest = {
        sequence,
        texts: textsOf(data()),
        whole: null,
        took: 0,
        diffs: new WeakMap(),
      };
    return latest;
  };

  const lineFrom = (now: Latest, sent: Texts | null): Uint8Array => {
    if (sent === null) {
      if (now.whole === null)
        now.whole = encoder.encode(
          `${lineBetween(null, now.texts, now.sequence)}\n`,
        );
      return now.whole;
    }
    const kept = now.diffs.get(sent);
    if (kept !== undefined) return kept;
    const line = encoder.encode(
      `${lineBetween(sent, now.texts, now.sequence)}\n`,
    );
    now.diffs.set(sent, line);
    return line;
  };

  return async function* (signal) {
    let sent: Texts | null = null;
    let seen: number | null = pulse.sequence();
    streams += 1;
    try {
      while (seen !== null) {
        const from = clock.monotonic();
        const now = latestAt(seen);
        const line = lineFrom(now, sent);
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
