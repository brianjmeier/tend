import type { ProcedureName } from "../../protocol/src/index";
import { thrownWords } from "../../world/src/index";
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
import { UNREACHABLE } from "./real";

export type Route =
  | { readonly kind: "data" }
  | { readonly kind: "live"; readonly ask: string }
  | { readonly kind: "terminal"; readonly ask: string };

export type Bridged =
  | {
      readonly kind: "answered";
      readonly status: number;
      readonly body: string;
    }
  | { readonly kind: "unreachable" }
  | { readonly kind: "refused"; readonly why: string };

export type Ended =
  | { readonly kind: "closed" }
  | { readonly kind: "stopped" }
  | { readonly kind: "unreachable" }
  | { readonly kind: "unstarted"; readonly why: string }
  | { readonly kind: "refused"; readonly status: number; readonly body: string }
  | { readonly kind: "too-long"; readonly bound: number };

export type Bridge = {
  readonly call: (name: string, body: string) => Promise<Bridged>;
  readonly stream: (
    route: Route,
    signal: AbortSignal,
    seen: (line: string) => void,
  ) => Promise<Ended>;
};

export const endedWords = (what: string, ended: Ended): string => {
  if (ended.kind === "closed") return `the daemon ended ${what}`;
  if (ended.kind === "stopped") return `the window stopped reading ${what}`;
  if (ended.kind === "unreachable") return UNREACHABLE;
  if (ended.kind === "unstarted") return ended.why;
  if (ended.kind === "refused")
    return refusedWords(what, ended.status, ended.body);
  return `a line of ${what} was longer than ${ended.bound} bytes, so the window stopped reading it`;
};

export const bridgeClient = (bridge: Bridge): Client => {
  const followed = (
    what: string,
    route: Route,
    signal: AbortSignal,
    read: (text: string) => Read,
  ): Promise<void> =>
    new Promise<void>((resolve, reject) => {
      const own = new AbortController();
      const quit = (): void => own.abort();
      signal.addEventListener("abort", quit, { once: true });
      if (signal.aborted) own.abort();
      let broken: Error | null = null;
      const handed = (text: string): void => {
        if (broken !== null) return;
        const line = read(text);
        if (line.kind === "read") return;
        broken = line.error;
        own.abort();
      };
      const over = (why: string): void => {
        signal.removeEventListener("abort", quit);
        if (broken !== null) return reject(broken);
        if (signal.aborted) return resolve();
        reject(new Error(why));
      };
      bridge.stream(route, own.signal, handed).then(
        (ended) => over(endedWords(what, ended)),
        (error: unknown) => over(thrownWords(error)),
      );
    });

  return {
    asksAtOnce: Infinity,
    call: async <N extends ProcedureName>(name: N, input: unknown) => {
      const called = await bridge.call(name, JSON.stringify(input));
      if (called.kind === "unreachable")
        return refusal("unreachable", UNREACHABLE);
      if (called.kind === "refused") return refusal("invalid", called.why);
      const parsed = parsedJson(called.body);
      if (parsed.kind === "broken")
        return refusal("undecodable", `${name}: ${parsed.why}`);
      return answerOf(name, called.status, parsed.value);
    },
    data: (signal, seen) =>
      followed("the data stream", { kind: "data" }, signal, readingData(seen)),
    live: (ask, signal, seen) =>
      followed(
        "the line of changes",
        { kind: "live", ask: JSON.stringify(ask) },
        signal,
        readingLive(seen),
      ),
    terminal: (ask, signal, seen) =>
      followed(
        "the terminal stream",
        { kind: "terminal", ask: JSON.stringify(ask) },
        signal,
        readingTerminal(seen),
      ),
  };
};
