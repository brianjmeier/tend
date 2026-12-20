import type { Opened, Reading, TerminalPort, TerminalSize } from "./port";

export type PortCall =
  | {
      readonly kind: "open";
      readonly lease: string;
      readonly size: TerminalSize;
    }
  | { readonly kind: "write"; readonly lease: string; readonly text: string }
  | {
      readonly kind: "resize";
      readonly lease: string;
      readonly size: TerminalSize;
    }
  | { readonly kind: "close"; readonly lease: string };

export type Answers = {
  readonly open: (lease: string) => Promise<Opened>;
  readonly write: (lease: string) => Promise<string | null>;
  readonly resize: (
    lease: string,
    size: TerminalSize,
  ) => Promise<string | null>;
  readonly close: (lease: string) => Promise<void>;
};

export type ScriptedPort = TerminalPort & {
  readonly calls: readonly PortCall[];
  readonly say: (lease: string, reading: Reading) => void;
  readonly text: (lease: string, text: string) => void;
  readonly waiting: (lease: string) => boolean;
};

export const OPENS: Answers = {
  open: async () => ({ kind: "opened" }),
  write: async () => null,
  resize: async () => null,
  close: async () => {},
};

export const turn = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve));

export const leases = (): (() => string) => {
  let next = 0;
  return () => {
    next += 1;
    return `lease-${next}`;
  };
};

export const scriptedPort = (answer: Answers): ScriptedPort => {
  const calls: PortCall[] = [];
  const queued = new Map<string, Reading[]>();
  const readers = new Map<string, (reading: Reading) => void>();
  const say = (lease: string, reading: Reading): void => {
    const reader = readers.get(lease);
    if (reader === undefined) {
      queued.set(lease, [...(queued.get(lease) ?? []), reading]);
      return;
    }
    readers.delete(lease);
    reader(reading);
  };
  return {
    calls,
    say,
    text: (lease, text) =>
      say(lease, { kind: "output", chunks: [new TextEncoder().encode(text)] }),
    waiting: (lease) => readers.has(lease),
    open: (lease, size) => {
      calls.push({ kind: "open", lease, size });
      return answer.open(lease);
    },
    read: (lease) => {
      const [first, ...rest] = queued.get(lease) ?? [];
      if (first !== undefined) {
        queued.set(lease, rest);
        return Promise.resolve(first);
      }
      return new Promise((resolve) => readers.set(lease, resolve));
    },
    stream: async (lease, signal, seen) => {
      const readNext = (): Promise<Reading | null> => {
        const [first, ...rest] = queued.get(lease) ?? [];
        if (first !== undefined) {
          queued.set(lease, rest);
          return Promise.resolve(first);
        }
        return new Promise((resolve) => {
          const stop = (): void => {
            if (readers.get(lease) === deliver) readers.delete(lease);
            resolve(null);
          };
          const deliver = (reading: Reading): void => {
            signal.removeEventListener("abort", stop);
            resolve(reading);
          };
          signal.addEventListener("abort", stop, { once: true });
          readers.set(lease, deliver);
          if (signal.aborted) stop();
        });
      };
      while (!signal.aborted) {
        const next = await readNext();
        if (next === null || signal.aborted) return;
        seen(next);
        if (next.kind !== "output") return;
      }
    },
    write: (lease, bytes) => {
      calls.push({
        kind: "write",
        lease,
        text: new TextDecoder().decode(bytes),
      });
      return answer.write(lease);
    },
    resize: (lease, size) => {
      calls.push({ kind: "resize", lease, size });
      return answer.resize(lease, size);
    },
    close: (lease) => {
      calls.push({ kind: "close", lease });
      return answer.close(lease);
    },
  };
};
