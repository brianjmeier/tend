import {
  thrownWords,
  tokenOf,
  within,
  type Clock,
  type Command,
  type Piped,
  type SpawnFault,
  type World,
} from "../../../world/src/index";
import { fieldsOf, isFields, parsed, type Fields } from "../fields";
import { lineBytes, lines } from "../lines";

export const OPENS_WITHIN_MS = 60_000;

export const SPEAKS_WITHIN_MS = 30_000;

export const HOLDS = ["permissions", "sandbox"] as const;

export const TAKES_WITHIN_MS = 30_000;

const NO_WORD: Opened = {
  kind: "shut",
  why: "it did not take Tend's own settings",
};

type Opened =
  | {
      readonly kind: "open";
      readonly lines: AsyncIterable<string>;
      readonly refused: readonly string[];
      readonly unanswered: readonly string[];
    }
  | { readonly kind: "lost"; readonly why: string }
  | { readonly kind: "unsaid"; readonly why: string }
  | { readonly kind: "ended"; readonly why: string }
  | { readonly kind: "shut"; readonly why: string };

export const wordHook = (word: string): Fields => ({
  matcher: "",
  hooks: [
    {
      type: "command",
      command: "/bin/sh",
      args: [
        "-c",
        'cat >/dev/null; printf %s "$1"',
        "sh",
        JSON.stringify({ suppressOutput: true, word }),
      ],
      timeout: 30,
    },
  ],
});

const isWord = (line: string, word: string): boolean => {
  if (!line.includes(word)) return false;
  const frame = parsed(line);
  return frame?.type === "system" && frame.subtype === "hook_response";
};

const IS_UP = "tend-is-up";
const STANDS = "tend-still-stands";

const asked = (id: string, request: Fields): Uint8Array =>
  lineBytes(
    JSON.stringify({ type: "control_request", request_id: id, request }),
  );

const answerTo = (line: string, id: string): Fields | null => {
  if (!line.includes(id)) return null;
  const response = fieldsOf(parsed(line)?.response);
  return response.request_id === id ? response : null;
};

const stands = (effective: Fields, tends: Fields): boolean =>
  Object.entries(tends).every(([key, value]) => holds(effective[key], value));

const holds = (has: unknown, needs: unknown): boolean => {
  if (Array.isArray(needs))
    return (
      Array.isArray(has) &&
      needs.every((one) => has.some((other) => holds(other, one)))
    );
  if (isFields(needs))
    return (
      isFields(has) &&
      Object.entries(needs).every(([key, one]) => holds(has[key], one))
    );
  return has === needs;
};

const LOST = /^No conversation found with session ID\b.*/m;

type Piece = readonly [path: readonly string[], value: unknown];

const piecesOf = (value: unknown, at: readonly string[]): readonly Piece[] => {
  if (Array.isArray(value)) return value.map((one) => [[...at, "+"], one]);
  return isFields(value)
    ? Object.entries(value).flatMap(([key, one]) => piecesOf(one, [...at, key]))
    : [[at, value]];
};

const withPiece = (has: unknown, [[first, ...rest], value]: Piece): unknown => {
  if (first === undefined) return value;
  if (first === "+") return [...(Array.isArray(has) ? has : []), value];
  const fields = fieldsOf(has);
  return { ...fields, [first]: withPiece(fields[first], [rest, value]) };
};

const calledPiece = (key: string, [path, value]: Piece): string => {
  const at = [key, ...path.filter((one) => one !== "+")].join(".");
  return path.at(-1) === "+" ? `${at} ${JSON.stringify(value)}` : at;
};

const opened = async (
  piped: Piped,
  word: string,
  tends: Fields,
  settings: Fields,
  clock: Pick<Clock, "clearTimeout" | "setTimeout">,
): Promise<Opened> => {
  const heard = lines(piped.output)[Symbol.asyncIterator]();
  const kept: string[] = [];
  let isOver = false;
  let reading: Promise<unknown> = Promise.resolve();
  const until = <Found>(
    find: (line: string) => Found | null,
  ): Promise<Found | null> => {
    const found = (async () => {
      while (!isOver) {
        const next = await heard.next();
        if (next.done === true) return null;
        const one = isOver ? null : find(next.value);
        if (one !== null) return one;
        kept.push(next.value);
      }
      return null;
    })();
    reading = found.catch(() => null);
    return found;
  };
  const ended = (): Opened => {
    const said = new TextDecoder().decode(piped.errors()).trim();
    const lost = LOST.exec(said);
    return lost === null
      ? { kind: "ended", why: said || "it ended at once" }
      : { kind: "lost", why: lost[0] };
  };

  const say = (line: Uint8Array): Promise<unknown> =>
    piped.input.write(line).catch(() => null);

  const spoken = async (): Promise<Opened | "spoke"> => {
    await say(asked(IS_UP, { subtype: "get_settings" }));
    let first = await until((line) => {
      if (isWord(line, word)) return "spoke" as const;
      return answerTo(line, IS_UP) === null ? null : ("up" as const);
    });
    if (first === "up")
      first = await within(
        clock,
        SPEAKS_WITHIN_MS,
        until((line) => (isWord(line, word) ? ("spoke" as const) : null)),
        () => "up" as const,
      );
    if (first === "up") return NO_WORD;
    return first ?? ended();
  };

  const isHeld = (key: string): boolean =>
    (HOLDS as readonly string[]).includes(key);
  const holding = Object.keys(settings).filter(isHeld);
  const others = Object.keys(settings).filter((key) => !isHeld(key));
  const refused: string[] = [];
  const unanswered = new Set(others);
  let asks = 0;
  const takes = async (one: Fields): Promise<boolean | null> => {
    asks += 1;
    const id = `tend-setting-${asks}`;
    await say(asked(id, { subtype: "apply_flag_settings", settings: one }));
    const answer = await until((line) => answerTo(line, id));
    return answer === null ? null : answer.subtype === "success";
  };
  const held = async (): Promise<Opened | "taken"> => {
    for (const key of holding) {
      const whole = await takes({ [key]: settings[key] });
      if (whole === null) return ended();
      if (whole) continue;
      let has: unknown = undefined;
      for (const piece of piecesOf(settings[key], [])) {
        const next = withPiece(has, piece);
        const isTaken = await takes({ [key]: next });
        if (isTaken === null) return ended();
        if (isTaken) has = next;
        else refused.push(calledPiece(key, piece));
      }
    }
    return "taken";
  };
  const taken = async (): Promise<Opened | "taken"> => {
    for (const key of others) {
      if (key !== "env" && Object.hasOwn(tends, key))
        throw new Error(`${key} is Tend's own to set`);
      const isTaken = await takes({ [key]: settings[key] });
      if (isTaken === null) return ended();
      unanswered.delete(key);
      if (!isTaken) refused.push(key);
    }
    if (Object.keys(settings).length === 0) return "taken";
    await say(asked(STANDS, { subtype: "get_settings" }));
    const answer = await until((line) => answerTo(line, STANDS));
    if (answer === null) return ended();
    const effective = fieldsOf(fieldsOf(answer.response).effective);
    return stands(effective, tends) ? "taken" : NO_WORD;
  };

  const shut = (error: unknown): Opened => ({
    kind: "shut",
    why: thrownWords(error),
  });
  const first = await within(
    clock,
    OPENS_WITHIN_MS,
    spoken().catch(shut),
    () => NO_WORD,
  );
  if (first !== "spoke") return first;
  const forbids = await within<Opened | "taken">(
    clock,
    TAKES_WITHIN_MS,
    held().catch(shut),
    () => ({
      kind: "unsaid",
      why: "it did not say in time whether it took what the project denies or wants asked",
    }),
  );
  if (forbids !== "taken") return forbids;
  const then = await within(clock, TAKES_WITHIN_MS, taken().catch(shut), () => {
    isOver = true;
    return "taken" as const;
  });
  if (then !== "taken") return then;
  return {
    kind: "open",
    refused,
    unanswered: [...unanswered],
    lines: (async function* () {
      await reading;
      yield* kept;
      yield* { [Symbol.asyncIterator]: () => heard };
    })(),
  };
};

const WORD_BYTES = 16;

export type Began =
  | (Extract<Opened, { readonly kind: "open" }> & { readonly piped: Piped })
  | Exclude<Opened, { readonly kind: "open" }>
  | SpawnFault;

export const began = async (
  world: Pick<World, "clock" | "processes" | "random">,
  own: (word: string) => {
    readonly command: Command;
    readonly settings: Fields;
  },
  settings: Fields,
  signal: AbortSignal,
): Promise<Began> => {
  const word = tokenOf(world.random, WORD_BYTES);
  const tends = own(word);
  const started = await world.processes.pipe(tends.command);
  if (started.kind !== "started") return started;
  const { piped } = started;
  const stop = (): void => void piped.group.kill();
  signal.addEventListener("abort", stop, { once: true });
  if (signal.aborted) stop();
  const open = await opened(piped, word, tends.settings, settings, world.clock);
  signal.removeEventListener("abort", stop);
  if (open.kind === "open") return { ...open, piped };
  await piped.group.kill();
  return open.kind === "ended" && signal.aborted
    ? { kind: "shut", why: open.why }
    : open;
};
