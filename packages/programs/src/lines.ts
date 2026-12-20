import type { Input } from "../../world/src/index";

const encoder = new TextEncoder();

export async function* lines(
  stream: ReadableStream<Uint8Array>,
): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  const reader = stream.getReader();
  let held = "";
  try {
    let read = await reader.read();
    while (read.done !== true) {
      held += decoder.decode(read.value, { stream: true });
      let start = 0;
      let end = held.indexOf("\n", start);
      while (end >= 0) {
        const lineEnd =
          end > start && held.charCodeAt(end - 1) === 13 ? end - 1 : end;
        yield held.slice(start, lineEnd);
        start = end + 1;
        end = held.indexOf("\n", start);
      }
      if (start > 0) held = held.slice(start);
      read = await reader.read();
    }
  } finally {
    reader.releaseLock();
  }
  held += decoder.decode();
  if (held !== "") yield held;
}

export const lineBytes = (line: string): Uint8Array =>
  encoder.encode(`${line}\n`);

export const lineWriter = (
  input: Input,
): ((line: string) => Promise<boolean>) => {
  let written: Promise<boolean> = Promise.resolve(true);
  return (line) => {
    const bytes = lineBytes(line);
    written = written.then(() =>
      input.write(bytes).then(
        () => true,
        () => false,
      ),
    );
    return written;
  };
};
