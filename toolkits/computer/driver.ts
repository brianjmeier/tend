import { isRecord, thrownWords, type Json, type World } from "tend";
import { passwordsOut } from "./passwords";
import { tryAgain, whyRefused } from "./words";

// The driver runs one call at a time and hears nothing meanwhile, so whoever comes next waits this long at most, unless a reading was given more.
const ANSWER_MS = 20_000;
// What a reading takes beside the time it was given for its rows.
const BESIDE_MS = 10_000;
// Once the person stopped a call or its Tendy gave the Mac back. Only the end of the driver stops what it does, and nothing reaches an app a second after Stop.
const ENDS_MS = 800;
// A reading reaches no app, and the end of the driver costs everyone their looks. The first one of a browser took 2.2 s.
const READING_ENDS_MS = 3_000;
const READINGS = ["get_window_state", "list_windows"];
const GREETING_MS = 10_000;
const CLOSING_MS = 2_000;

const bytes = (text: string) => new TextEncoder().encode(text);

export const eachLine = async (
  stream: ReadableStream<Uint8Array>,
  hear: (line: string) => void,
): Promise<void> => {
  const decoder = new TextDecoder();
  let held = "";
  for await (const chunk of stream) {
    const lines = (held + decoder.decode(chunk, { stream: true })).split("\n");
    held = lines.pop()!;
    for (const line of lines) hear(line);
  }
};

const parsed = (line: string): unknown => {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
};

export const saidIn = (line: string): { readonly [key: string]: unknown } => {
  const said = parsed(line);
  return isRecord(said) ? said : {};
};

export type Piece =
  | { readonly type: "text"; readonly text: string }
  | {
      readonly type: "image";
      readonly mimeType: string;
      readonly data: string;
    };

export type Told = {
  readonly facts: { readonly [key: string]: unknown };
} & (
  | { readonly kind: "told"; readonly pieces: readonly Piece[] }
  | { readonly kind: "refused"; readonly why: string }
);

export const refusedFor = (why: string): Told => ({
  kind: "refused",
  why,
  facts: {},
});

export type Driver = {
  call(
    tool: string,
    input: { readonly [key: string]: Json },
    /** Ends the wait for it. The call itself goes on, to its own limit. */
    signal: AbortSignal,
    /** Cuts the call itself short. */
    stop: AbortSignal,
  ): Promise<Told>;
  /** Comes back once it runs no call, also none that its caller gave up. */
  free(): Promise<void>;
  readonly ended: () => boolean;
  close(): Promise<void>;
};

const pieceOf = (value: unknown): readonly Piece[] => {
  if (!isRecord(value)) return [];
  if (value.type === "text" && typeof value.text === "string")
    return [{ type: "text", text: value.text }];
  if (
    value.type === "image" &&
    typeof value.data === "string" &&
    typeof value.mimeType === "string"
  )
    return [{ type: "image", mimeType: value.mimeType, data: value.data }];
  return [];
};

const toldOf = (
  message: { readonly [key: string]: unknown },
  /** Leaves out the text of fields the app marks as password fields. */
  cleans: (facts: Told["facts"]) => Told["facts"],
): Told => {
  const { result, error } = message;
  if (!isRecord(result) || !Array.isArray(result.content))
    return refusedFor(
      isRecord(error) && typeof error.message === "string"
        ? error.message
        : "The Mac driver gave no readable answer.",
    );
  const facts = cleans(
    isRecord(result.structuredContent) ? result.structuredContent : {},
  );
  // The words of a reading are its rows once more.
  const isReading =
    typeof facts.tree_markdown === "string" ||
    typeof facts.tree_diff === "string";
  const pieces = result.content
    .flatMap(pieceOf)
    .filter((piece) => !isReading || piece.type === "image");
  return result.isError === true
    ? {
        kind: "refused",
        why:
          whyRefused(facts) ??
          pieces
            .flatMap((piece) => (piece.type === "text" ? [piece.text] : []))
            .join("\n"),
        facts,
      }
    : { kind: "told", pieces, facts };
};

export const LOST =
  "The Mac driver stopped before it answered, so the action may or may not have happened. Look again before you retry.";

// The driver starts with the environment it is given and nothing else.
const environmentOf = (
  world: World,
): readonly (readonly [string, string])[] => [
  ...["HOME", "TMPDIR"].flatMap((name) => {
    const value = world.env.var(name);
    return typeof value === "string" ? [[name, value] as const] : [];
  }),
  ["PATH", "/usr/bin:/bin"],
  ["CUA_DRIVER_EMBEDDED", "1"],
  ["CUA_DRIVER_RS_TELEMETRY_ENABLED", "false"],
  ["CUA_TELEMETRY_ENABLED", "false"],
  ["CUA_DRIVER_RS_UPDATE_CHECK", "false"],
  ["CUA_DRIVER_DISABLE_SCREENCAPTURE", "1"],
  // Refuses a click in front that another window would catch.
  ["CUA_DRIVER_FAST_PATH", "guard"],
];

export const openDriver = async (
  world: World,
  program: string,
  /** Lets go of the mouse button, when the driver ended while it may have held it. */
  letGo: () => void,
): Promise<Driver | string> => {
  const started = await world.processes.pipe({
    program,
    args: ["mcp", "--direct", "--embedded"],
    cwd: "/",
    env: environmentOf(world),
    stdin: new Uint8Array(),
  });
  if (started.kind !== "started")
    return "Computer use needs the Mac app with its cua-driver program.";
  const { piped } = started;
  const waiting = new Map<
    number,
    {
      readonly settle: (told: Told) => void;
      readonly isInFront: boolean;
      /** The earlier reading it was asked to tell the changes by. */
      readonly since: unknown;
    }
  >();
  const clean = passwordsOut();
  let free: Promise<unknown> = Promise.resolve();
  let asked = 0;
  let over = false;
  const lost = (): void => {
    over = true;
    const cutOff = [...waiting.values()];
    if (cutOff.some((one) => one.isInFront))
      void piped.group.wait().then(letGo);
    for (const { settle } of cutOff) settle(refusedFor(LOST));
  };
  const close = async (): Promise<void> => {
    lost();
    // One that ignores its closed input does not outlive it.
    const late = world.clock.setTimeout(
      () => void piped.group.kill(),
      CLOSING_MS,
    );
    void piped.group.wait().then(() => world.clock.clearTimeout(late));
    await piped.input.close().catch(() => piped.group.kill());
  };
  const kill = (): void => {
    void close();
    void piped.group.kill();
  };
  void eachLine(piped.output, (line) => {
    const message = saidIn(line);
    const one = waiting.get(Number(message.id));
    one?.settle(toldOf(message, (facts) => clean(facts, one.since)));
  }).then(lost, close);

  const write = (message: { readonly [key: string]: Json }): Promise<void> =>
    piped.input.write(
      bytes(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`),
    );

  const request = (
    method: string,
    params: { readonly [key: string]: Json },
    signal: AbortSignal,
    withinMs: number,
    stop: AbortSignal,
    endsMs: number,
    isInFront: boolean,
  ): Promise<Told> => {
    if (over) return Promise.resolve(refusedFor(LOST));
    if (signal.aborted) return Promise.reject(signal.reason);
    asked += 1;
    const id = asked;
    const answered = Promise.withResolvers<Told>();
    free = answered.promise;
    return new Promise((resolve, reject) => {
      const until = world.clock.now() + withinMs;
      let timer = world.clock.setTimeout(kill, withinMs);
      const cutShort = (): void => {
        world.clock.clearTimeout(timer);
        const left = Math.max(0, until - world.clock.now());
        timer = world.clock.setTimeout(kill, Math.min(endsMs, left));
      };
      const giveUp = (): void => reject(signal.reason);
      const settle = (told: Told): void => {
        waiting.delete(id);
        world.clock.clearTimeout(timer);
        signal.removeEventListener("abort", giveUp);
        stop.removeEventListener("abort", cutShort);
        answered.resolve(told);
        resolve(told);
      };
      signal.addEventListener("abort", giveUp, { once: true });
      stop.addEventListener("abort", cutShort, { once: true });
      const { arguments: input } = params;
      const since = isRecord(input) ? input.since : undefined;
      waiting.set(id, { settle, isInFront, since });
      write({ id, method, params }).catch((error: unknown) =>
        settle(
          refusedFor(
            `The Mac driver could not be reached: ${thrownWords(error)}`,
          ),
        ),
      );
    });
  };

  const never = new AbortController().signal;
  const greeted = request(
    "initialize",
    {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "tend", version: "1" },
    },
    never,
    GREETING_MS,
    never,
    GREETING_MS,
    false,
  );
  await write({ method: "notifications/initialized" }).catch(close);
  await greeted;
  if (over) return tryAgain("The Mac driver did not start");
  return {
    call: (tool, input, signal, stop) =>
      request(
        "tools/call",
        { name: tool, arguments: input },
        signal,
        Math.max(ANSWER_MS, Number(input.timeout_ms ?? 0) + BESIDE_MS),
        stop,
        READINGS.includes(tool) ? READING_ENDS_MS : ENDS_MS,
        input.delivery_mode === "foreground",
      ),
    free: async () => {
      await free;
    },
    ended: () => over,
    close,
  };
};
