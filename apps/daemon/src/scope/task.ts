import type { DaemonScope } from "./daemon-runtime";

export type Report = (what: string, error: unknown) => void;

export const whileLive = async <T>(
  life: AbortSignal,
  ask: () => Promise<T>,
  ended: NoInfer<T>,
): Promise<T> => {
  if (life.aborted) return ended;
  const cut = Promise.withResolvers<T>();
  const stopped = () => cut.resolve(ended);
  life.addEventListener("abort", stopped, { once: true });
  try {
    return await Promise.race([ask(), cut.promise]);
  } finally {
    life.removeEventListener("abort", stopped);
  }
};

export const ownTask = (
  scope: DaemonScope,
  what: string,
  report: Report,
  work: (signal: AbortSignal) => Promise<void>,
): void => {
  const job = scope.child(null);
  const stop = new AbortController();
  const running = (async () => work(stop.signal))().catch((error: unknown) => {
    if (!stop.signal.aborted) report(what, error);
  });
  job.own(async () => {
    stop.abort(new Error(`${what} was stopped`));
    await running;
  });
  void running
    .then(() => job.close())
    .catch((error: unknown) => report(`${what} did not close`, error));
};
