import {
  memoryKeep,
  type Keep,
  type MemoryKeep,
} from "../../../packages/client/src/pairing";
import { startNotes, type StartNotes } from "../src/descriptions/starts";

export type MemoryNotes = {
  readonly keeps: (key: string) => Keep;
  readonly notes: StartNotes;
  readonly kept: (key: string) => string | null;
  readonly relaunched: () => StartNotes;
};

export const memoryNotes = (): MemoryNotes => {
  const held = new Map<string, MemoryKeep>();
  const keeps = (key: string): Keep => {
    const keep = held.get(key) ?? memoryKeep();
    held.set(key, keep);
    return keep;
  };
  return {
    keeps,
    notes: startNotes(keeps),
    kept: (key) => held.get(key)?.text() ?? null,
    relaunched: () => startNotes(keeps),
  };
};
