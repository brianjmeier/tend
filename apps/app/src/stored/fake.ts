import type { Json } from "../../../../packages/protocol/src/index";
import type { Stored, StoredRead } from "./stored";

type Follower = {
  readonly key: string;
  readonly heard: (read: StoredRead) => void;
  last: string;
};

/** The computer's side: its facts as they are read and written there. */
export type Facts = {
  readonly read: (key: string) => Promise<StoredRead>;
  readonly write: (key: string, value: Json | null) => Promise<string | null>;
  readonly follow: Stored["follow"];
};

export const storedOn = (facts: Facts): Stored => ({
  read: facts.read,
  change: async (key, next) => {
    const read = await facts.read(key);
    if (read.kind === "refused") return read.why;
    const change = next(read.value);
    return change.kind === "stays"
      ? change.why
      : facts.write(key, change.value);
  },
  follow: facts.follow,
});

export type FakeStored = Facts & {
  readonly change: Stored["change"];
  readonly cut: () => void;
  readonly mend: () => void;
};

export const fakeStored = (): FakeStored => {
  const facts = new Map<string, Json>();
  const followers = new Set<Follower>();
  let cut = false;
  const readOf = (key: string): StoredRead => ({
    kind: "read",
    value: facts.get(key) ?? null,
  });
  const told = (follower: Follower): void => {
    const now = JSON.stringify(facts.get(follower.key) ?? null);
    if (now === follower.last) return;
    follower.last = now;
    follower.heard(readOf(follower.key));
  };
  const tell = (): void => {
    if (!cut) followers.forEach(told);
  };
  const computer: Facts = {
    read: async (key) => readOf(key),
    write: async (key, value) => {
      if (value === null) facts.delete(key);
      if (value !== null) facts.set(key, value);
      tell();
      return null;
    },
    follow: (key, heard) => {
      const follower: Follower = {
        key,
        heard,
        last: JSON.stringify(facts.get(key) ?? null),
      };
      followers.add(follower);
      heard(readOf(key));
      return () => {
        followers.delete(follower);
      };
    },
  };
  return {
    ...computer,
    change: async (key, next) => {
      const change = next(facts.get(key) ?? null);
      return change.kind === "stays"
        ? change.why
        : computer.write(key, change.value);
    },
    cut: () => {
      cut = true;
    },
    mend: () => {
      cut = false;
      tell();
    },
  };
};
