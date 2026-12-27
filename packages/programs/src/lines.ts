import { lineSplitter } from "../../protocol/src/lines";
import type { Input } from "../../world/src/index";

const encoder = new TextEncoder();

export async function* lines(
  stream: ReadableStream<Uint8Array>,
): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  const reader = stream.getReader();
  const split = lineSplitter();
  try {
    let read = await reader.read();
    while (read.done !== true) {
      const text = decoder.decode(read.value, { stream: true });
      for (const line of split.read(text))
        yield line.endsWith("\r") ? line.slice(0, -1) : line;
      read = await reader.read();
    }
  } finally {
    reader.releaseLock();
  }
  const last = split.end(decoder.decode());
  if (last !== "") yield last;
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
