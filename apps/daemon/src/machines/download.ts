// Only the short-lived download helper reads archive bytes. Home handles
// metadata and gives SSH a file, including when the cache is already warm.
import { open, rename, rm, mkdir, lstat } from "node:fs/promises";
import { dirname } from "node:path";

const MAX_REDIRECTS = 5;
const download = async (address: string, signal: AbortSignal) => {
  let url = new URL(address);
  for (let n = 0; n <= MAX_REDIRECTS; n++) {
    if (url.protocol !== "https:")
      throw new Error("Peer downloads require HTTPS");
    const response = await fetch(url, {
      redirect: "manual",
      signal,
      headers: { "accept-encoding": "identity" },
    });
    const next = response.headers.get("location");
    if (response.status === 200 && response.body) return response.body;
    await response.body?.cancel();
    if (!next || ![301, 302, 303, 307, 308].includes(response.status))
      throw new Error(`Peer download returned HTTP ${response.status}`);
    url = new URL(next, url);
  }
  throw new Error("Too many redirects downloading a peer");
};

type ReadArchive = (
  url: string,
  signal: AbortSignal,
) => Promise<ReadableStream<Uint8Array>>;

const verify = async (
  stream: ReadableStream<Uint8Array>,
  expected: string,
  size: number,
  signal: AbortSignal,
  write?: (chunk: Uint8Array) => Promise<void>,
) => {
  const hash = new Bun.CryptoHasher("sha256");
  let bytes = 0;
  for await (const chunk of stream) {
    signal.throwIfAborted();
    bytes += chunk.length;
    if (bytes > size) throw new Error(`Peer download exceeds ${size} bytes`);
    hash.update(chunk);
    if (write) await write(chunk);
  }
  if (bytes !== size)
    throw new Error(`Peer download has ${bytes} bytes, expected ${size}`);
  return hash.digest("hex") === expected;
};

export const downloadArchive = async (
  url: string,
  path: string,
  expected: string,
  size: number,
  signal: AbortSignal,
  read: ReadArchive = download,
) => {
  if (
    !Number.isSafeInteger(size) ||
    size <= 0 ||
    !/^[0-9a-f]{64}$/.test(expected)
  )
    throw new Error("Invalid peer archive metadata");
  signal.throwIfAborted();
  const existing = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (
    existing?.isFile() &&
    existing.size === size &&
    (await verify(Bun.file(path).stream(), expected, size, signal))
  )
    return;
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temp = path + "." + crypto.randomUUID() + ".partial";
  const file = await open(temp, "wx", 0o600);
  try {
    try {
      const stream = await read(url, signal);
      const valid = await verify(
        stream,
        expected,
        size,
        signal,
        async (chunk) => {
          let at = 0;
          while (at < chunk.length) {
            const { bytesWritten } = await file.write(
              chunk,
              at,
              chunk.length - at,
            );
            if (!bytesWritten) throw new Error("Could not write peer archive");
            at += bytesWritten;
          }
        },
      );
      if (!valid) throw new Error("Peer download has the wrong sha256");
      await file.sync();
    } finally {
      await file.close();
    }
    signal.throwIfAborted();
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
};
