import { expect } from "bun:test";
import { fileURLToPath } from "node:url";

import { browserTest } from "../../../../packages/renderer/src/boards/test-support/browser";
import { realWorld } from "../../../../packages/world/src/real";

const KEEP = fileURLToPath(new URL("./send-keep.ts", import.meta.url));

browserTest(
  "a file on its way is kept over a reload, byte for byte, until it is dropped, and a message is one window's until that window lets it go",
  async () => {
    const built = await Bun.build({ entrypoints: [KEEP], target: "browser" });
    const code = await built.outputs[0]!.text();
    const server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: (request) =>
        new URL(request.url).pathname === "/keep.js"
          ? new Response(code, {
              headers: { "content-type": "text/javascript" },
            })
          : new Response("<!doctype html><title>Keep</title>", {
              headers: { "content-type": "text/html" },
            }),
    });
    const page = `http://127.0.0.1:${server.port}/`;
    const within = (body: string): string => `(async () => {
      const { sendKeepIn } = await import("/keep.js");
      const said = [];
      const keep = () => sendKeepIn(indexedDB, navigator.locks, (why, error) =>
        said.push(why + ": " + error));
      const one = keep();
      ${body}
    })()`;
    const view = realWorld().openWebView(200, 100);
    try {
      await view.navigate(page);
      await view.evaluate(
        within(`const film = new Uint8Array(600000).map((_, n) => n % 251);
          await one.keep("film", new Blob([film]));
          await one.keep("stray", new Blob([film]));
          return null;`),
      );
      await view.navigate(page);
      expect(
        await view.evaluate(
          within(`const right = (bytes, from) =>
              bytes !== null && bytes.every((byte, n) => byte === (from + n) % 251);
            const read = {
              across: right(await one.read("film", 262140, 10), 262140),
              last: right(await one.read("film", 599990, 10), 599990),
              past: await one.read("film", 599995, 10),
            };
            await one.dropAllBut(new Set(["film"]));
            const stray = await one.read("stray", 0, 1);
            const kept = right(await one.read("film", 0, 262144), 0);
            void one.keep("cut", new Blob([new Uint8Array(3000000)]));
            await one.drop("cut");
            await one.drop("film");
            const other = keep();
            const claims = [
              await one.claim("say"),
              await one.claim("say"),
              await other.claim("say"),
            ];
            one.release("say");
            await new Promise((done) => setTimeout(done, 50));
            claims.push(await other.claim("say"));
            return {
              read, stray, kept, claims, said,
              gone: [await one.read("film", 0, 1), await one.read("cut", 0, 1)],
            };`),
        ),
      ).toEqual({
        read: { across: true, last: true, past: null },
        stray: null,
        kept: true,
        claims: [true, true, false, true],
        said: [],
        gone: [null, null],
      });
    } finally {
      view.close();
      await server.stop(true);
    }
  },
);
