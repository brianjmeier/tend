import type { Unpack } from "./index";

const PACKING = "deflate-raw";
const FED_AT_ONCE = 16 * 1024;

const fed = (bytes: Uint8Array): ReadableStream<Uint8Array<ArrayBuffer>> => {
  let at = 0;
  return new ReadableStream({
    pull: (to) => {
      if (at >= bytes.length) return to.close();
      to.enqueue(bytes.slice(at, at + FED_AT_ONCE));
      at += FED_AT_ONCE;
    },
  });
};

/** What unpacks here, or null where nothing does: iOS before 16.4. */
export const realUnpack = (): Unpack | null => {
  try {
    new DecompressionStream(PACKING);
  } catch {
    return null;
  }
  return async (bytes, length) => {
    const out = new Uint8Array(length);
    let at = 0;
    const reader = fed(bytes)
      .pipeThrough(new DecompressionStream(PACKING))
      .getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (at + value.length > length) {
        await reader.cancel();
        throw new Error("it unpacks to more than it said");
      }
      out.set(value, at);
      at += value.length;
    }
    if (at < length) throw new Error("it unpacks to less than it said");
    return out;
  };
};
