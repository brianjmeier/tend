import {
  decodeWith,
  filledSince,
  flag,
  json,
  list,
  nullable,
  struct,
  text,
  union,
  whole,
  type Decoder,
  type Json,
} from "../../../../packages/protocol/src/index";
import {
  allowed as allowedCodec,
  type Allowed,
  type Sense,
} from "../../../../packages/protocol/src/overlay";
import {
  macHelperOf,
  succeeded,
  type Processes,
} from "../../../../packages/world/src/index";
import type { Read } from "../serve/index";

export type Signed = { readonly bundle: string; readonly team: string };
const signed = struct<Signed>({ bundle: text, team: text });

export type HomeSees = {
  readonly allowed: readonly Signed[];
  readonly exclude: readonly string[];
};

export type ScreenRead =
  | {
      readonly kind: "seen";
      readonly fingerprint: string;
      readonly app: string;
      readonly title: string;
      readonly text: string;
      readonly of: readonly Signed[];
      readonly pid: number;
    }
  | { readonly kind: "named"; readonly app: string }
  | { readonly kind: "hidden" };

const screenRead = union<ScreenRead>({
  seen: {
    fingerprint: text,
    app: text,
    title: text,
    text,
    of: list(signed),
    pid: whole,
  },
  named: { app: text },
  hidden: {},
});

export type Shot = {
  readonly jpeg: string | null;
  readonly of: readonly Signed[];
  readonly front: string | null;
};

const shotRead = filledSince(
  { jpeg: null, front: null },
  struct<Shot>({
    jpeg: nullable(text),
    of: list(signed),
    front: nullable(text),
  }),
);

export type Overlay = {
  glance(sees: HomeSees, signal: AbortSignal): Promise<Read<ScreenRead>>;
  still(
    sees: HomeSees,
    pid: number,
    signal: AbortSignal,
  ): Promise<Read<{ readonly still: boolean }>>;
  shot(sees: HomeSees, signal: AbortSignal): Promise<Read<Shot>>;
  app(
    name: string,
    exclude: readonly string[],
    signal: AbortSignal,
  ): Promise<Read<Json>>;
  allow(senses: readonly Sense[], signal: AbortSignal): Promise<Read<Allowed>>;
};

export const NEEDS_MAC =
  "Glancing at the screen needs Tend for macOS with its tend-computer helper.";

const JPEG_START = "/9j/";

const bytes = (words: string): Uint8Array => new TextEncoder().encode(words);

const words = (said: Uint8Array): string =>
  new TextDecoder().decode(said).trim();

const refusedRead = <T>(why: string): Read<T> => ({
  kind: "refused",
  error: "invalid",
  why,
});

export const overlayOn = ({
  processes,
  program,
}: {
  readonly processes: Processes;
  readonly program: string;
}): Overlay => {
  const helper = macHelperOf(program);
  const asked = async <T>(
    asking: Record<string, unknown>,
    codec: Decoder<T>,
    unable: string,
    what: string,
    signal: AbortSignal,
  ): Promise<Read<T>> => {
    if (helper === null) return refusedRead(NEEDS_MAC);
    const output = await processes.run(
      {
        program: helper,
        args: [],
        cwd: "/",
        env: [],
        stdin: bytes(JSON.stringify(asking)),
      },
      signal,
    );
    if (output.exit.kind === "not-started") return refusedRead(NEEDS_MAC);
    if (!succeeded(output)) return refusedRead(words(output.stderr) || unable);
    let seen: unknown;
    try {
      seen = JSON.parse(words(output.stdout));
    } catch {
      return refusedRead(`This computer returned no readable ${what}.`);
    }
    const read = decodeWith(codec, seen);
    return read.kind === "decoded"
      ? { kind: "read", answer: read.value }
      : refusedRead(
          `This computer returned an incomplete ${what}: ${read.why}`,
        );
  };

  return {
    glance: (sees, signal) =>
      asked(
        { action: "glance", ...sees },
        screenRead,
        "This computer could not glance at the screen.",
        "glance",
        signal,
      ),
    still: (sees, pid, signal) =>
      asked(
        { action: "still", ...sees, pid },
        struct<{ readonly still: boolean }>({ still: flag }),
        "This computer could not look at its screen again.",
        "answer",
        signal,
      ),
    app: (name, exclude, signal) =>
      asked(
        { action: "app", app: name, exclude },
        json,
        "This computer could not look for that app.",
        "app",
        signal,
      ),
    allow: (senses, signal) =>
      asked(
        { action: "allow", senses },
        allowedCodec,
        "This computer could not ask for its permissions.",
        "answer about its permissions",
        signal,
      ),
    shot: async (sees, signal) => {
      const read = await asked(
        { action: "shot", ...sees },
        shotRead,
        "This computer could not take a screenshot.",
        "screenshot",
        signal,
      );
      return read.kind === "read" &&
        read.answer.jpeg?.startsWith(JPEG_START) === false
        ? refusedRead("This computer returned no readable screenshot.")
        : read;
    },
  };
};
