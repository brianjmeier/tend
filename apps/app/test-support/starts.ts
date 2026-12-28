import type { NoteKeep } from "../src/descriptions/starts";
import type { MemoryNotes } from "../scenes/notes";

export { memoryNotes, type MemoryNotes } from "../scenes/notes";

export const answeredLater = (
  held: MemoryNotes,
): {
  readonly keeps: (key: string) => NoteKeep;
  readonly answer: () => void;
} => {
  const waiting: (() => void)[] = [];
  const keeps = (key: string): NoteKeep => {
    const keep = held.keeps(key);
    return {
      ...keep,
      write: (text) => {
        const written = keep.write(text);
        return new Promise((resolve) => waiting.push(() => resolve(written)));
      },
    };
  };
  return {
    keeps,
    answer: () => waiting.splice(0).forEach((answer) => answer()),
  };
};
