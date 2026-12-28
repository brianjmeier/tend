import { expect } from "bun:test";
import { fileURLToPath } from "node:url";

import {
  keepPairing,
  memoryKeep,
} from "../../../../packages/client/src/pairing";
import { sceneDaemon } from "../../../../packages/client/test-support/relay-scene";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import { browserTest } from "../../../../packages/renderer/src/boards/test-support/browser";
import { realWorld } from "../../../../packages/world/src/real";

const MODULES = {
  "/kept.js": "./kept.ts",
  "/keep.js": "./keep.ts",
  "/pairing.js": "../../../../packages/client/src/pairing.ts",
  "/send-keep.js": "../composer/send-keep.ts",
  "/last-seen.js": "./last-seen.ts",
  "/starts.js": "../descriptions/starts.ts",
};

const built = async (path: string): Promise<string> => {
  const { outputs } = await Bun.build({
    entrypoints: [fileURLToPath(new URL(path, import.meta.url))],
    target: "browser",
  });
  return outputs[0]!.text();
};

browserTest(
  "a pairing let go while a file is still being written leaves nothing in the browser's own storage, over a reload too, and a database that closes under the clean-up holds up neither it nor the next pairing",
  async () => {
    const code = new Map(
      await Promise.all(
        Object.entries(MODULES).map(
          async ([name, path]) => [name, await built(path)] as const,
        ),
      ),
    );
    const { sealed } = await sceneDaemon(
      fakeWorld(FAKE_START),
      { reachable: false, script: {}, stream: [], live: [] },
      [],
    );
    const record = memoryKeep();
    keepPairing(record, { ...sealed, device: "d-1", name: "iPhone" });
    const pairing: unknown = JSON.parse(record.text()!);
    const server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: (request) => {
        const module = code.get(new URL(request.url).pathname);
        return module === undefined
          ? new Response("<!doctype html><title>Kept</title>", {
              headers: { "content-type": "text/html" },
            })
          : new Response(module, {
              headers: { "content-type": "text/javascript" },
            });
      },
    });
    const within = (body: string): string => `(async () => {
      const { openedOnPhone, sweptIn } = await import("/kept.js");
      const { pairingRecord } = await import("/keep.js");
      const { sendKeepIn } = await import("/send-keep.js");
      const { lastSeenIn, newLastIn } = await import("/last-seen.js");
      const { storageKeeps } = await import("/starts.js");
      const clock = {
        now: () => Date.now(),
        monotonic: () => performance.now(),
        zone: () => "UTC",
        setTimeout: (act, ms) => setTimeout(act, ms),
        clearTimeout: (timer) => clearTimeout(timer),
      };
      const said = [];
      const says = (why, error) => said.push(why + ": " + error);
      const started = (factory) => openedOnPhone({
        record: pairingRecord(localStorage),
        local: localStorage,
        session: sessionStorage,
        swept: sweptIn(factory),
        last: (at) => newLastIn(indexedDB, says, at),
        sends: () => sendKeepIn(indexedDB, navigator.locks, says),
        notes: () => storageKeeps(localStorage),
        ids: { mint: () => crypto.randomUUID() },
        timers: clock,
        said: says,
      }, (at) => lastSeenIn(indexedDB, clock, says, at));
      const kept = await started(indexedDB);
      const { keptPairing } = await import("/pairing.js");
      const PAIRING = keptPairing({ read: () => ${JSON.stringify(JSON.stringify(pairing))} }).pairing;
      const pairingTo = (device) => ({ ...PAIRING, device });
      const cleared = async () => ({ kind: "done" });
      const opening = (name, store) => new Promise((resolve) => {
        const asked = indexedDB.open(name);
        asked.onupgradeneeded = () => asked.result.createObjectStore(store);
        asked.onsuccess = () => resolve(asked.result);
      });
      const records = async () => {
        let all = 0;
        for (const { name } of await indexedDB.databases()) {
          const database = await opening(name, "none");
          for (const store of database.objectStoreNames)
            all += await new Promise((resolve) => {
              const counting = database.transaction(store).objectStore(store).count();
              counting.onsuccess = () => resolve(counting.result);
            });
          database.close();
        }
        return all;
      };
      ${body}
    })()`;
    const view = realWorld().openWebView(200, 100);
    const visit = async (body: string): Promise<unknown> => {
      await view.navigate(`http://127.0.0.1:${server.port}/`);
      return view.evaluate(within(body));
    };
    try {
      expect(
        await visit(
          `const old = pairingTo("d-old");
          kept.pairs(old);
          const { stashes, sends, last } = kept.of(old);
          stashes("tend.chat.stash.t-moss").write("a draft");
          localStorage.setItem("tend.look", "dark");
          const later = await opening("tend.some.later.kind", "things");
          later.transaction("things", "readwrite").objectStore("things").put("a thing", 1);
          last.keep({ device: "d-old", at: clock.now(), data: {} });
          await sends.keep("photo", new Blob([new Uint8Array(600000)]));
          while (await records() < 5);
          const film = sends.keep("film", new Blob([new Uint8Array(30000000)]));
          while (await records() < 7);
          kept.forgets();
          const going = await kept.cleans(cleared);
          await film;
          return { going, after: await records(), said };`,
        ),
      ).toEqual({ going: { kind: "done" }, after: 0, said: [] });
      expect(
        await visit(
          `const keys = Object.keys(localStorage);
          const old = pairingTo("d-old");
          kept.pairs(old);
          await kept.of(old).sends.keep("mine", new Blob([new Uint8Array([7])]));
          const next = pairingTo("d-new");
          kept.pairs(next);
          await kept.of(next).sends.keep("mine", new Blob([new Uint8Array([8])]));
          const closing = await started({
            databases: () => indexedDB.databases(),
            open: (name) => {
              const asked = indexedDB.open(name);
              asked.addEventListener("success", () => asked.result.close());
              return asked;
            },
          });
          const refused = (await closing.cleans(cleared)).kind;
          const before = await records();
          const going = await kept.cleans(cleared);
          return {
            keys, refused, before, going,
            after: await records(),
            mine: [...await kept.of(next).sends.read("mine", 0, 1)],
          };`,
        ),
      ).toEqual({
        keys: ["tend.look"],
        refused: "refused",
        before: 2,
        going: { kind: "done" },
        after: 1,
        mine: [8],
      });
    } finally {
      view.close();
      await server.stop(true);
    }
  },
);
