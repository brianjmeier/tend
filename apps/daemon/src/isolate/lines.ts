export class LineTooLong extends Error {
  readonly characters: number;

  constructor(characters: number) {
    super(
      `a message from the source passed ${characters} characters, so the run was cut`,
    );
    this.characters = characters;
  }
}

export const linesOf = async function* (
  stream: ReadableStream<Uint8Array>,
  characters: number,
): AsyncGenerator<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffered = "";
  try {
    for (
      let read = await reader.read();
      !read.done;
      read = await reader.read()
    ) {
      buffered += decoder.decode(read.value, { stream: true });
      let newline = buffered.indexOf("\n");
      while (newline >= 0) {
        if (newline > characters) throw new LineTooLong(characters);
        yield buffered.slice(0, newline);
        buffered = buffered.slice(newline + 1);
        newline = buffered.indexOf("\n");
      }
      if (buffered.length > characters) throw new LineTooLong(characters);
    }
  } finally {
    reader.releaseLock();
  }
};
