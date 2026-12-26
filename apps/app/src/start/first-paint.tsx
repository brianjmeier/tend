import { useEffect, useState, type ReactElement } from "react";

import { thrownWords } from "../../../../packages/world/src/index";
import {
  AT_ROOT,
  Guard,
  ROOT_FRAME,
  troublesOf,
  TroublesIn,
} from "../descriptions/could-not-draw";
import { Icon } from "../kit/icons";
import type { Waits } from "./opening";
import { WindowShows, WindowWaits } from "./opening-view";
import { Loader } from "../kit/loader";
import { Press } from "../kit/primitives";
import { TimersContext, type Timers } from "../kit/timers";

export type StartPorts = {
  readonly clock: Timers;
  readonly limitMs: number;
  readonly waits: Waits;
  readonly said: (line: string, error: Error) => void;
  readonly draw: (page: ReactElement) => void;
};

const REACHING_WORDS = "Reaching Tend on this machine";

export const START_LIMIT_MS = 15_000;

type Reached<R> =
  | { readonly kind: "reaching" }
  | { readonly kind: "failed"; readonly words: string }
  | { readonly kind: "ready"; readonly ready: R };

const REACHING: Reached<never> = { kind: "reaching" };

const lateWords = (limitMs: number): string =>
  `Tend on this machine has not answered in ${Math.round(limitMs / 1000)} seconds`;

const refusedWords = (error: unknown): string =>
  `Tend on this machine could not start the window: ${thrownWords(error)}`;

type Attempt<R> = {
  readonly reading: Promise<R>;
  readonly stop: AbortController;
};

type Won<R> = { readonly attempt: Attempt<R>; readonly ready: R };

type Attempts<R> = {
  readonly reads: (signal: AbortSignal) => Promise<R>;
  readonly made: Set<Attempt<R>>;
  won: Won<R> | null;
};

const begun = <R,>(attempts: Attempts<R>): Attempt<R> => {
  const stop = new AbortController();
  const reading = attempts.reads(stop.signal);
  reading.catch(() => undefined);
  const attempt = { reading, stop };
  attempts.made.add(attempt);
  return attempt;
};

const wins = <R,>(
  attempts: Attempts<R>,
  attempt: Attempt<R>,
  ready: R,
): boolean => {
  if (attempts.won !== null) {
    if (attempts.won.attempt !== attempt) attempt.stop.abort();
    return false;
  }
  attempts.won = { attempt, ready };
  attempts.made.forEach((one) => {
    if (one !== attempt) one.stop.abort();
  });
  return true;
};

const reachedFrom = <R,>(attempts: Attempts<R>): Reached<R> =>
  attempts.won === null
    ? REACHING
    : { kind: "ready", ready: attempts.won.ready };

function Starting<R>({
  attempts,
  first,
  limitMs,
  waits,
  clock,
  app,
}: {
  readonly attempts: Attempts<R>;
  readonly first: Attempt<R>;
  readonly limitMs: number;
  readonly waits: Waits;
  readonly clock: Timers;
  readonly app: (ready: R) => ReactElement;
}) {
  const [attempt, setAttempt] = useState(() => first);
  const [reached, setReached] = useState<Reached<R>>(() =>
    reachedFrom(attempts),
  );
  useEffect(() => {
    let current = true;
    attempt.reading.then(
      (ready) => {
        if (wins(attempts, attempt, ready))
          setReached({ kind: "ready", ready });
      },
      (error: unknown) => {
        attempt.stop.abort();
        if (current && attempts.won === null)
          setReached({ kind: "failed", words: refusedWords(error) });
      },
    );
    const timer = clock.setTimeout(
      () =>
        setReached((was) =>
          was.kind === "reaching"
            ? { kind: "failed", words: lateWords(limitMs) }
            : was,
        ),
      limitMs,
    );
    return () => {
      current = false;
      clock.clearTimeout(timer);
    };
  }, [attempts, attempt, clock, limitMs]);
  if (reached.kind === "ready") return app(reached.ready);
  if (reached.kind === "reaching")
    return (
      <div data-first-paint="reaching" className={ROOT_FRAME}>
        <WindowWaits waits={waits}>
          <p className="flex items-center gap-2 text-body text-muted">
            <Loader />
            {REACHING_WORDS}
          </p>
        </WindowWaits>
      </div>
    );
  const again = (): void => {
    setReached(REACHING);
    setAttempt(begun(attempts));
  };
  return (
    <div data-first-paint="failed" className={`fades-in ${ROOT_FRAME}`}>
      <WindowShows kind="notice" />
      <div className="flex max-w-[60ch] flex-col items-start gap-3">
        <p
          role="alert"
          className="m-0 flex items-start gap-2 text-body text-red [overflow-wrap:anywhere]"
        >
          <span className="mt-[3px] flex-none">
            <Icon name="x" size={14} />
          </span>
          {reached.words}
        </p>
        <span className="touch:[&>button]:min-h-11">
          <Press kind="quiet" icon="retry" onClick={again}>
            Try again
          </Press>
        </span>
      </div>
    </div>
  );
}

export const startDrawn = <R,>(
  ports: StartPorts,
  reads: (signal: AbortSignal) => Promise<R>,
  app: (ready: R) => ReactElement,
): void => {
  const attempts: Attempts<R> = { reads, made: new Set(), won: null };
  const first = begun(attempts);
  ports.draw(
    <TimersContext.Provider value={ports.clock}>
      <TroublesIn value={troublesOf(ports.said)}>
        <Guard name="Tend" given={[]} failing={AT_ROOT}>
          <Starting
            attempts={attempts}
            first={first}
            limitMs={ports.limitMs}
            waits={ports.waits}
            clock={ports.clock}
            app={app}
          />
        </Guard>
      </TroublesIn>
    </TimersContext.Provider>,
  );
};
