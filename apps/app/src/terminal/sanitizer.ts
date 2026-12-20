const ESC = 0x1b;

const CSI = 0x5b;

const MOST_HELD_CSI_BYTES = 4096;

const BACKGROUND_RESET = Uint8Array.from([ESC, CSI, 0x34, 0x39, 0x6d]);

const NOTHING = new Uint8Array();

export type Sanitizer = {
  readonly reset: () => Uint8Array;
  readonly write: (bytes: Uint8Array) => Uint8Array;
};

const isFinal = (byte: number): boolean => byte >= 0x40 && byte <= 0x7e;

const isParameter = (byte: number): boolean => byte >= 0x20 && byte <= 0x3f;

export const colourKeepingSanitizer = (): Sanitizer => {
  let held: number[] = [];
  let streaming = false;
  let streamedUnfinished = false;
  return {
    reset: () => {
      const abort =
        streaming || streamedUnfinished ? BACKGROUND_RESET.slice() : NOTHING;
      held = [];
      streaming = false;
      streamedUnfinished = false;
      return abort;
    },
    write: (bytes) => {
      if (bytes.length === 0) return NOTHING;
      if (held.length === 0 && !streaming && bytes.indexOf(ESC) === -1)
        return bytes;
      const output = new Uint8Array(held.length + bytes.length);
      let written = 0;
      const flushHeld = (): void => {
        for (let index = 0; index < held.length; index += 1) {
          output[written] = held[index]!;
          written += 1;
        }
        held = [];
      };
      let index = 0;
      while (index < bytes.length) {
        if (held.length === 0 && !streaming) {
          const escAt = bytes.indexOf(ESC, index);
          if (escAt === -1) {
            output.set(bytes.subarray(index), written);
            written += bytes.length - index;
            index = bytes.length;
          } else {
            if (escAt > index) {
              output.set(bytes.subarray(index, escAt), written);
              written += escAt - index;
            }
            held.push(ESC);
            index = escAt + 1;
          }
        } else {
          const byte = bytes[index]!;
          index += 1;
          if (streaming) {
            if (byte === ESC) {
              streaming = false;
              streamedUnfinished = true;
              held = [byte];
            } else {
              output[written] = byte;
              written += 1;
              if (isFinal(byte)) streaming = false;
            }
          } else if (held.length === 1) {
            held.push(byte);
            if (byte !== CSI) {
              flushHeld();
              streamedUnfinished = false;
            }
          } else if (byte === ESC) {
            held = [byte];
          } else {
            held.push(byte);
            if (isFinal(byte) || !isParameter(byte)) {
              flushHeld();
              streamedUnfinished = false;
            } else if (held.length > MOST_HELD_CSI_BYTES) {
              flushHeld();
              streaming = true;
              streamedUnfinished = false;
            }
          }
        }
      }
      return written === 0 ? NOTHING : output.subarray(0, written);
    },
  };
};
