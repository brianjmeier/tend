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
import { FAKE_START, manualClock } from "../../../../packages/world/src/fake";
import type { Timers } from "../../../../packages/world/src/index";
import { DOWNLOAD_SILENT_MS, downloadArchive } from "./download";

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
        manualClock(FAKE_START),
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
        downloadArchive(
          url,
          path,
          expected,
          7,
          manualClock(FAKE_START),
          stop.signal,
          async () => {
            if (body === "archive") stop.abort(new Error("cancelled"));
            return new Blob([body]).stream();
          },
        ),
      ).rejects.toThrow(why);
      expect(await readdir(root)).toEqual([]);
    }
    await expect(
      downloadArchive(
        "http://example.invalid",
        path,
        expected,
        7,
        manualClock(FAKE_START),
        new AbortController().signal,
      ),
    ).rejects.toThrow("HTTPS");
    expect(await readdir(root)).toEqual([]);
  }));

test("a slow download goes on while anything arrives, and ends with nothing kept once nothing has for a minute", () =>
  fixture(async (path, root) => {
    const clock = manualClock(FAKE_START);
    let armed = Promise.withResolvers<void>();
    const timers: Timers = {
      ...clock,
      setTimeout: (run, ms) => {
        const timer = clock.setTimeout(run, ms);
        armed.resolve();
        return timer;
      },
    };
    const waiting = async () => {
      await armed.promise;
      armed = Promise.withResolvers();
    };
    let feed!: ReadableStreamDefaultController<Uint8Array>;
    const downloading = downloadArchive(
      url,
      path,
      expected,
      7,
      timers,
      new AbortController().signal,
      async (_url, signal) =>
        new ReadableStream<Uint8Array>({
          start: (controller) => {
            feed = controller;
            signal.addEventListener("abort", () =>
              controller.error(signal.reason),
            );
          },
        }),
    );
    const ended = downloading.then(
      () => "done",
      (error: Error) => error.message,
    );
    await waiting();
    for (const letter of "archiv") {
      clock.advance(DOWNLOAD_SILENT_MS - 1);
      feed.enqueue(new TextEncoder().encode(letter));
      await waiting();
    }
    clock.advance(DOWNLOAD_SILENT_MS);
    expect(await ended).toContain("brought nothing for 60 s");
    expect(await readdir(root)).toEqual([]);
    expect(clock.pending()).toEqual([]);
  }));
