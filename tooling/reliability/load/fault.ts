// Run via scale.ts 10 stop. Count committed board writes independently
// of provider logs, replies, turn IDs and the current rendered description.
import assert from "node:assert/strict";
import { Database } from "bun:sqlite";
import { readFile } from "node:fs/promises";
import { databasePath } from "../../../apps/daemon/src/state";
import { partKey } from "../../../apps/daemon/src/runtime/stores";
import {
  SettingId,
  TendyId,
  type Answer,
  type TranscriptRow,
} from "../../../packages/protocol/src/index";
import { sender } from "../../../tests/tracer/daemon";
import { observed } from "../support/bench";
import { setup, withDaemon, follow } from "../support/daemon";
import { rpcFor, start, say } from "../support/client";
import { inGarden } from "../support/recovery";
import { processCheck } from "./scale-worker";

const count = 10;
const waves = 10;
const active = "wait in silence until stopped";
const statement = (label: string) => ({
  statements: 'root = Stack("stack", [Title("' + label + '")])',
});
const prompt = (label: string) =>
  "call the Tend tool board.describe with " + JSON.stringify(statement(label));
const label = (agent: number, wave: number) =>
  "Scale " + agent + " sample " + wave;
const queued = prompt("Do not submit");
const key = (id: TendyId) => partKey(["descriptions", id]);
const snapshot = processCheck();

function record(path: string, ids: TendyId[]) {
  const db = new Database(path, { create: false, readwrite: true });
  try {
    db.exec(
      "CREATE TABLE targets(key TEXT PRIMARY KEY); CREATE TABLE effects(key TEXT, value TEXT)",
    );
    for (const id of ids)
      db.query("INSERT INTO targets VALUES (?)").run(key(id));
    for (const action of ["INSERT", "UPDATE", "DELETE"]) {
      const row = action === "DELETE" ? "OLD" : "NEW";
      db.exec(
        `CREATE TRIGGER watch_${action} AFTER ${action} ON part WHEN ${row}.key IN (SELECT key FROM targets) BEGIN INSERT INTO effects VALUES (${row}.key, ${row}.value); END`,
      );
    }
  } finally {
    db.close();
  }
}

async function eventually(check: () => Promise<boolean>) {
  const deadline = performance.now() + 15_000;
  while (!(await check())) {
    assert(performance.now() < deadline, "Missed progress deadline");
    await Bun.sleep(5);
  }
}

await inGarden(async (home) => {
  const under = home + "/u";
  const dbPath = databasePath(under + "/state");
  const work = (id: string, file: string) =>
    readFile(under + "/work/" + id + "/" + file, "utf8");
  const receipts = async (id: TendyId) =>
    (await work(id, "prompts-seen"))
      .trim()
      .split("\n")
      .map((line) => {
        const { content } = JSON.parse(line);
        return Array.isArray(content)
          ? content.map((part) => part.text).join("")
          : content;
      });
  const { ids, stopMs, updates, readyMs, withdrawn, waiting, paused } =
    await withDaemon(
      "bun",
      home,
      async (d) =>
        observed(d, async (started) => {
          const rpc = rpcFor(d);
          const parent = TendyId.spelled(await setup(home, d));
          const allowed = await rpc("settings.write", {
            tendy: parent,
            id: SettingId.spelled("safety-rules.rules"),
            path: [],
            value: [{ tend: { tend: { allow: ["board.describe *"] } } }],
          });
          assert.equal(allowed.kind, "done");
          const ids = await Promise.all(
            Array.from({ length: count }, (_, i) =>
              start(rpc, parent, "Stop probe " + i),
            ),
          );
          const target = ids[0]!;
          record(dbPath, ids);
          async function burst(wave: number, all = false) {
            const tasks = ids.flatMap((tendy, i) =>
              all || i
                ? [
                    rpc(
                      "tendies.say",
                      say(
                        tendy,
                        "say-" + wave + "-" + i,
                        prompt(label(i, wave)),
                      ),
                    ),
                  ]
                : [],
            );
            const replies = await Promise.all(tasks);
            for (const reply of replies) assert.equal(reply.kind, "done");
            await eventually(async () => {
              const live = await rpc("tendies.list", {});
              return ids.every((id, i) => {
                if (!i && !all) return true;
                const t = live.find((t) => t.id === id);
                assert(t && t.state.kind !== "missed");
                return t.state.kind === "idle" && (!i || t.turns === wave + 1);
              });
            });
            return replies.length;
          }
          const sample = async (event: "begin" | "end") =>
            snapshot(
              event,
              d.pid,
              under,
              await Promise.all(
                ids.map(async (id) => Number(await work(id, "pid"))),
              ),
            );
          await burst(0, true);
          await sample("begin");
          started();
          assert.equal(
            (await rpc("tendies.say", say(target, "wait", active))).kind,
            "done",
          );
          await eventually(async () =>
            (await receipts(target)).includes(active),
          );
          assert.equal(
            (await rpc("tendies.say", say(target, "queued", queued, "after")))
              .kind,
            "queued",
          );
          let waiting = 0,
            paused = 0;
          for (let i = 1; i <= waves / 2; i++) waiting += await burst(i);
          assert.equal(
            (await rpc("tendies.state", { tendy: target })).kind,
            "working",
          );
          const peers = burst(waves / 2 + 1);
          const t = performance.now();
          const stopped = await rpc("tendies.stop", { tendy: target });
          const stopMs = performance.now() - t;
          assert.deepEqual(stopped, {
            kind: "stopped",
            withdrawn: [
              { words: active, files: [] },
              { words: queued, files: [] },
            ],
          });
          await peers;
          const denied = await sender(d.socket)(
            "POST",
            "/v1/rpc/tools.call",
            await work(target, "token"),
            {
              call: "board.describe",
              input: statement("Blocked during pause"),
            },
          );
          assert.equal(denied.status, 200);
          const blocked = denied.body as Answer;
          assert(blocked.kind === "refused");
          assert.equal(blocked.refusal.kind.kind, "denied");
          assert.match(blocked.refusal.why, /stopped/);
          for (let i = waves / 2 + 2; i <= waves; i++) paused += await burst(i);
          const held = JSON.parse(
            await readFile(
              under + "/conversations/" + target + "/held.json",
              "utf8",
            ),
          );
          assert.equal(held.stopped, true);
          assert.deepEqual(held.words, []);
          assert.deepEqual(await receipts(target), [
            prompt(label(0, 0)),
            active,
          ]);
          assert.equal(
            (await rpc("tendies.resume", { tendy: target })).kind,
            "done",
          );
          await burst(waves + 1, true);
          await sample("end");
          const stream = await follow(d);
          try {
            const board = await stream.next();
            for (const [i, id] of ids.entries())
              assert(
                board.descriptions
                  .find((x) => x.tendy === id)
                  ?.text.includes('"' + label(i, waves + 1) + '"'),
              );
          } finally {
            stream.close();
          }
          return {
            ids,
            stopMs,
            readyMs: d.readyMs,
            withdrawn: stopped.withdrawn.length,
            waiting,
            paused,
          };
        }),
      { timeoutMs: 90_000 },
    );
  const db = new Database(dbPath, { readonly: true });
  let mutations = 0,
    providerReceipts = 0,
    completed = 0;
  try {
    for (const [i, id] of ids.entries()) {
      const sequence = i
        ? Array.from({ length: waves + 2 }, (_, n) => n)
        : [0, waves + 1];
      const tasks = sequence.map((n) => prompt(label(i, n)));
      const person = sequence.map((n) => "say-" + n + "-" + i);
      const effects = db
        .query<{ value: string }, [string]>(
          "SELECT value FROM effects WHERE key=? ORDER BY rowid",
        )
        .all(key(id));
      assert.deepEqual(
        effects.map((r) => JSON.parse(r.value).text),
        sequence.map((n) => statement(label(i, n)).statements),
      );
      mutations += effects.length;
      const expected = tasks.slice();
      if (!i) {
        person.splice(1, 0, "wait");
        expected.splice(1, 0, active);
      }
      const arrived = await receipts(id);
      assert.deepEqual(arrived, expected);
      providerReceipts += arrived.length;
      const raw = await readFile(
        under + "/conversations/" + id + "/rows.ndjson",
        "utf8",
      );
      assert(raw.endsWith("\n"));
      const rows: TranscriptRow[] = raw
        .trim()
        .split("\n")
        .map((r) => JSON.parse(r).row);
      assert.deepEqual(
        rows.flatMap((row) => (row.kind === "person" ? [row.id] : [])),
        person,
      );
      assert.deepEqual(
        rows.flatMap((row) => (row.kind === "turn" ? [row.edge] : [])),
        expected.flatMap((words) => [
          "opened",
          words === active ? "stopped" : "ended",
        ]),
      );
      assert.deepEqual(
        rows.flatMap((row) =>
          row.kind === "tool" ? [[row.tool, row.outcome.kind]] : [],
        ),
        tasks.map(() => ["board.describe", "done"]),
      );
      const answers = rows.filter(
        (r) =>
          r.kind === "agent" &&
          r.ended.kind === "whole" &&
          r.words.startsWith("Tend answered:"),
      );
      assert.equal(answers.length, tasks.length);
      completed += answers.length;
    }
  } finally {
    db.close();
  }
  const sample = {
    scenario: "stop",
    stopMs,
    updates,
    readyMs,
    completed,
    providerReceipts,
    toolEffects: mutations,
    peerTurnsWhileWaiting: waiting,
    peerTurnsWhilePaused: paused,
    withdrawn,
    blocked: 1,
    freshEffect: true,
  };
  console.log(JSON.stringify({ event: "complete", sample }));
});
