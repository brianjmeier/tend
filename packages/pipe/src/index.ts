import type { SignIn } from "../../programs/src/index";
import type { MachineId, Output } from "../../world/src/index";

export type Lane = "control" | "streams" | "bulk";

export const LANES: readonly Lane[] = ["control", "streams", "bulk"];

export type SignInCure = {
  readonly shown: string;
  readonly executable: string;
  readonly signIn: SignIn;
  readonly pages: readonly string[];
};

export type LinkFault =
  | { readonly kind: "signed-out"; readonly cure: SignInCure }
  | { readonly kind: "unreachable" }
  | { readonly kind: "refused"; readonly why: string };

export type Outgoing = {
  send(bytes: Uint8Array): Promise<{ readonly kind: "sent" } | LinkFault>;
  close(): Promise<void>;
};

export type Channel = {
  readonly incoming: ReadableStream<Uint8Array>;
  readonly outgoing: Outgoing;
};

export type FarEnd = {
  readonly lane: Lane;
  readonly channel: Channel;
};

export type FarEnds = ReadableStream<FarEnd>;

export type Handed = { readonly kind: "handed" } | LinkFault;

export type HandFile = {
  readonly path: string;
  readonly bytes: number;
  readonly resumeAt: number;
};

export type Pipe = {
  handFile?(
    machine: MachineId,
    file: HandFile,
    path: string,
    arrived: (bytes: number) => void,
    signal: AbortSignal | null,
  ): Promise<Handed>;
  open(
    machine: MachineId,
    lane: Lane,
    signal: AbortSignal | null,
  ): Promise<
    { readonly kind: "opened"; readonly channel: Channel } | LinkFault
  >;
  run(
    machine: MachineId,
    script: Uint8Array,
    signal: AbortSignal | null,
  ): Promise<{ readonly kind: "ran"; readonly output: Output } | LinkFault>;
  hand(
    machine: MachineId,
    bytes: Uint8Array,
    path: string,
    signal: AbortSignal | null,
  ): Promise<Handed>;
};

/** A hand-over ends when the far end has written nothing more for this long. */
export const HAND_SILENT_MS = 60_000;

export const HAND_FLOOR_MS = 60_000;

export const HAND_MS_PER_MIB = 2_000;

const MIB = 1024 * 1024;

export const handMs = (bytes: number): number =>
  HAND_FLOOR_MS + Math.ceil((bytes / MIB) * HAND_MS_PER_MIB);

export const handRefusal = (path: string): string | null =>
  path.startsWith("/") && !path.endsWith("/")
    ? null
    : `a file is handed to an absolute path that names a file, and ${JSON.stringify(path)} is not one`;

export const joined = (chunks: readonly Uint8Array[]): Uint8Array => {
  const whole = new Uint8Array(
    chunks.reduce((length, chunk) => length + chunk.length, 0),
  );
  let at = 0;
  for (const chunk of chunks) {
    whole.set(chunk, at);
    at += chunk.length;
  }
  return whole;
};

export const prefixed = (
  rest: Uint8Array,
  reader: ReadableStreamDefaultReader<Uint8Array>,
  cancel: () => Promise<void>,
): ReadableStream<Uint8Array> =>
  new ReadableStream<Uint8Array>({
    start: (controller) => {
      if (rest.length > 0) controller.enqueue(rest);
    },
    pull: async (controller) => {
      const read = await reader.read();
      if (read.done) controller.close();
      else controller.enqueue(read.value);
    },
    cancel,
  });
