import { expect } from "bun:test";
import { fileURLToPath } from "node:url";

import { fixture } from "../../../../packages/view/src/fake";
import { browserTest } from "../../../../packages/renderer/src/boards/test-support/browser";
import { realWorld } from "../../../../packages/world/src/real";

const LAST = fileURLToPath(new URL("./last-seen.ts", import.meta.url));

browserTest(
  "what the phone saw last is there after a reload, and what it cannot read any more, or let go of, is not",
  async () => {
    const built = await Bun.build({ entrypoints: [LAST], target: "browser" });
    const code = await built.outputs[0]!.text();
    const server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: (request) =>
        new URL(request.url).pathname === "/last.js"
          ? new Response(code, {
              headers: { "content-type": "text/javascript" },
            })
          : new Response("<!doctype html><title>Last</title>", {
              headers: { "content-type": "text/html" },
            }),
    });
    const within = (body: string): string => `(async () => {
      const { lastSeenIn } = await import("/last.js");
      const timers = {
        setTimeout: (act, ms) => setTimeout(act, ms),
        clearTimeout: (timer) => clearTimeout(timer),
      };
      const said = [];
      const last = await lastSeenIn(indexedDB, timers, (why) => said.push(why));
      const written = () => new Promise((resolve) => {
        const opening = indexedDB.open("tend.phone.last");
        opening.onsuccess = () => {
          const reading = opening.result.transaction("last", "readwrite");
          reading.oncomplete = () => { opening.result.close(); resolve(null); };
        };
      });
      const found = last.held();
      ${body}
      return { found, said };
    })()`;
    const seen = { device: "d-1", at: 5, data: fixture() };
    const view = realWorld().openWebView(200, 100);
    const visit = async (body: string): Promise<unknown> => {
      await view.navigate(`http://127.0.0.1:${server.port}/`);
      return view.evaluate(within(body));
    };
    const keeps = (what: unknown): string =>
      `last.keep(${JSON.stringify(what)}); await written();`;
    try {
      expect(await visit(keeps(seen))).toEqual({ found: null, said: [] });
      expect(
        await visit(keeps({ ...seen, data: { tendies: "of another shape" } })),
      ).toEqual({ found: seen, said: [] });
      expect(await visit(keeps(seen))).toEqual({ found: null, said: [] });
      expect(await visit("last.clear(); await written();")).toEqual({
        found: seen,
        said: [],
      });
      expect(await visit("")).toEqual({ found: null, said: [] });
    } finally {
      view.close();
      void server.stop(true);
    }
  },
);
