// A user can explicitly repeat an uncertain prompt. Count the inputs independently
// and read committed destination state through a fresh SQLite connection.
import assert from "node:assert/strict";
import { Database } from "bun:sqlite";
import { readFile, writeFile } from "node:fs/promises";
import { partKey } from "../../../apps/daemon/src/runtime/stores";
import { heldIn } from "../../../apps/daemon/src/turns/held";
import {
  SettingId,
  type Answer,
  type TendyId,
} from "../../../packages/protocol/src/index";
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

const message = "say-effect";
const about = "Recovery test";
const data = { about, words: "Keep one durable entry.", paths: ["src/a.ts"] };
const promptFor = (input: typeof data & { operationId?: string }) =>
  "call the Tend tool memory.keep with " + JSON.stringify(input);
const answerPrefix = "Tend answered: ";
const key = (id: TendyId) => partKey(["tools", "memory", "garden " + id]);

const receiptKey = (id: TendyId, operationId: string) =>
  partKey(["tools", "memory", JSON.stringify(["keep", 1, id, operationId])]);

// Install this observer only in the disposable test database with the first
// daemon fully shut down. Triggers in the same transaction count committed
// row writes, even a redundant update that leaves the final count unchanged.
function instrument(
  home: string,
  id: TendyId,
  original: string,
  fresh: string,
) {
  const db = new Database(home + "/u/state/state.db", {
    create: false,
    readwrite: true,
  });
  try {
    db.exec(
      "CREATE TABLE observations (key TEXT PRIMARY KEY, target TEXT NOT NULL, writes INTEGER NOT NULL DEFAULT 0)",
    );
    const add = db.prepare("INSERT INTO observations(key,target) VALUES (?,?)");
    add.run(key(id), "memories");
    add.run(receiptKey(id, original), "original");
    add.run(receiptKey(id, fresh), "fresh");
    for (const action of ["INSERT", "UPDATE", "DELETE"]) {
      const which = action === "DELETE" ? "old" : "new";
      db.exec(`CREATE TRIGGER count_${action} AFTER ${action} ON part
      BEGIN UPDATE observations SET writes=writes+1 WHERE key=${which}.key; END`);
    }
  } finally {
    db.close();
  }
}

function inspect(
  home: string,
  id: TendyId,
  operationId: string,
  audited: boolean,
) {
  const db = new Database(home + "/u/state/state.db", { readonly: true });
  try {
    const get = db.query<{ value: string }, [string]>(
      "SELECT value FROM part WHERE key = ?",
    );
    const raw = get.get(key(id));
    assert(raw, "No committed memory after crash");
    const { memories } = JSON.parse(raw.value);
    for (const memory of memories) {
      assert.equal(memory.garden, id);
      assert.equal(memory.about, about);
      assert.equal(memory.words, data.words);
      assert.deepEqual(memory.paths, data.paths);
    }
    const receipt = get.get(receiptKey(id, operationId));
    const writes = audited
      ? Object.fromEntries(
          db
            .query<{ target: string; writes: number }, []>(
              "SELECT * FROM observations",
            )
            .all()
            .map((row) => [row.target, row.writes]),
        )
      : null;
    const ids: string[] = memories.map((m: { id: string }) => m.id);
    assert.equal(new Set(ids).size, ids.length);
    return {
      ids,
      bytes: raw.value,
      receipt: receipt ? JSON.parse(receipt.value) : null,
      writes,
    };
  } finally {
    db.close();
  }
}

async function exercise(home: string, keyed: boolean, audited: boolean) {
  // Mint once before the first send. The program will receive this literal
  // value in every copy of the prompt, including after process death.
  const operationId = crypto.randomUUID();
  const distinct = crypto.randomUUID();
  const input = keyed ? { ...data, operationId } : data;
  const target = promptFor(input);
  const writer = home + "/writer";
  await writeFile(
    writer,
    '#!/bin/sh\nexec bun --preload "$0.ts" ' + Bun.$.escape(MAIN) + ' "$@"\n',
    { mode: 0o700 },
  );
  await writeFile(
    writer + ".ts",
    ["effects-hold.ts", "cut.ts"]
      .map((path) => "import " + JSON.stringify(import.meta.dir + "/" + path))
      .join("\n"),
  );
  await writeFile(home + "/target", target);
  await writeFile(home + "/mode", "after-effect");
  const snap = await withDaemon(
    "bun",
    home,
    async (d) => {
      const rpc = rpcFor(d);
      const snap = await first(home, d);
      const root = (await rpc("tendies.list", {})).find(
        (line) => line.parent === null,
      );
      assert(root);
      assert.equal(
        (
          await rpc("settings.write", {
            tendy: root.id,
            id: SettingId.spelled("safety-rules.rules"),
            path: [],
            value: [{ tend: { tend: { allow: ["memory.keep *"] } } }],
          })
        ).kind,
        "done",
      );
      return snap;
    },
    { timeoutMs: 25000 },
  );
  if (audited) instrument(home, snap.tendy, operationId, distinct);
  await withDaemon(
    writer,
    home,
    async (d) => {
      const rpc = rpcFor(d);
      const { tendy } = snap;
      await writeFile(home + "/armed", "");
      await send(d, tendy, "active");
      assert.equal(
        (await rpc("tendies.say", say(tendy, message, target, "after"))).kind,
        "queued",
      );
      await writeFile(
        home + "/cut.json",
        JSON.stringify({ cut: "committed", key: key(tendy) }),
      );
      await writeFile(home + "/release", "");
      assert.equal(await bounded(d.exited, 10000), 137);
      assert.equal(await readFile(home + "/reached", "utf8"), "committed");
      assert.equal(await readFile(home + "/held", "utf8"), "after-effect");
    },
    { expectedExit: 137, timeoutMs: 25000 },
  );

  const id = snap.tendy;
  const destination = (op = operationId) => inspect(home, id, op, audited);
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
  const inputsAtCut = await observed();
  assert.equal(inputsAtCut, 1);
  const raw = await readFile(file(home, id));
  const before = checkRows(raw, snap.prefix);
  assert.deepEqual(
    before.flatMap(({ row }) => (row.kind === "person" ? [row.id] : [])),
    ["say-one", "say-active"],
  );
  assert(!before.some(({ row }) => row.kind === "tool"));
  const held = heldIn(
    await readFile(home + "/u/conversations/" + id + "/held.json"),
  );
  assert(held.kind === "read" && held.held.stopped);
  assert.deepEqual(
    held.held.words.map((w) => [w.id, w.words]),
    [[message, target]],
  );
  const committed = destination();
  assert.equal(committed.ids.length, 1);
  if (audited)
    assert.deepEqual(committed.writes, {
      memories: 1,
      original: Number(keyed),
      fresh: 0,
    });
  const original = { kept: committed.ids[0]!, fell: 0 };
  if (keyed) {
    assert.match(committed.receipt.digest, /^[a-f0-9]{64}$/);
    assert.deepEqual(committed.receipt, {
      ...original,
      digest: committed.receipt.digest,
    });
  } else assert.equal(committed.receipt, null);

  return withDaemon(
    "bun",
    home,
    async (d) => {
      const rpc = rpcFor(d);
      const retry = await rpc("tendies.say", say(id, message, target, "after"));
      assert(
        retry.kind === "refused" && retry.refusal.kind.kind === "unreachable",
      );
      assert.equal(await observed(), 1);
      assert.deepEqual(destination(), committed);
      const calls = ["say-one", "say-active", message];
      const answer = async (
        expected: typeof input,
        sayId: string,
      ): Promise<Answer> => {
        const page = await completed(d, id, answerPrefix);
        calls.push(sayId);
        const tools = page.flatMap(({ row }) =>
          row.kind === "tool" ? [row] : [],
        );
        assert.equal(tools.length, calls.length - 3);
        const lastTool = tools.at(-1);
        assert.equal(lastTool?.tool, "memory.keep");
        assert.deepEqual(lastTool?.input, { kind: "said", input: expected });
        assert.deepEqual(
          page.flatMap(({ row }) => (row.kind === "person" ? [row.id] : [])),
          calls,
        );
        const reply = page
          .flatMap(({ row }) => (row.kind === "agent" ? [row.words] : []))
          .at(-1);
        assert(reply && reply.startsWith(answerPrefix), String(reply));
        return JSON.parse(reply.slice(answerPrefix.length));
      };
      const freshMessage = "say-resend";
      assert.equal(
        (await rpc("tendies.say", say(id, freshMessage, target))).kind,
        "done",
      );
      const recovered = await answer(input, freshMessage);
      const afterReplay = destination();
      const inputsAfterReplay = await observed();
      assert.equal(inputsAfterReplay, 2);
      assert.equal(afterReplay.ids.length, keyed ? 1 : 2);
      if (audited)
        assert.deepEqual(afterReplay.writes, {
          memories: keyed ? 1 : 2,
          original: Number(keyed),
          fresh: 0,
        });
      assert.equal(afterReplay.ids[0], original.kept);
      assert.deepEqual(recovered, {
        kind: "done",
        done: { kept: afterReplay.ids.at(-1), fell: 0 },
      });
      if (keyed) assert.deepEqual(afterReplay, committed);
      const stable = await readFile(file(home, id));
      const recorded = checkRows(stable, raw);
      const recordedToolCalls = recorded.filter(
        ({ row }) =>
          row.kind === "tool" &&
          row.tool === "memory.keep" &&
          row.outcome.kind === "done",
      ).length;
      assert.equal(recordedToolCalls, 1);
      assert.equal(
        (await rpc("tendies.say", say(id, freshMessage, target, "after"))).kind,
        "done",
      );
      const afterSameMessageInputs = await observed();
      assert.equal(afterSameMessageInputs, inputsAfterReplay);
      assert((await readFile(file(home, id))).equals(stable));
      assert.deepEqual(destination(), afterReplay);
      let controls = null;
      if (keyed) {
        const attempt = async (sayId: string, args: typeof input) => {
          assert.equal(
            (await rpc("tendies.say", say(id, sayId, promptFor(args)))).kind,
            "done",
          );
          return answer(args, sayId);
        };
        const again = await attempt("say-same-op", input);
        assert.deepEqual(again, recovered);
        const inputsAfterNewMessage = await observed();
        assert.equal(inputsAfterNewMessage, 3);
        assert.deepEqual(destination(), committed);
        const different = await attempt("say-conflict", {
          ...input,
          words: "Not the original memory.",
        });
        assert(
          different.kind === "refused" &&
            different.refusal.kind.kind === "invalid",
        );
        assert.deepEqual(destination(), committed);
        const fresh = await attempt("say-fresh-op", {
          ...input,
          operationId: distinct,
        });
        const afterFresh = destination(distinct);
        assert.equal(afterFresh.ids.length, 2);
        assert.equal(afterFresh.ids[0], original.kept);
        if (audited)
          assert.deepEqual(afterFresh.writes, {
            memories: 2,
            original: 1,
            fresh: 1,
          });
        assert.deepEqual(fresh, {
          kind: "done",
          done: { kept: afterFresh.ids[1], fell: 0 },
        });
        assert.equal(afterFresh.receipt.kept, afterFresh.ids[1]);
        assert.deepEqual(destination().receipt, committed.receipt);
        controls = {
          inputsAfterNewMessage,
          sameOperation: "original receipt",
          differentPayload: different.refusal.kind.kind,
          differentOperationMemories: afterFresh.ids.length,
          afterDistinctWrites: afterFresh.writes,
        };
      }
      return {
        keyed,
        audited,
        inputsAtCut,
        replay: "explicit-new-message",
        inputsAfterReplay,
        afterSameMessageInputs,
        recordedToolCalls,
        memoriesAtCut: committed.ids.length,
        writesAtCut: committed.writes,
        writesAfterReplay: afterReplay.writes,
        controls,
        memoriesAfterReplay: afterReplay.ids.length,
        originalIdReturned: afterReplay.ids.at(-1) === original.kept,
      };
    },
    { timeoutMs: 30000 },
  );
}

const reports: Awaited<ReturnType<typeof exercise>>[] = [];
for (const audited of [false, true])
  for (const keyed of [false, true]) {
    console.error(
      "Queued replay",
      audited ? "with observer" : "stock schema",
      keyed ? "with operation ID" : "without operation ID",
    );
    await inGarden(async (home) => {
      reports.push(await exercise(home, keyed, audited));
    });
  }
console.log(JSON.stringify(reports, null, 2));
