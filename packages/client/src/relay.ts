import {
  HEALTH_PATH,
  type LineMethod,
  type ProcedureName,
} from "../../protocol/src/index";
import { LINE_REQUEST_BYTES_BOUND } from "../../protocol/src/phone";
import type { WireOurs } from "../../protocol/src/wire";
import type { Clock, KeyPair } from "../../world/src/index";
import {
  answerOf,
  parsedJson,
  readingData,
  readingLive,
  readingTerminal,
  refusal,
  refusedWords,
  type Client,
  type Read,
} from "./index";
import {
  LINE_DOWN,
  openLine,
  UNANSWERED,
  wholeOf,
  type Down,
  type Handed,
  type Met,
  type Opening,
  type Place,
  type Reach,
  type SealedLine,
  type Stage,
} from "./sealed";

export const FIRST_RUNG_MS = 1_000;
export const LAST_RUNG_MS = 30_000;
export const CHECK_MS = 5_000;
export const STEADY_MS = 10_000;

export type Sealed = Place & { readonly key: KeyPair };

export type RelayState =
  | { readonly kind: "dialling"; readonly attempt: number }
  | { readonly kind: "sealing"; readonly attempt: number }
  | { readonly kind: "proving"; readonly attempt: number }
  | { readonly kind: "up"; readonly computer: string }
  | {
      readonly kind: "waiting";
      readonly down: Exclude<Down, { readonly kind: "unpaired" | "outdated" }>;
      readonly attempt: number;
      readonly again: number;
    }
  | Extract<Down, { readonly kind: "unpaired" | "outdated" }>
  | { readonly kind: "stopped" };

export type RelayClient = Client & {
  state(): RelayState;
  watch(seen: (state: RelayState) => void): () => void;
  again(): void;
  stop(): void;
};

export type RelayReach = Reach & { readonly clock: Clock };

const onItsWay = (state: RelayState): boolean =>
  state.kind === "dialling" ||
  state.kind === "sealing" ||
  state.kind === "proving";

export const rungOf = (failures: number): number =>
  Math.min(FIRST_RUNG_MS * 2 ** (failures - 1), LAST_RUNG_MS);

const encoder = new TextEncoder();
const textDecoder = new TextDecoder();

const encoded = (value: unknown): Uint8Array =>
  encoder.encode(JSON.stringify(value));

export const relayClient = (
  sealed: Sealed,
  reach: RelayReach,
  ours: WireOurs,
  tooBig: string,
  first: Handed | null,
): RelayClient => {
  const { clock } = reach;
  const watchers = new Set<(state: RelayState) => void>();
  let state: RelayState = { kind: "dialling", attempt: 1 };
  let current: SealedLine | null = null;
  let failures = 0;
  let timer: unknown = null;
  let opening = new AbortController();
  let steadying: unknown = null;

  const steady = (): void => {
    if (steadying !== null) clock.clearTimeout(steadying);
    steadying = null;
    failures = 0;
  };

  const unsteady = (): void => {
    if (steadying !== null) clock.clearTimeout(steadying);
    steadying = null;
  };

  const become = (next: RelayState): void => {
    state = next;
    for (const seen of [...watchers]) seen(next);
  };

  const settled = (): Promise<SealedLine | null> =>
    new Promise((resolve) => {
      if (!onItsWay(state)) return resolve(current);
      const seen = (next: RelayState): void => {
        if (onItsWay(next)) return;
        watchers.delete(seen);
        resolve(current);
      };
      watchers.add(seen);
    });

  const fall = (down: Down): void => {
    current = null;
    unsteady();
    if (state.kind === "stopped") return;
    if (down.kind === "unpaired" || down.kind === "outdated")
      return become(down);
    failures += 1;
    const delay = rungOf(failures);
    timer = clock.setTimeout(() => {
      timer = null;
      dial();
    }, delay);
    become({
      kind: "waiting",
      down,
      attempt: failures,
      again: clock.now() + delay,
    });
  };

  const adopt = ({ line, computer }: Met): void => {
    current = line;
    steadying = clock.setTimeout(steady, STEADY_MS);
    become({ kind: "up", computer });
    void line.ended.then((down) => {
      if (current === line) fall(down);
    });
  };

  const dial = (): void => {
    const attempt = failures + 1;
    const mine = new AbortController();
    opening = mine;
    become({ kind: "dialling", attempt });
    const staged = (stage: Stage): void => {
      if (opening === mine && state.kind !== "stopped")
        become({ kind: stage, attempt });
    };
    const threw = (): Opening => ({
      kind: "down",
      down: { kind: "refused", refusal: "failed" },
    });
    void openLine(
      reach,
      sealed,
      sealed.key,
      { kind: "prove" },
      ours,
      staged,
      mine.signal,
    )
      .catch(threw)
      .then((opened) => {
        if (opening !== mine)
          return opened.kind === "open" ? opened.line.close() : undefined;
        if (opened.kind === "denied")
          return fall({ kind: "unpaired", why: opened.why });
        if (opened.kind === "down") return fall(opened.down);
        if (state.kind === "stopped") return opened.line.close();
        adopt(opened);
      });
  };

  const check = (line: SealedLine): void => {
    const late = clock.setTimeout(() => line.close(), CHECK_MS);
    void wholeOf(line, "GET", HEALTH_PATH, new Uint8Array()).then(() =>
      clock.clearTimeout(late),
    );
  };

  const followed = async (
    what: string,
    method: LineMethod,
    path: string,
    body: Uint8Array,
    signal: AbortSignal,
    read: (text: string) => Read,
  ): Promise<void> => {
    const line = await settled();
    if (signal.aborted) return;
    if (line === null) throw new Error(LINE_DOWN);
    if (body.length > LINE_REQUEST_BYTES_BOUND) throw new Error(tooBig);
    return new Promise<void>((resolve, reject) => {
      const decoder = new TextDecoder();
      let status: number | null = null;
      let held = "";
      let broken: Error | null = null;
      let settled = false;
      const done = (finish: () => void): void => {
        if (settled) return;
        settled = true;
        signal.removeEventListener("abort", onAbort);
        finish();
      };
      const onAbort = (): void => {
        stop();
        done(resolve);
      };
      const stop = line.ask(method, path, body, {
        status: (said) => {
          status = said;
        },
        bytes: (bytes) => {
          if (broken !== null) return;
          const text = held + decoder.decode(bytes, { stream: true });
          if (status !== 200) {
            held = text;
            return;
          }
          let start = 0;
          let end = text.indexOf("\n", start);
          while (end >= 0) {
            const one = text.slice(start, end);
            if (broken === null && one.trim().length > 0) {
              const result = read(one);
              if (result.kind === "broken") broken = result.error;
            }
            start = end + 1;
            end = text.indexOf("\n", start);
          }
          held = start === 0 ? text : text.slice(start);
          if (broken !== null) {
            const error = broken;
            stop();
            done(() => reject(error));
          }
        },
        end: () => {
          if (broken !== null) return;
          if (status === null) return done(() => reject(new Error(UNANSWERED)));
          if (status !== 200)
            return done(() =>
              reject(new Error(refusedWords(what, status!, held))),
            );
          if (signal.aborted) return done(resolve);
          done(() => reject(new Error(`the computer ended ${what}`)));
        },
        lost: (why) => {
          if (broken !== null) return;
          if (signal.aborted) return done(resolve);
          done(() => reject(new Error(why)));
        },
      });
      signal.addEventListener("abort", onAbort, { once: true });
    });
  };

  const handed = first === null ? null : first.take();
  if (handed === null) dial();
  else adopt(handed);

  return {
    call: async <N extends ProcedureName>(name: N, input: unknown) => {
      const line = await settled();
      if (line === null) return refusal("unreachable", LINE_DOWN);
      const body = encoded(input);
      if (body.length > LINE_REQUEST_BYTES_BOUND)
        return refusal("invalid", tooBig);
      const answered = await wholeOf(line, "POST", `/v1/rpc/${name}`, body);
      if (answered.kind === "lost") return refusal("unreachable", answered.why);
      if (line === current) steady();
      const parsed = parsedJson(textDecoder.decode(answered.body));
      if (parsed.kind === "broken")
        return refusal("undecodable", `${name}: ${parsed.why}`);
      return answerOf(name, answered.status, parsed.value);
    },
    data: (signal, seen) =>
      followed(
        "the data stream",
        "GET",
        "/v1/data/stream",
        new Uint8Array(),
        signal,
        readingData(seen),
      ),
    live: (ask, signal, seen) =>
      followed(
        "the line of changes",
        "POST",
        "/v1/live",
        encoded(ask),
        signal,
        readingLive(seen),
      ),
    terminal: (ask, signal, seen) =>
      followed(
        "the terminal stream",
        "POST",
        "/v1/terminals/stream",
        encoded(ask),
        signal,
        readingTerminal(seen),
      ),
    state: () => state,
    watch: (seen) => {
      watchers.add(seen);
      return () => watchers.delete(seen);
    },
    again: () => {
      if (state.kind === "up" && current !== null) return check(current);
      if (
        state.kind !== "waiting" &&
        state.kind !== "outdated" &&
        !onItsWay(state)
      )
        return;
      opening.abort();
      if (timer !== null) clock.clearTimeout(timer);
      timer = null;
      dial();
    },
    stop: () => {
      opening.abort();
      unsteady();
      if (timer !== null) clock.clearTimeout(timer);
      timer = null;
      become({ kind: "stopped" });
      current?.close();
      current = null;
    },
  };
};
