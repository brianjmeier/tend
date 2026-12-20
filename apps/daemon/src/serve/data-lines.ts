import {
  lineBetween,
  textsOf,
  type Lists,
  type Texts,
} from "../../../../packages/protocol/src/index";
import type { Pulse } from "./pulse";

type Latest = {
  readonly sequence: number;
  readonly texts: Texts;
  whole: Uint8Array | null;
  readonly diffs: WeakMap<Texts, Uint8Array>;
};

const encoder = new TextEncoder();

export const dataLines = (
  pulse: Pulse,
  data: () => Lists,
): ((signal: AbortSignal) => AsyncGenerator<Uint8Array>) => {
  let latest: Latest | null = null;

  const latestAt = (sequence: number): Latest => {
    if (latest === null || latest.sequence < sequence)
      latest = {
        sequence,
        texts: textsOf(data()),
        whole: null,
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
    while (seen !== null) {
      const now = latestAt(seen);
      yield lineFrom(now, sent);
      sent = now.texts;
      seen = await pulse.after(now.sequence, signal);
    }
  };
};
