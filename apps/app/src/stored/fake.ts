import type { Json } from "../../../../packages/protocol/src/index";
import type { Stored, StoredRead } from "./stored";

type Follower = {
  readonly key: string;
  readonly heard: (read: StoredRead) => void;
  last: string;
};

export type FakeStored = Stored & {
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
  return {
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
    cut: () => {
      cut = true;
    },
    mend: () => {
      cut = false;
      tell();
    },
  };
};
