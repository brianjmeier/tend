import { thrownWords } from "../../../../packages/world/src/index";
import type { Reading, TerminalPort, TerminalSize } from "./port";
import { colourKeepingSanitizer } from "./sanitizer";

export type TerminalOutput = { readonly write: (bytes: Uint8Array) => void };

export type TerminalState =
  | { readonly status: "connecting" | "ready" | "closed" }
  | { readonly status: "failed"; readonly message: string };

export type TerminalController = {
  readonly start: (size: TerminalSize) => Promise<void>;
  readonly sendInput: (input: string) => Promise<void>;
  readonly resize: (size: TerminalSize) => Promise<void>;
  readonly close: () => Promise<void>;
  readonly state: () => TerminalState;
};

export type ControllerOptions = {
  readonly port: TerminalPort;
  readonly lease: () => string;
  readonly output: TerminalOutput;
  readonly onState: (state: TerminalState) => void;
};

const joinedChunks = (chunks: readonly Uint8Array[]): Uint8Array => {
  if (chunks.length === 1) return chunks[0]!;
  let total = 0;
  for (const chunk of chunks) total += chunk.length;
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.length;
  }
  return combined;
};

export const terminalController = ({
  port,
  lease: mint,
  output,
  onState,
}: ControllerOptions): TerminalController => {
  let lease: string | null = null;
  let generation = 0;
  let pendingResize: TerminalSize | null = null;
  let resizing = false;
  let streamStop: AbortController | null = null;
  const sanitizer = colourKeepingSanitizer();
  let state: TerminalState = { status: "connecting" };
  const become = (next: TerminalState): void => {
    state = next;
    onState(state);
  };
  const isCurrent = (at: number, held: string): boolean =>
    generation === at && lease === held;
  const failIf = (
    at: number,
    held: string,
    from: TerminalState["status"],
    why: string,
  ): void => {
    if (isCurrent(at, held) && state.status === from)
      become({ status: "failed", message: why });
  };

  const deliver = (at: number, held: string, read: Reading): void => {
    if (!isCurrent(at, held)) return;
    if (read.kind === "output") {
      const sanitized: Uint8Array[] = [];
      for (const chunk of read.chunks) {
        const bytes = sanitizer.write(chunk);
        if (bytes.length > 0) sanitized.push(bytes);
      }
      if (sanitized.length > 0) output.write(joinedChunks(sanitized));
    } else {
      streamStop?.abort();
      streamStop = null;
      lease = null;
      become(
        read.kind === "closed"
          ? { status: "closed" }
          : { status: "failed", message: read.why },
      );
    }
  };

  const pump = (at: number, held: string): void => {
    const stop = new AbortController();
    streamStop = stop;
    void port
      .stream(held, stop.signal, (read) => deliver(at, held, read))
      .then(
        () => {
          if (isCurrent(at, held) && !stop.signal.aborted) {
            lease = null;
            become({ status: "closed" });
          }
        },
        (error: unknown) => {
          if (isCurrent(at, held) && !stop.signal.aborted) {
            lease = null;
            become({ status: "failed", message: thrownWords(error) });
          }
        },
      );
  };

  const flushResizes = async (
    at: number,
    held: string,
    from: TerminalState["status"],
  ): Promise<boolean> => {
    resizing = true;
    try {
      while (
        isCurrent(at, held) &&
        state.status === from &&
        pendingResize !== null
      ) {
        const next = pendingResize;
        pendingResize = null;
        const refused = await port.resize(held, next);
        if (refused !== null) {
          failIf(at, held, from, refused);
          return false;
        }
      }
      return true;
    } finally {
      resizing = false;
    }
  };

  return {
    start: async (size) => {
      streamStop?.abort();
      streamStop = null;
      generation += 1;
      const at = generation;
      const abort = sanitizer.reset();
      if (abort.length > 0) output.write(abort);
      const held = mint();
      lease = held;
      pendingResize = null;
      resizing = false;
      become({ status: "connecting" });
      const opened = await port.open(held, size);
      if (!isCurrent(at, held)) return;
      if (opened.kind === "failed") {
        lease = null;
        become({ status: "failed", message: opened.why });
        return;
      }
      pump(at, held);
      if (!(await flushResizes(at, held, "connecting"))) return;
      if (isCurrent(at, held) && state.status === "connecting")
        become({ status: "ready" });
    },
    sendInput: async (input) => {
      const held = lease;
      if (held === null || state.status !== "ready" || input.length === 0)
        return;
      const at = generation;
      const refused = await port.write(held, new TextEncoder().encode(input));
      if (refused !== null) failIf(at, held, "ready", refused);
    },
    resize: async (size) => {
      const held = lease;
      if (held === null) return;
      if (state.status === "connecting") {
        pendingResize = size;
        return;
      }
      if (state.status !== "ready") return;
      pendingResize = size;
      if (resizing) return;
      const at = generation;
      await flushResizes(at, held, "ready");
    },
    close: async () => {
      const held = lease;
      if (held === null) return;
      streamStop?.abort();
      streamStop = null;
      generation += 1;
      pendingResize = null;
      resizing = false;
      lease = null;
      become({ status: "closed" });
      await port.close(held);
    },
    state: () => state,
  };
};
