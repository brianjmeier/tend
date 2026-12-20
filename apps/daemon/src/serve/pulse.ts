export type Pulse = {
  touch(): void;
  sequence(): number;
  after(seen: number, signal: AbortSignal): Promise<number | null>;
};

export const pulse = (): Pulse => {
  let sequence = 0;
  const waiting = new Set<() => void>();
  return {
    touch: () => {
      sequence += 1;
      const woken = [...waiting];
      waiting.clear();
      woken.forEach((wake) => wake());
    },
    sequence: () => sequence,
    after: (seen, signal) =>
      new Promise((resolve) => {
        if (signal.aborted) {
          resolve(null);
          return;
        }
        if (sequence > seen) {
          resolve(sequence);
          return;
        }
        const wake = (): void => {
          signal.removeEventListener("abort", stop);
          resolve(sequence);
        };
        const stop = (): void => {
          waiting.delete(wake);
          resolve(null);
        };
        waiting.add(wake);
        signal.addEventListener("abort", stop, { once: true });
      }),
  };
};

export const eachChange = async (
  pulse: Pick<Pulse, "sequence" | "after">,
  work: () => Promise<void>,
  signal: AbortSignal,
): Promise<void> => {
  let seen = pulse.sequence();
  await work();
  while (!signal.aborted) {
    const next = await pulse.after(seen, signal);
    if (next === null) return;
    seen = next;
    await work();
  }
};
