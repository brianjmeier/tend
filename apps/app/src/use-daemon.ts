import { createContext, useCallback, useEffect, useRef, useState } from "react";

import { OlderPage, type Client } from "../../../packages/client/src/index";
import { LONG_STOOD_MS } from "../../../packages/client/src/steady";
import type { Data } from "../../../packages/view/src/index";
import { thrownWords, type Clock } from "../../../packages/world/src/index";
import { quietLines, type QuietLines } from "./quiet-lines";
import { FirstLineLate } from "./start/first-line";

export type Daemon =
  | { readonly kind: "connecting" }
  | { readonly kind: "ready"; readonly data: Data }
  | { readonly kind: "down"; readonly why: string }
  | { readonly kind: "waiting"; readonly why: string }
  | { readonly kind: "lost"; readonly data: Data; readonly since: number };

const REDIAL_MS: readonly number[] = [1_000, 2_000, 3_000];

export const EARLY_REDIAL_MS = 250;

const redialAfter = (missed: number): number =>
  REDIAL_MS[Math.min(missed, REDIAL_MS.length - 1)]!;

const ENDED = "the daemon ended the data stream";

const lostFrom = (was: Daemon, error: unknown, at: number): Daemon => {
  if (was.kind === "ready") return { kind: "lost", data: was.data, since: at };
  if (was.kind === "lost") return was;
  return {
    kind: error instanceof FirstLineLate ? "waiting" : "down",
    why: thrownWords(error),
  };
};

export const ShownAsOf = createContext<number | null>(null);

export const dataOf = (daemon: Daemon): Data | null =>
  daemon.kind === "ready" || daemon.kind === "lost" ? daemon.data : null;

export type Dialing = {
  readonly daemon: Daemon;
  readonly redial: () => void;
  readonly older: number;
  readonly quiet: QuietLines;
};

export type LastData = { readonly data: Data; readonly at: number };

const openingOn = (last: LastData | null): Daemon =>
  last === null
    ? { kind: "connecting" }
    : { kind: "lost", data: last.data, since: last.at };

export const useDaemon = (
  client: Client,
  clock: Clock,
  last: LastData | null,
): Dialing => {
  const [daemon, setDaemon] = useState<Daemon>(() => openingOn(last));
  const [dial, setDial] = useState(0);
  const [older, setOlder] = useState(0);
  const [quiet] = useState(quietLines);
  const missed = useRef(0);
  const early = useRef(0);
  const redial = useCallback(() => setDial((count) => count + 1), []);
  useEffect(() => {
    const stop = new AbortController();
    let waiting: unknown = null;
    let held: Data | null = null;
    let stoodFrom: number | null = null;
    const over = (error: unknown, older: boolean): void => {
      if (stop.signal.aborted) return;
      const at = clock.now();
      setDaemon((was) => lostFrom(was, error, at));
      const stoodLong =
        stoodFrom !== null && clock.monotonic() - stoodFrom >= LONG_STOOD_MS;
      if (stoodLong && !older) {
        early.current = EARLY_REDIAL_MS;
        waiting = clock.setTimeout(redial, EARLY_REDIAL_MS);
        return;
      }
      waiting = clock.setTimeout(
        redial,
        redialAfter(missed.current) - early.current,
      );
      early.current = 0;
      missed.current += 1;
    };
    client
      .data(stop.signal, (data) => {
        missed.current = 0;
        early.current = 0;
        stoodFrom ??= clock.monotonic();
        if (held === data) quiet.tell();
        held = data;
        setDaemon((was) =>
          was.kind === "ready" && was.data === data
            ? was
            : { kind: "ready", data },
        );
      })
      .then(
        () => over(ENDED, false),
        (error: unknown) => {
          const older = error instanceof OlderPage;
          if (older && !stop.signal.aborted) setOlder((count) => count + 1);
          over(error, older);
        },
      );
    return () => {
      stop.abort();
      if (waiting !== null) clock.clearTimeout(waiting);
    };
  }, [client, clock, dial, redial, quiet]);
  return { daemon, redial, older, quiet };
};
