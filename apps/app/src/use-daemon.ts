import { useCallback, useEffect, useRef, useState } from "react";

import { OlderPage, type Client } from "../../../packages/client/src/index";
import type { Data } from "../../../packages/view/src/index";
import { thrownWords, type Clock } from "../../../packages/world/src/index";
import { quietLines, type QuietLines } from "./quiet-lines";

export type Daemon =
  | { readonly kind: "connecting" }
  | { readonly kind: "ready"; readonly data: Data }
  | { readonly kind: "down"; readonly why: string }
  | { readonly kind: "lost"; readonly data: Data; readonly since: number };

const REDIAL_MS: readonly number[] = [1_000, 2_000, 3_000];

const redialAfter = (missed: number): number =>
  REDIAL_MS[Math.min(missed, REDIAL_MS.length - 1)]!;

const ENDED = "the daemon ended the data stream";

const lostFrom = (was: Daemon, why: string, at: number): Daemon => {
  if (was.kind === "ready") return { kind: "lost", data: was.data, since: at };
  if (was.kind === "lost") return was;
  return { kind: "down", why };
};

export const dataOf = (daemon: Daemon): Data | null =>
  daemon.kind === "ready" || daemon.kind === "lost" ? daemon.data : null;

export type Dialing = {
  readonly daemon: Daemon;
  readonly redial: () => void;
  readonly older: number;
  readonly quiet: QuietLines;
};

export const useDaemon = (client: Client, clock: Clock): Dialing => {
  const [daemon, setDaemon] = useState<Daemon>({ kind: "connecting" });
  const [dial, setDial] = useState(0);
  const [older, setOlder] = useState(0);
  const [quiet] = useState(quietLines);
  const missed = useRef(0);
  const redial = useCallback(() => setDial((count) => count + 1), []);
  useEffect(() => {
    const stop = new AbortController();
    let waiting: unknown = null;
    let held: Data | null = null;
    const over = (why: string): void => {
      if (stop.signal.aborted) return;
      const at = clock.now();
      setDaemon((was) => lostFrom(was, why, at));
      waiting = clock.setTimeout(redial, redialAfter(missed.current));
      missed.current += 1;
    };
    client
      .data(stop.signal, (data) => {
        missed.current = 0;
        if (held === data) quiet.tell();
        held = data;
        setDaemon((was) =>
          was.kind === "ready" && was.data === data
            ? was
            : { kind: "ready", data },
        );
      })
      .then(
        () => over(ENDED),
        (error: unknown) => {
          if (error instanceof OlderPage && !stop.signal.aborted)
            setOlder((count) => count + 1);
          over(thrownWords(error));
        },
      );
    return () => {
      stop.abort();
      if (waiting !== null) clock.clearTimeout(waiting);
    };
  }, [client, clock, dial, redial, quiet]);
  return { daemon, redial, older, quiet };
};
