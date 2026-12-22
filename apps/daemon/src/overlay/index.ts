import {
  decodeWith,
  isRecord,
  type Answer,
  type Decoder,
} from "../../../../packages/protocol/src/index";
import {
  allowed as allowedCodec,
  glance as glanceCodec,
  EAR_UNSEEN,
  HEARD_KEPT,
  LEVEL_EVERY_MS,
  NOT_LISTENING,
  SHOT_MIME,
  SHOT_NAME,
  type Allowed,
  type EarSeen,
  type Glance,
  type HeardLine,
  type Hearing,
  type Sense,
  type Shot,
} from "../../../../packages/protocol/src/overlay";
import { done, refused } from "../../../../packages/tend/src/answers";
import {
  macHelperOf,
  nowAt,
  succeeded,
  thrownWords,
  type Clock,
  type Piped,
  type Processes,
} from "../../../../packages/world/src/index";
import { linesOf } from "../isolate/lines";
import type { Read } from "../serve/index";
import { waitedFor } from "./wait";

export type Overlay = {
  glance(
    exclude: readonly string[],
    signal: AbortSignal,
  ): Promise<Read<Glance>>;
  shot(exclude: readonly string[], signal: AbortSignal): Promise<Read<Shot>>;
  allow(senses: readonly Sense[], signal: AbortSignal): Promise<Read<Allowed>>;
  listen(listening: boolean): Promise<Answer>;
  rehear(): Promise<void>;
  unheard(): void;
  heard(
    after: number,
    seen: EarSeen | null,
    signal: AbortSignal,
  ): Promise<Read<Hearing>>;
};

const HEARD_LINE_CHARACTERS = 16 * 1024;

export const NEEDS_MAC =
  "Glancing at the screen and listening need Tend for macOS with its tend-computer helper.";

const JPEG_START = [0xff, 0xd8, 0xff];

export const STOPPED_LISTENING = "This computer stopped listening.";

export const READER_GONE_MS = 60_000;

type Hears = {
  readonly kind: "on";
  readonly piped: Piped;
  readonly hints: readonly string[];
  stopping: boolean;
};

type Ear = { readonly kind: "off"; readonly why: string } | Hears;

const bytes = (words: string): Uint8Array => new TextEncoder().encode(words);

const words = (said: Uint8Array): string =>
  new TextDecoder().decode(said).trim();

const refusedRead = <T>(why: string): Read<T> => ({
  kind: "refused",
  error: "invalid",
  why,
});

export type HelperLine =
  | { readonly kind: "started" }
  | { readonly kind: "ready" }
  | { readonly kind: "level"; readonly level: number }
  | { readonly kind: HeardLine["kind"]; readonly said: string };

export const helperLineOf = (line: string): HelperLine | null => {
  try {
    const heard: unknown = JSON.parse(line);
    if (!isRecord(heard)) return null;
    if (heard.kind === "started") return { kind: "started" };
    if (heard.kind === "ready") return { kind: "ready" };
    if (heard.kind === "level")
      return typeof heard.level === "number" && Number.isFinite(heard.level)
        ? { kind: "level", level: Math.min(1, Math.max(0, heard.level)) }
        : null;
    if (
      heard.kind !== "heard" ||
      typeof heard.said !== "string" ||
      heard.said.trim() === ""
    )
      return null;
    return {
      kind: heard.final === true ? "said" : "hearing",
      said: heard.said.trim(),
    };
  } catch {
    return null;
  }
};

const sameWords = (one: readonly string[], other: readonly string[]): boolean =>
  one.length === other.length && one.every((word, at) => word === other[at]);

const sameEar = (one: EarSeen, other: EarSeen): boolean =>
  one.started === other.started &&
  one.ready === other.ready &&
  one.level === other.level;

export const overlayOn = ({
  processes,
  program,
  clock,
  wakeWords,
}: {
  readonly processes: Processes;
  readonly program: string;
  readonly clock: Clock;
  readonly wakeWords: () => readonly string[];
}): Overlay => {
  const helper = macHelperOf(program);
  let ear: Ear = { kind: "off", why: NOT_LISTENING };
  let kept: readonly HeardLine[] = [];
  let count = 0;
  let earNow: EarSeen = EAR_UNSEEN;
  let levelDue = false;
  const waiting = new Set<() => void>();
  let unread: unknown = null;
  let asking: Promise<unknown> = Promise.resolve();
  const changed = (): void => {
    for (const wake of [...waiting]) wake();
  };
  const inTurn = <T>(act: () => Promise<T>): Promise<T> => {
    const acted = asking.then(act);
    asking = acted.catch(() => null);
    return acted;
  };
  const listen = (listening: boolean): Promise<Answer> =>
    inTurn(listening ? start : stop);
  const readNow = (): void => clock.clearTimeout(unread);
  const unheard = (): void => {
    const was = ear;
    if (was.kind === "on" && waiting.size === 0)
      void listen(false).catch(() => was.piped.group.kill());
  };
  const readDone = (): void => {
    clock.clearTimeout(unread);
    if (ear.kind === "on" && waiting.size === 0)
      unread = clock.setTimeout(unheard, READER_GONE_MS);
  };

  const levelSoon = (): void => {
    if (levelDue) return;
    levelDue = true;
    clock.setTimeout(() => {
      levelDue = false;
      changed();
    }, LEVEL_EVERY_MS);
  };

  const eared = (next: EarSeen): void => {
    if (sameEar(next, earNow)) return;
    const readied =
      next.ready !== earNow.ready || next.started !== earNow.started;
    earNow = next;
    if (readied) changed();
    else levelSoon();
  };

  const hear = ({
    kind,
    said,
  }: {
    readonly kind: HeardLine["kind"];
    readonly said: string;
  }): void => {
    count += 1;
    kept = [
      ...kept.filter((line) => line.kind === "said"),
      { kind, n: count, said, at: nowAt(clock) },
    ].slice(-HEARD_KEPT);
    changed();
  };

  const off = (why: string): void => {
    readNow();
    ear = { kind: "off", why };
    earNow = EAR_UNSEEN;
    changed();
  };

  const follow = async (on: Hears): Promise<void> => {
    const { piped } = on;
    try {
      for await (const line of linesOf(piped.output, HEARD_LINE_CHARACTERS)) {
        if (ear !== on) continue;
        const caught = helperLineOf(line);
        if (caught === null) continue;
        if (caught.kind === "started") eared({ ...earNow, started: true });
        else if (caught.kind === "ready") eared({ ...earNow, ready: true });
        else if (caught.kind === "level")
          eared({ ...earNow, level: caught.level });
        else hear(caught);
      }
    } catch {
      await piped.group.kill();
    }
    const exit = await piped.group.wait();
    if (ear !== on) return;
    const said =
      exit.kind === "code" && exit.code === 0 ? "" : words(piped.errors());
    off(on.stopping ? NOT_LISTENING : said || STOPPED_LISTENING);
  };

  const opened = async (): Promise<Hears | string> => {
    if (helper === null) return NEEDS_MAC;
    const started = await processes.pipe({
      program: helper,
      args: [],
      cwd: "/",
      env: [],
      stdin: new Uint8Array(),
    });
    if (started.kind !== "started") return NEEDS_MAC;
    const { piped } = started;
    const hints = wakeWords();
    try {
      await piped.input.write(
        bytes(`${JSON.stringify({ action: "listen", hints })}\n`),
      );
    } catch (error) {
      await piped.group.kill();
      return `This computer could not start listening: ${thrownWords(error)}`;
    }
    return { kind: "on", piped, hints, stopping: false };
  };

  const hearWith = (on: Hears): void => {
    ear = on;
    earNow = EAR_UNSEEN;
    follow(on).catch((error: unknown) => {
      if (ear !== on) return;
      off(`This computer stopped listening: ${thrownWords(error)}`);
    });
    readDone();
  };

  const closed = async (on: Hears): Promise<void> => {
    on.stopping = true;
    await on.piped.input.close().catch(() => on.piped.group.kill());
  };

  const start = async (): Promise<Answer> => {
    if (ear.kind === "on" && !ear.stopping) return done("listening", true);
    const on = await opened();
    if (typeof on === "string") {
      if (helper !== null) off(on);
      return refused("unreachable", on);
    }
    kept = [];
    hearWith(on);
    return done("listening", true);
  };

  const stop = async (): Promise<Answer> => {
    if (ear.kind === "on" && !ear.stopping) await closed(ear);
    return done("listening", false);
  };

  const rehear = (): Promise<void> =>
    inTurn(async () => {
      const was = ear;
      if (
        was.kind === "off" ||
        was.stopping ||
        sameWords(was.hints, wakeWords())
      )
        return;
      const on = await opened();
      if (typeof on === "string") return;
      hearWith(on);
      await closed(was);
    });

  const newer = (after: number): readonly HeardLine[] =>
    kept.filter((line) => after > count || line.n > after);

  const answer = (after: number): Hearing => ({
    kind: "heard",
    lines: newer(after),
    ...earNow,
  });

  const due = (after: number, seen: EarSeen | null): boolean =>
    newer(after).length > 0 ||
    ear.kind === "off" ||
    (seen !== null && !sameEar(seen, earNow));

  const settled = (after: number): Read<Hearing> => {
    const lines = newer(after);
    return {
      kind: "read",
      answer:
        lines.length === 0 && ear.kind === "off"
          ? { kind: "deaf", why: ear.why }
          : answer(after),
    };
  };

  const heard = (
    after: number,
    seen: EarSeen | null,
    signal: AbortSignal,
  ): Promise<Read<Hearing>> => {
    readNow();
    return waitedFor({
      clock,
      waiting,
      due: () => due(after, seen),
      signal,
      answer: () => {
        if (signal.aborted) unheard();
        else readDone();
        return settled(after);
      },
    });
  };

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
    glance: (exclude, signal) =>
      asked(
        { action: "glance", exclude },
        glanceCodec,
        "This computer could not glance at the screen.",
        "glance",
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
    shot: async (exclude, signal) => {
      if (helper === null) return refusedRead(NEEDS_MAC);
      const output = await processes.run(
        {
          program: helper,
          args: [],
          cwd: "/",
          env: [],
          stdin: bytes(JSON.stringify({ action: "shot", exclude })),
        },
        signal,
      );
      if (output.exit.kind === "not-started") return refusedRead(NEEDS_MAC);
      if (!succeeded(output))
        return refusedRead(
          words(output.stderr) || "This computer could not take a screenshot.",
        );
      const jpeg = output.stdout;
      if (!JPEG_START.every((byte, at) => jpeg[at] === byte))
        return refusedRead("This computer returned no readable screenshot.");
      return {
        kind: "read",
        answer: {
          name: SHOT_NAME,
          mimeType: SHOT_MIME,
          image: Buffer.from(jpeg).toString("base64"),
        },
      };
    },
    listen,
    rehear,
    unheard,
    heard,
  };
};
