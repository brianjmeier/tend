import {
  refusal,
  type Call,
  type Refused,
} from "../../../packages/client/src/index";
import { UNREACHABLE } from "../../../packages/client/src/real";
import {
  basedOnChoices,
  CHOICE_PREFIX,
  isRecord,
  sameJson,
  type Answer,
  type InputOf,
  type Json,
  type StoredChange,
} from "../../../packages/protocol/src/index";
import { done, refused } from "../../../packages/tend/src/answers";
import type { Timers } from "../../../packages/world/src/index";
import { storedOver, type Stored } from "../src/stored/stored";

type Asked = {
  readonly name: string;
  readonly key: string;
  readonly value: Json | null;
};

type Line = {
  readonly stored: Stored;
  readonly call: Call;
  readonly asked: readonly Asked[];
  readonly cut: () => void;
  readonly mend: () => void;
};

type Computer = {
  readonly at: (key: string) => Json | null;
  readonly put: (key: string, value: Json | null) => void;
  readonly line: (name: string, timers: Timers) => Line;
};

const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** A computer holding the person's stored facts as the daemon does, and lines to it that can be cut one by one. */
export const computer = (): Computer => {
  const facts = new Map<string, Json>();
  const waiting = new Set<() => void>();
  const at = (key: string): Json | null => facts.get(key) ?? null;
  const put = (key: string, value: Json | null): void => {
    if (value === null) facts.delete(key);
    else facts.set(key, wire(value));
    [...waiting].forEach((look) => look());
  };
  const write = (key: string, value: Json | null): Answer => {
    if (value === null || !key.startsWith(CHOICE_PREFIX) || !isRecord(value)) {
      put(key, value);
      return done("stored", key);
    }
    const { previous, ...kept } = value;
    if (!basedOnChoices(at(key), kept, previous))
      return refused("invalid", "The saved picks have changed.");
    put(key, kept);
    return done("stored", key);
  };
  const next = (
    { held }: InputOf<"stored.next">,
    dropped: Set<() => void>,
  ): Promise<StoredChange | Refused> =>
    new Promise((resolve) => {
      const end = (change: StoredChange | Refused): void => {
        waiting.delete(look);
        dropped.delete(drop);
        resolve(change);
      };
      const look = (): void => {
        const moved = held.find(
          ({ key, heard }) =>
            heard.kind === "nothing" || !sameJson(at(key), heard.value),
        );
        if (moved !== undefined)
          end({ kind: "changed", key: moved.key, value: at(moved.key) });
      };
      const drop = (): void => end(refusal("unreachable", UNREACHABLE));
      waiting.add(look);
      dropped.add(drop);
      look();
    });
  return {
    at,
    put,
    line: (name, timers) => {
      let up = true;
      const asked: Asked[] = [];
      const dropped = new Set<() => void>();
      const call = (async (procedure: string, input: Asked) => {
        if (procedure !== "stored.next")
          asked.push({
            name: procedure,
            key: input.key,
            value: input.value ?? null,
          });
        if (!up) return refusal("unreachable", UNREACHABLE);
        if (procedure === "stored.read") return { value: wire(at(input.key)) };
        if (procedure === "stored.write") return write(input.key, input.value);
        if (procedure === "stored.next")
          return next(input as unknown as InputOf<"stored.next">, dropped);
        throw new Error(`${procedure} was not expected`);
      }) as unknown as Call;
      return {
        stored: storedOver(call, timers, name),
        call,
        asked,
        cut: () => {
          up = false;
          [...dropped].forEach((drop) => drop());
        },
        mend: () => {
          up = true;
        },
      };
    },
  };
};
