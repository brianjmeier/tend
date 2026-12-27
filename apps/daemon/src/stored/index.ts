import {
  CHOICE_PREFIX,
  type Call,
  STORED_FACT_BYTES,
  STORED_FACTS,
  STORED_FOLLOWER_BYTES,
  STORED_FOLLOWS,
  STORED_NAME_BYTES,
  STORED_WAIT_MS,
  type Answer,
  type Json,
  type StoredChange,
  type StoredFact,
  type StoredHeld,
} from "../../../../packages/protocol/src/index";
import { done, refused } from "../../../../packages/tend/src/answers";
import { thrownWords, type Timers } from "../../../../packages/world/src/index";
import { choicesToStore } from "./choices";
import { partOf, STORED } from "./parts";
import type { Read } from "../serve/index";
import type { Doc, Writer } from "../state/index";

export type Stored = {
  read(key: string): Read<StoredFact>;
  write(key: string, value: Json | null): Promise<Answer>;
  next(
    follower: string,
    held: readonly StoredHeld[],
    signal: AbortSignal,
  ): Promise<Read<StoredChange>>;
};

const bytesOf = (text: string): number => new TextEncoder().encode(text).length;

const namedRefusal = (
  thing: string,
  most: number,
  name: string,
): string | null => {
  if (name.length === 0) return `${thing} needs a name, and this one has none.`;
  const bytes = bytesOf(name);
  return bytes > most
    ? `${thing}'s name is at most ${most} bytes, and this one is ${bytes} bytes.`
    : null;
};

const nameRefusal = (key: string): string | null =>
  namedRefusal("A stored fact", STORED_NAME_BYTES, key);

const waitRefusal = (
  follower: string,
  held: readonly StoredHeld[],
): string | null => {
  const unnamed = namedRefusal("A follower", STORED_FOLLOWER_BYTES, follower);
  if (unnamed !== null) return unnamed;
  if (held.length > STORED_FOLLOWS)
    return `One wait follows at most ${STORED_FOLLOWS} facts, and this one follows ${held.length}.`;
  return (
    held.map((one) => nameRefusal(one.key)).find((why) => why !== null) ?? null
  );
};

const valueIn = (doc: Doc, key: string): Json | null => doc.part(partOf(key));

const countIn = (doc: Doc): number =>
  doc.keys().filter((part) => part.startsWith(STORED)).length;

const same = (one: Json | null, other: Json | null): boolean =>
  JSON.stringify(one) === JSON.stringify(other);

const factOf = (value: Json | null): Read<StoredFact> => ({
  kind: "read",
  answer: { value },
});

const unnamed = <T>(why: string): Read<T> => ({
  kind: "refused",
  error: "invalid",
  why,
});

const changedIn = (
  doc: Doc,
  held: readonly StoredHeld[],
): StoredChange | null => {
  const moved = held.find(
    (one) =>
      one.heard.kind === "nothing" ||
      !same(valueIn(doc, one.key), one.heard.value),
  );
  return moved === undefined
    ? null
    : { kind: "changed", key: moved.key, value: valueIn(doc, moved.key) };
};

const UNCHANGED: StoredChange = { kind: "unchanged" };

const REPLACED: StoredChange = { kind: "replaced" };

const changeOf = (change: StoredChange): Read<StoredChange> => ({
  kind: "read",
  answer: change,
});

const FULL = `Tend stores at most ${STORED_FACTS} facts, and all ${STORED_FACTS} are taken: remove one before storing another under a new name.`;

type Made =
  | {
      readonly kind: "written";
      readonly answer: Answer;
      readonly value: Json | null;
    }
  | { readonly kind: "refused"; readonly answer: Answer };

export const storedOn = (
  writer: Writer,
  timers: Timers,
  questions: (doc: Doc) => readonly (readonly Call[])[],
): Stored => {
  const committed = async (
    key: string,
    change: (doc: Doc) => Made,
  ): Promise<Answer> => {
    let answer: Answer = done("stored", key);
    try {
      await writer.commit((doc) => {
        const made = change(doc);
        answer = made.answer;
        return made.kind === "refused"
          ? new Map()
          : new Map([[partOf(key), made.value]]);
      });
      return answer;
    } catch (error) {
      return refused(
        "unreachable",
        `Tend could not store ${key}: ${thrownWords(error)}`,
      );
    }
  };

  const open = new Map<string, () => void>();

  const next = (
    follower: string,
    held: readonly StoredHeld[],
    signal: AbortSignal,
  ): Promise<Read<StoredChange>> => {
    open.get(follower)?.();
    const at = changedIn(writer.doc(), held);
    if (at !== null || held.length === 0 || signal.aborted)
      return Promise.resolve(changeOf(at ?? UNCHANGED));
    return new Promise((resolve) => {
      const own = new AbortController();
      const end = (change: StoredChange): void => {
        if (own.signal.aborted) return;
        own.abort();
        timers.clearTimeout(timer);
        signal.removeEventListener("abort", quiet);
        if (open.get(follower) === replace) open.delete(follower);
        resolve(changeOf(change));
      };
      const quiet = (): void => end(UNCHANGED);
      const replace = (): void => end(REPLACED);
      const timer = timers.setTimeout(quiet, STORED_WAIT_MS);
      open.set(follower, replace);
      signal.addEventListener("abort", quiet, { once: true });
      writer.watch((doc) => {
        const moved = changedIn(doc, held);
        if (moved !== null) end(moved);
      }, own.signal);
    });
  };

  return {
    read: (key) => {
      const why = nameRefusal(key);
      return why === null ? factOf(valueIn(writer.doc(), key)) : unnamed(why);
    },
    write: async (key, value) => {
      const why = nameRefusal(key);
      if (why !== null) return refused("invalid", why);
      if (value === null && key.startsWith(CHOICE_PREFIX))
        return refused("invalid", "The open question owns its saved choices.");
      if (value === null)
        return committed(key, () => ({
          kind: "written",
          answer: done("removed", key),
          value: null,
        }));
      const bytes = bytesOf(JSON.stringify(value));
      if (bytes > STORED_FACT_BYTES)
        return refused(
          "invalid",
          `A stored fact holds at most ${STORED_FACT_BYTES} bytes, and this one is ${bytes} bytes: store less under one name.`,
        );
      return committed(key, (doc) => {
        const current = valueIn(doc, key);
        const next = key.startsWith(CHOICE_PREFIX)
          ? choicesToStore(key, value, current, questions(doc))
          : value;
        if (next === null)
          return {
            kind: "refused",
            answer: refused(
              "invalid",
              "The questions or their saved picks have changed.",
            ),
          };
        return current === null && countIn(doc) >= STORED_FACTS
          ? { kind: "refused", answer: refused("invalid", FULL) }
          : { kind: "written", answer: done("stored", key), value: next };
      });
    },
    next: (follower, held, signal) => {
      const why = waitRefusal(follower, held);
      return why === null
        ? next(follower, held, signal)
        : Promise.resolve(unnamed(why));
    },
  };
};
