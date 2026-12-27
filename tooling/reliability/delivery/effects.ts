// Run via tooling/reliability/confined with Bun. The same action increments the
// tally on every invocation, independently of the daemon's transcript.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { heldIn } from "../../../apps/daemon/src/turns/held";
import { SettingId } from "../../../packages/protocol/src/index";
import { MAIN } from "../../../tests/tracer/daemon";
import { bounded, withDaemon } from "../support/daemon";
import { rpcFor, say } from "../support/client";
import {
  checkRows,
  completed,
  file,
  first,
  inGarden,
  send,
} from "../support/recovery";

const modes = [
  "before-fence",
  "before-send",
  "after-effect",
  "opening-writes",
  "after-completion",
] as const;
type Mode = (typeof modes)[number];
const key = "say-effect";
async function exercise(home: string, mode: Mode) {
  const writer = home + "/writer";
  await writeFile(
    writer,
    '#!/bin/sh\nexec bun --preload "$0.ts" ' + Bun.$.escape(MAIN) + ' "$@"\n',
    { mode: 0o700 },
  );
  await writeFile(
    writer + ".ts",
    "import " + JSON.stringify(import.meta.dir + "/effects-hold.ts"),
  );
  const path = home + "/tally";
  const target = "edit " + path + ' replacing "x" with "xx"';
  const answer = "I edited " + path + ".";
  await writeFile(home + "/target", target);
  await writeFile(home + "/mode", mode);
  await writeFile(path, "x");
  const tally = () => readFile(path, "utf8");
  const before = mode === "before-send" || mode === "before-fence";
  const complete = mode === "after-completion";
  const uncertain = !complete && mode !== "before-fence";
  const snap = await withDaemon(
    writer,
    home,
    async (d) => {
      const rpc = rpcFor(d);
      const snap = await first(home, d);
      const { tendy } = snap;
      const parent = (await rpc("tendies.list", {})).find(
        (line) => line.parent === null,
      );
      assert(parent);
      const enabled = await rpc("settings.write", {
        tendy: parent.id,
        id: SettingId.spelled("safety-rules.rules"),
        path: [],
        value: [{ tend: { edit: { allow: [path] } } }],
      });
      assert.equal(enabled.kind, "done");
      await writeFile(home + "/folder", d.under + "/conversations/" + tendy);
      await writeFile(home + "/armed", "");
      await send(d, tendy, "active");
      assert.equal(
        (await rpc("tendies.say", say(tendy, key, target, "after"))).kind,
        "queued",
      );
      assert.equal(await tally(), "x");
      await writeFile(home + "/release", "");
      if (complete) await completed(d, tendy, answer);
      else {
        const end = performance.now() + 9000;
        while (
          !existsSync(home + "/held") ||
          (!before && (await tally()) !== "xx")
        ) {
          assert(
            performance.now() < end,
            "Missing held receipt or approved edit",
          );
          await Bun.sleep(5);
        }
        assert.equal(await readFile(home + "/held", "utf8"), mode);
      }
      assert.equal(await tally(), before ? "x" : "xx");
      process.kill(d.pid, "SIGKILL");
      assert.equal(await bounded(d.exited, 8000), 137);
      return snap;
    },
    { expectedExit: 137, timeoutMs: 24000 },
  );
  const id = snap.tendy;
  // The stock stand-in logs every input in its own working directory.
  // Count the same prompt again after restart, independently of transcript rows.
  const observed = async () => {
    const messages = await readFile(
      home + "/u/work/" + id + "/prompts-seen",
      "utf8",
    );
    return messages
      .trim()
      .split("\n")
      .filter((line) => {
        const { content } = JSON.parse(line);
        return (
          Array.isArray(content) && content.some((part) => part.text === target)
        );
      }).length;
  };
  const raw = await readFile(file(home, id));
  const rows = checkRows(raw, snap.prefix);
  const held = heldIn(
    await readFile(home + "/u/conversations/" + id + "/held.json"),
  );
  assert(held.kind === "read");
  const waiting = held.held.words.map((w) => w.id);
  assert.deepEqual(waiting, complete ? [] : [key]);
  assert.equal(held.held.stopped, uncertain);
  if (uncertain)
    assert.deepEqual(
      held.held.unseen?.words.map((w) => w.id),
      [key],
    );
  const original = rows.flatMap(({ row }) =>
    row.kind === "person" ? [row.id] : [],
  );
  assert.deepEqual(original, [
    "say-one",
    "say-active",
    ...(complete ? [key] : []),
  ]);
  assert.equal(
    rows.filter(({ row }) => row.kind === "tool").length,
    Number(complete),
  );
  const last = rows.at(-1)?.row;
  assert(last?.kind === "turn" && last.edge === "ended");
  const atCut = await tally();
  assert.equal(atCut, before ? "x" : "xx");
  const inputsAtCut = await observed();
  assert.equal(inputsAtCut, Number(!before));
  return withDaemon(
    "bun",
    home,
    async (d) => {
      const rpc = rpcFor(d);
      const page = uncertain
        ? (await rpc("tendies.transcript", { tendy: id, at: null })).rows
        : await completed(d, id, answer);
      if (uncertain) {
        const last = page.at(-1)?.row;
        assert(last?.kind === "turn" && last.edge === "stopped");
        const warnings = page.flatMap(({ row }) =>
          row.kind === "note" && row.words.startsWith("Delivery unconfirmed.")
            ? [row.detail]
            : [],
        );
        assert.deepEqual(warnings, [{ deliveryUnconfirmed: key }]);
        const paused = heldIn(
          await readFile(home + "/u/conversations/" + id + "/held.json"),
        );
        assert(
          paused.kind === "read" &&
            paused.held.stopped &&
            !paused.held.words.length &&
            !paused.held.unseen,
        );
      }
      const stable = await readFile(file(home, id));
      assert.deepEqual(page, checkRows(stable, raw));
      const afterAuto = await tally();
      assert.equal(afterAuto, mode === "before-send" ? "x" : "xx");
      const inputsAfterAuto = await observed();
      assert.equal(inputsAfterAuto, mode === "before-send" ? 0 : 1);
      const retried = await rpc("tendies.say", say(id, key, target, "after"));
      if (uncertain) {
        assert(
          retried.kind === "refused" &&
            retried.refusal.kind.kind === "unreachable",
          JSON.stringify(retried),
        );
        assert.match(retried.refusal.why, /Delivery unconfirmed/);
      } else assert.equal(retried.kind, "done");
      assert((await readFile(file(home, id))).equals(stable));
      // With a never-entered adapter, the person can explicitly authorize a
      // fresh send. A same-ID retry above must not make that choice for them.
      if (mode === "before-send") {
        assert.equal(
          (await rpc("tendies.say", say(id, "say-reviewed", target))).kind,
          "done",
        );
        await completed(d, id, answer);
      }
      await send(d, id, "fresh");
      const end = await completed(d, id, "I heard: fresh");
      assert.deepEqual(end, checkRows(await readFile(file(home, id)), stable));
      const afterRetry = await tally();
      assert.equal(afterRetry, "xx");
      const inputsAfterRetry = await observed();
      assert.equal(inputsAfterRetry, 1);
      const recorded = end.flatMap(({ row }) =>
        row.kind === "person" ? [row.id] : [],
      );
      assert.deepEqual(recorded, [
        "say-one",
        "say-active",
        key,
        ...(mode === "before-send" ? ["say-reviewed"] : []),
        "say-fresh",
      ]);
      const tools = end.flatMap(({ row }) =>
        row.kind === "tool" ? [[row.tool, row.outcome.kind]] : [],
      );
      assert.deepEqual(tools, uncertain && !before ? [] : [["Edit", "done"]]);
      return {
        mode,
        waiting,
        uncertain,
        retry: retried.kind,
        explicitNewId: mode === "before-send",
        atCut,
        afterAuto,
        afterRetry,
        recorded,
        tools,
        inputsAtCut,
        inputsAfterAuto,
        inputsAfterRetry,
      };
    },
    { timeoutMs: 24000 },
  );
}
const output: Awaited<ReturnType<typeof exercise>>[] = [];
for (const mode of modes) {
  console.error("Checking", mode);
  await inGarden(async (home) => {
    output.push(await exercise(home, mode));
  });
}
console.log(JSON.stringify(output, null, 2));
