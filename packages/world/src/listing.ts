import type { Files } from "./index";

type Read = (path: string, regularFiles?: Set<string>) => Promise<string[]>;

const readers = new WeakMap<Files["list"], Read>();

export const listing = (read: Read): Files["list"] => {
  const list = (path: string) => read(path);
  readers.set(list, read);
  return list;
};

export const listWithHints = (
  files: Pick<Files, "list">,
  path: string,
  regularFiles: Set<string>,
): Promise<string[]> =>
  readers.get(files.list)?.(path, regularFiles) ?? files.list(path);
