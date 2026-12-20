import type { Timers } from "../../../../packages/world/src/index";

export const DRAFT_SAVE_MS = 350;

export type Draft = {
  readonly value: () => string;
  readonly edit: (next: string) => void;
  readonly observe: (kept: string) => void;
  readonly disconnect: () => void;
  readonly reconnect: () => void;
  readonly flush: () => void;
};

type Edit = { readonly value: string; readonly version: number };

type Armed = { readonly handle: unknown };

export const draftKeeper = (
  save: (text: string) => Promise<void>,
  failed: (error: unknown) => void,
  timers: Timers,
): Draft => {
  let value = "";
  let version = 0;
  let dirty = false;
  let observed = "";
  let saved: string | null = "";
  let timer: Armed | null = null;
  let queued: Edit | null = null;
  let writing = false;
  let connected = true;
  let connectionVersion = 0;

  const disarm = (): void => {
    if (timer !== null) timers.clearTimeout(timer.handle);
    timer = null;
  };

  const written = async (edit: Edit): Promise<void> => {
    const connection = connectionVersion;
    try {
      if (edit.value !== saved) await save(edit.value);
      if (connection !== connectionVersion) return;
      saved = edit.value;
      if (edit.version === version && observed === value) dirty = false;
    } catch (error) {
      if (connection !== connectionVersion) return;
      saved = null;
      failed(error);
    }
  };

  const drain = async (): Promise<void> => {
    if (writing) return;
    writing = true;
    try {
      while (connected && queued !== null) {
        const edit: Edit = queued;
        queued = null;
        await written(edit);
      }
    } finally {
      writing = false;
    }
  };

  const flush = (): void => {
    disarm();
    if (!dirty || !connected) return;
    queued = { value, version };
    void drain();
  };

  return {
    value: () => value,
    edit: (next) => {
      value = next;
      version += 1;
      dirty = true;
      disarm();
      if (next === "") flush();
      else timer = { handle: timers.setTimeout(flush, DRAFT_SAVE_MS) };
    },
    observe: (kept) => {
      observed = kept;
      if (dirty) {
        if (
          !writing &&
          timer === null &&
          queued === null &&
          saved === value &&
          kept === value
        )
          dirty = false;
        saved = null;
        return;
      }
      saved = kept;
      if (kept !== value) {
        value = kept;
        version += 1;
      }
    },
    disconnect: () => {
      connected = false;
      connectionVersion += 1;
      saved = null;
      disarm();
      queued = null;
    },
    reconnect: () => {
      if (connected) return;
      connected = true;
      flush();
    },
    flush,
  };
};
