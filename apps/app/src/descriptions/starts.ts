import { createContext } from "react";

import type { Written } from "../../../../packages/client/src/pairing";
import type { PageBody } from "../../../../packages/protocol/src/index";
import type { PressedOn } from "../../../../packages/view/src/index";
import type { Timers } from "../../../../packages/world/src/index";
import { storageKeep } from "../phone/keep";

export type Scripted = Extract<PageBody, { readonly kind: "scripted" }>;

export type NoteKeep = {
  readonly read: () => string | null;
  readonly write: (text: string) => Written | Promise<Written>;
  readonly clear: () => void;
};

export type Keeps = (key: string) => NoteKeep;

export const storageKeeps =
  (storage: Pick<Storage, "getItem" | "setItem" | "removeItem">): Keeps =>
  (key) =>
    storageKeep(storage, key);

export const SETTLED_MS = 5_000;

export const STARTS_PREFIX = "tend.page.starting.";

export const startKey = (on: PressedOn): string =>
  `${STARTS_PREFIX}${JSON.stringify([on.board, on.region])}`;

export const markOf = (body: Scripted): string =>
  JSON.stringify([body.html, body.presses, body.tells]);

export const fileMarkOf = (hash: string): string =>
  JSON.stringify(["file", hash]);

export type PageStart = {
  readonly stoppedLastTime: () => boolean;
  readonly starting: () => Promise<Written>;
  readonly settle: () => () => void;
  readonly ended: () => void;
};

export type StartNotes = {
  readonly start: (
    timers: Pick<Timers, "setTimeout" | "clearTimeout">,
    on: PressedOn,
    mark: string,
  ) => PageStart;
};

export const startNotes = (keeps: Keeps): StartNotes => {
  const writtenHere = new Set<string>();
  const settling = new Map<string, number>();
  const counted = (key: string, by: number): number => {
    const now = (settling.get(key) ?? 0) + by;
    if (now === 0) settling.delete(key);
    else settling.set(key, now);
    return now;
  };
  return {
    start: (timers, on, mark) => {
      const key = startKey(on);
      const keep = keeps(key);
      let inside = false;
      const left = (): void => {
        if (!inside) return;
        inside = false;
        if (counted(key, -1) === 0 && keep.read() === mark) keep.clear();
      };
      return {
        stoppedLastTime: () => !writtenHere.has(key) && keep.read() === mark,
        starting: async () => {
          const writing = keep.write(mark);
          writtenHere.add(key);
          if (!inside) counted(key, 1);
          inside = true;
          return writing;
        },
        settle: () => {
          const handle = timers.setTimeout(left, SETTLED_MS);
          return () => timers.clearTimeout(handle);
        },
        ended: left,
      };
    },
  };
};

export const StartNotesContext = createContext<StartNotes | null>(null);
