import { expect, test } from "bun:test";
import {
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { downloadArchive } from "./download";

const url = "https://example.invalid/peer";
const expected = new Bun.CryptoHasher("sha256").update("archive").digest("hex");
const fixture = async (run: (path: string, root: string) => Promise<void>) => {
  const root = await mkdtemp(join(tmpdir(), "peer-download-"));
  try {
    await run(join(root, "peer"), root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
};

test("cold and warm peers get verified owner-only bytes, with a re-download after a same-size corruption", () =>
  fixture(async (path, root) => {
    let reads = 0;
    const prepare = () =>
      downloadArchive(
        url,
        path,
        expected,
        7,
        new AbortController().signal,
        async () => {
          reads++;
          return new ReadableStream<Uint8Array>({
            start(controller) {
              for (const text of ["a", "rch", "ive"])
                controller.enqueue(new TextEncoder().encode(text));
              controller.close();
            },
          });
        },
      );
    await prepare();
    const first = await stat(path);
    expect(first.mode & 0o777).toBe(0o600);
    await prepare();
    expect((await stat(path)).ino).toBe(first.ino);
    expect(reads).toBe(1);
    await writeFile(path, "corrupt");
    await prepare();
    expect(reads).toBe(2);
    expect(await readFile(path, "utf8")).toBe("archive");
    expect(await readdir(root)).toEqual(["peer"]);
  }));

test("a bad hash, truncation, oversized download, or cancellation leaves no partial archive", () =>
  fixture(async (path, root) => {
    for (const [body, why] of [
      ["corrupt", "sha256"],
      ["ar", "expected 7"],
      ["archive!", "exceeds"],
      ["archive", "cancelled"],
    ] as const) {
      const stop = new AbortController();
      await expect(
        downloadArchive(url, path, expected, 7, stop.signal, async () => {
          if (body === "archive") stop.abort(new Error("cancelled"));
          return new Blob([body]).stream();
        }),
      ).rejects.toThrow(why);
      expect(await readdir(root)).toEqual([]);
    }
    await expect(
      downloadArchive(
        "http://example.invalid",
        path,
        expected,
        7,
        new AbortController().signal,
      ),
    ).rejects.toThrow("HTTPS");
    expect(await readdir(root)).toEqual([]);
  }));
