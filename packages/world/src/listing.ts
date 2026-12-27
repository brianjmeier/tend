import type { Files } from "./index";

type Read = (path: string, regularFiles?: Set<string>) => Promise<string[]>;

// Keep Files.list unary, including when passed to Array.map. Tie hints to the
// actual list function so a wrapper that filters entries is never bypassed.
const readers = new WeakMap<Files["list"], Read>();

export const listing = (read: Read): Files["list"] => {
  const list = (path: string) => read(path);
  readers.set(list, read);
  return list;
};

// Hints are for a single read-only listing. Recheck before acting on an entry.
export const listWithHints = (
  files: Pick<Files, "list">,
  path: string,
  regularFiles: Set<string>,
): Promise<string[]> =>
  readers.get(files.list)?.(path, regularFiles) ?? files.list(path);
