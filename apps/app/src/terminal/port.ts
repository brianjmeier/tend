import type {
  Client,
  Refused,
  Waits,
} from "../../../../packages/client/src/index";
import type {
  TendyId,
  TerminalRead,
} from "../../../../packages/protocol/src/index";
import { thrownWords } from "../../../../packages/world/src/index";
import { base64Of, bytesOf } from "../base64";
import { outcomeOf } from "../outcome";

export { base64Of, bytesOf };

export type TerminalSize = { readonly rows: number; readonly cols: number };

export type Opened =
  | { readonly kind: "opened" }
  | { readonly kind: "failed"; readonly why: string };

export type Reading =
  | { readonly kind: "output"; readonly chunks: readonly Uint8Array[] }
  | { readonly kind: "closed" }
  | { readonly kind: "failed"; readonly why: string };

export type TerminalPort = {
  readonly open: (lease: string, size: TerminalSize) => Promise<Opened>;
  readonly read: (lease: string) => Promise<Reading>;
  readonly stream: (
    lease: string,
    signal: AbortSignal,
    seen: (reading: Reading) => void,
  ) => Promise<void>;
  readonly write: (lease: string, bytes: Uint8Array) => Promise<string | null>;
  readonly resize: (
    lease: string,
    size: TerminalSize,
  ) => Promise<string | null>;
  readonly close: (lease: string) => Promise<void>;
};

const whyOf = <A>(
  called: A | Refused | Waits,
):
  | { readonly kind: "answer"; readonly answer: A }
  | { readonly kind: "failed"; readonly why: string } => {
  const outcome = outcomeOf(called);
  return outcome.kind === "answer"
    ? outcome
    : { kind: "failed", why: outcome.why };
};

const decodedReading = (answer: TerminalRead): Reading =>
  answer.kind === "output"
    ? { kind: "output", chunks: answer.chunks.map(bytesOf) }
    : answer;

export type TerminalClient = Pick<Client, "call" | "terminal">;

export const terminalPort = (
  client: TerminalClient,
  tendy: TendyId,
): TerminalPort => ({
  open: async (lease, { rows, cols }) => {
    const opened = whyOf(
      await client.call("terminals.open", { tendy, lease, rows, cols }),
    );
    return opened.kind === "answer" ? { kind: "opened" } : opened;
  },
  read: async (lease) => {
    const read = whyOf(await client.call("terminals.read", { tendy, lease }));
    return read.kind === "failed" ? read : decodedReading(read.answer);
  },
  stream: async (lease, signal, seen) => {
    try {
      await client.terminal({ tendy, lease }, signal, (answer) =>
        seen(decodedReading(answer)),
      );
    } catch (error) {
      if (!signal.aborted) seen({ kind: "failed", why: thrownWords(error) });
    }
  },
  write: async (lease, bytes) => {
    const written = whyOf(
      await client.call("terminals.write", {
        tendy,
        lease,
        bytes: base64Of(bytes),
      }),
    );
    return written.kind === "answer" ? null : written.why;
  },
  resize: async (lease, { rows, cols }) => {
    const resized = whyOf(
      await client.call("terminals.resize", { tendy, lease, rows, cols }),
    );
    return resized.kind === "answer" ? null : resized.why;
  },
  close: async (lease) => {
    await client.call("terminals.close", { tendy, lease });
  },
});
