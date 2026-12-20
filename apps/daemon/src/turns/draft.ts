import { FileError, type Files } from "../../../../packages/world/src/index";

export const DRAFT_FILE = "draft.txt";

export const SENT_KEPT = 100;

export const SENT_BYTES = 128 * 1024;

const bytesOf = (words: string): number =>
  new TextEncoder().encode(words).byteLength;

export const readDraft = async (
  files: Files,
  path: string,
): Promise<string> => {
  try {
    return new TextDecoder().decode(await files.read(path));
  } catch (error) {
    if (error instanceof FileError && error.kind === "missing") return "";
    throw error;
  }
};

export const writeDraft = (
  files: Files,
  path: string,
  draft: string,
): Promise<void> =>
  draft === ""
    ? files.remove(path)
    : files.writePrivate(path, new TextEncoder().encode(draft));

export const sentOf = (lines: readonly string[]): readonly string[] => {
  const kept: string[] = [];
  for (const line of lines) {
    const words = line.trim();
    if (words !== "" && kept.at(-1) !== words) kept.push(words);
  }
  const newest = kept.slice(-SENT_KEPT);
  let room = SENT_BYTES;
  let from = newest.length;
  while (from > 0 && bytesOf(newest[from - 1]!) <= room) {
    room -= bytesOf(newest[from - 1]!);
    from -= 1;
  }
  return newest.slice(from);
};
