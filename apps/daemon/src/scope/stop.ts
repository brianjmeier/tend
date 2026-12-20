import {
  thrownWords,
  within,
  type Timers,
} from "../../../../packages/world/src/index";
import type { Entry } from "../diagnostics/index";
import type { Report } from "./task";

export const STOP_GRACE_MS = 5_000;

export type StopSignal = "SIGTERM" | "SIGINT";

export type Ending = "asked" | "failed" | StopSignal;

export type StopOptions = {
  readonly timers: Timers;
  readonly log: (entry: Entry) => void;
  readonly drain: () => Promise<void>;
  readonly unsettled: () => readonly string[];
  readonly report: Report;
  readonly exit: (code: number) => void;
};

type Drained =
  | { readonly kind: "drained" }
  | { readonly kind: "failed"; readonly error: unknown }
  | { readonly kind: "late"; readonly unsettled: readonly string[] };

const failuresOf = (error: unknown): readonly unknown[] =>
  error instanceof AggregateError ? error.errors : [error];

const listed = (names: readonly string[]): string => {
  if (names.length === 0) return "work no owner names";
  if (names.length === 1) return names[0]!;
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)!}`;
};

export const daemonStop = (
  options: StopOptions,
): ((ending: Ending) => Promise<void>) => {
  let stopping: Promise<void> | null = null;
  return (ending) => {
    if (ending === "SIGTERM" || ending === "SIGINT")
      options.log({
        kind: "stop",
        reason: "signal",
        subject: "the daemon",
        words: `the daemon was told to stop by ${ending}`,
      });
    stopping ??= (async () => {
      const draining = options.drain().then(
        (): Drained => ({ kind: "drained" }),
        (error: unknown): Drained => ({ kind: "failed", error }),
      );
      const drained = await within(
        options.timers,
        STOP_GRACE_MS,
        draining,
        (): Drained => ({ kind: "late", unsettled: options.unsettled() }),
      );
      if (drained.kind === "failed")
        options.report(
          "the daemon did not stop cleanly",
          new Error(failuresOf(drained.error).map(thrownWords).join("; ")),
        );
      if (drained.kind === "late")
        options.report(
          `the daemon did not stop within ${STOP_GRACE_MS / 1_000} s`,
          new Error(`${listed(drained.unsettled)} had not stopped`),
        );
      options.exit(drained.kind === "drained" && ending !== "failed" ? 0 : 1);
    })();
    return stopping;
  };
};
