type NativeBase64 = typeof Uint8Array & {
  readonly fromBase64?: (base64: string) => Uint8Array;
};

const nativeFromBase64 = (Uint8Array as NativeBase64).fromBase64;

export const bytesOf = (base64: string): Uint8Array => {
  if (nativeFromBase64 !== undefined) return nativeFromBase64(base64);
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1)
    out[index] = binary.charCodeAt(index);
  return out;
};

const ENCODE_SLICE = 0x8000;

export const base64Of = (bytes: Uint8Array): string => {
  const native = bytes as Uint8Array & { readonly toBase64?: () => string };
  if (typeof native.toBase64 === "function") return native.toBase64();
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += ENCODE_SLICE) {
    binary += String.fromCharCode(
      ...bytes.subarray(offset, offset + ENCODE_SLICE),
    );
  }
  return btoa(binary);
};
