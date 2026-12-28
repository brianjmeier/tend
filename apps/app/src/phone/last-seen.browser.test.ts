import { expect } from "bun:test";
import { fileURLToPath } from "node:url";

import { fixture } from "../../../../packages/view/src/fake";
import { browserTest } from "../../../../packages/renderer/src/boards/test-support/browser";
import { realWorld } from "../../../../packages/world/src/real";

const LAST = fileURLToPath(new URL("./last-seen.ts", import.meta.url));

const KEPT_FOR_MS = 7 * 24 * 60 * 60 * 1_000;
const NOW = 1_800_000_000_000;

type Visit = (now: number, body: string) => Promise<unknown>;

const visiting = async (run: (visit: Visit) => Promise<void>) => {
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
  const within = (now: number, body: string): string => `(async () => {
      const { lastSeenIn } = await import("/last.js");
      const clock = {
        now: () => ${now},
        monotonic: () => performance.now(),
        zone: () => "UTC",
        setTimeout: (act, ms) => setTimeout(act, ms),
        clearTimeout: (timer) => clearTimeout(timer),
      };
      const said = [];
      const last = await lastSeenIn(indexedDB, clock, (why) => said.push(why), "last");
      const stored = () => new Promise((resolve) => {
        const opening = indexedDB.open("tend.phone.last");
        opening.onupgradeneeded = () => opening.transaction.abort();
        opening.onerror = () => resolve(undefined);
        opening.onsuccess = () => {
          const reading = opening.result.transaction("last").objectStore("last").get("last");
          reading.onsuccess = () => { opening.result.close(); resolve(reading.result ?? null); };
        };
      });
      const written = async (what) => {
        while (JSON.stringify(await stored()) !== JSON.stringify(what))
          await new Promise((resolve) => setTimeout(resolve));
      };
      const found = last.held();
      ${body}
      return { found, said };
    })()`;
  const view = realWorld().openWebView(200, 100);
  try {
    await run(async (now, body) => {
      await view.navigate(`http://127.0.0.1:${server.port}/`);
      return view.evaluate(within(now, body));
    });
  } finally {
    view.close();
    void server.stop(true);
  }
};

const keeps = (what: unknown): string =>
  `last.keep(${JSON.stringify(what)}); await written(${JSON.stringify(what)});`;

const seen = { device: "d-1", at: NOW, data: fixture() };

browserTest(
  "what the phone saw last is there after a reload, and what it cannot read any more, or let go of, is not",
  () =>
    visiting(async (visit) => {
      expect(await visit(NOW, keeps(seen))).toEqual({ found: null, said: [] });
      expect(
        await visit(
          NOW,
          keeps({ ...seen, data: { tendies: "of another shape" } }),
        ),
      ).toEqual({ found: seen, said: [] });
      expect(await visit(NOW, keeps(seen))).toEqual({ found: null, said: [] });
      expect(
        await visit(
          NOW,
          `await new Promise((resolve) => {
          indexedDB.deleteDatabase("tend.phone.last").onsuccess = resolve;
        });
        ${keeps(seen)}`,
        ),
      ).toEqual({ found: seen, said: [] });
      expect(await visit(NOW, "last.clear(); await written(null);")).toEqual({
        found: seen,
        said: [],
      });
      expect(await visit(NOW, "")).toEqual({ found: null, said: [] });
    }),
);

browserTest(
  "what the phone saw is shown for seven days, and older or undated gardens are deleted as Tend opens",
  () =>
    visiting(async (visit) => {
      const { at: _, ...undated } = seen;
      const cases: readonly (readonly [string, object, boolean])[] = [
        ["just under", { ...seen, at: NOW - KEPT_FOR_MS + 1 }, true],
        ["exactly at", { ...seen, at: NOW - KEPT_FOR_MS }, true],
        ["just over", { ...seen, at: NOW - KEPT_FOR_MS - 1 }, false],
        ["from the future", { ...seen, at: NOW + 1 }, false],
        ["undated", undated, false],
        ["dated in words", { ...seen, at: "yesterday" }, false],
        ["dated by no number", { ...seen, at: null }, false],
      ];
      for (const [name, kept, stays] of cases) {
        await visit(NOW, keeps(kept));
        const after = stays ? kept : null;
        expect([
          name,
          await visit(NOW, `await written(${JSON.stringify(after)});`),
        ]).toEqual([name, { found: after, said: [] }]);
      }
    }),
);
