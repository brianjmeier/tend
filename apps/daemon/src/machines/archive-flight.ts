// All aliases asking for the same artifact share one operation. Cancelling one
// link must not interrupt the others or leave a new link on a dying worker.
export const archiveFlight = <T>() => {
  type Flight = { stop: AbortController; users: number; result: Promise<T> };
  const pending = new Map<string, Flight>();
  return async (
    key: string,
    signal: AbortSignal,
    start: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> => {
    signal.throwIfAborted();
    let flight = pending.get(key);
    if (!flight) {
      const stop = new AbortController();
      flight = { stop, users: 0, result: start(stop.signal) };
      pending.set(key, flight);
    }
    flight.users++;
    const cancelled = Promise.withResolvers<never>();
    const abort = () => cancelled.reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    try {
      return await Promise.race([flight.result, cancelled.promise]);
    } finally {
      signal.removeEventListener("abort", abort);
      if (--flight.users === 0) {
        pending.delete(key);
        if (signal.aborted) flight.stop.abort();
      }
    }
  };
};
