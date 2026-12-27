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

export const sentOf = (newestFirst: Iterable<string>): readonly string[] => {
  const kept: string[] = [];
  let room = SENT_BYTES;
  for (const line of newestFirst) {
    const words = line.trim();
    if (words === "" || words === kept.at(-1)) continue;
    const size = bytesOf(words);
    if (size > room) break;
    kept.push(words);
    room -= size;
    if (kept.length === SENT_KEPT || room === 0) break;
  }
  return kept.reverse();
};
