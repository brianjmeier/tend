import { afterEach, expect, test } from "bun:test";
import {
  cleanupScratch,
  bothRead,
  farBuilder,
  firstData,
  rpcAnswer,
  shelfAsk,
  type Daemon,
  leaping,
} from "./test-support/compose-harness";
import {
  keptPair,
  atHome,
  tool,
  dataUntil,
} from "./test-support/compose-peer-harness";
import {
  isRecord,
  choiceKey,
  choiceRevision,
} from "../../../packages/protocol/src/index";

afterEach(cleanupScratch);

const raisedMap = async (
  d: Daemon,
  token: string,
  name: string,
  context: string,
) => {
  const base = shelfAsk();
  if (!isRecord(base)) throw Error("expected a question");
  const ask = await tool(d, token, "messages.ask", {
    ...base,
    map: name,
    context,
  });
  if (ask.kind !== "queued" || ask.condition.on.kind !== "asks")
    throw Error("expected an open question");
  return ask.condition.on.asks[0]!;
};

test("same-named maps under Home on two machines accept separate saved selections", async () => {
  const pair = await keptPair();
  try {
    const home = await atHome(pair),
      far = await farBuilder(pair, "yolo");
    const nearId = await raisedMap(pair.home, home.token, "Decisions", "Near");
    const farId = await raisedMap(pair.far(), far.token, "Decisions", "Far");
    const data = await dataUntil(
      pair.home,
      (d) =>
        d.asks.some((q) => q.id === farId) &&
        d.asks.some((q) => q.id === nearId),
    );
    const results = [];
    for (const id of [nearId, farId]) {
      const at = data.asks.find((q) => q.id === id)!;
      const key = choiceKey(id);
      const value = {
        revision: choiceRevision(at.version, [
          { ask: id, version: at.version },
        ]),
        picks: [[0]],
      };
      const answer = await rpcAnswer(pair.home, "stored.write", pair.home.app, {
        key,
        value,
      });
      results.push(answer.kind === "refused" ? answer.refusal : answer.kind);
    }
    expect(results).toEqual(["done", "done"]);
  } finally {
    await pair.stop();
  }
});

test("a linked draft is removed after an explicit Answer and remains removed on restart", async () => {
  const pair = await keptPair();
  try {
    const far = await farBuilder(pair, "yolo");
    const id = await raisedMap(pair.far(), far.token, "Far map", "Far");
    await dataUntil(pair.home, (d) => d.asks.some((q) => q.id === id));
    const together = [{ ask: id, version: 1 }];
    const key = choiceKey(id),
      value = { revision: choiceRevision(1, together), picks: [[0]] };
    expect(
      (
        await rpcAnswer(pair.home, "stored.write", pair.home.app, {
          key,
          value,
        })
      ).kind,
    ).toBe("done");
    const pending = (await firstData(pair.home)).data.asks.some(
      (q) => q.id === id,
    );
    expect(pending).toBeTrue();
    await leaping(
      pair.clock,
      rpcAnswer(pair.home, "asks.answer", pair.home.app, {
        ask: id,
        version: 1,
        together,
        replies: [{ kind: "picked", labels: ["Yes"], words: "" }],
      }),
    );
    await dataUntil(pair.home, (d) => !d.asks.some((q) => q.id === id));
    const storedBefore = await rpcAnswer(
      pair.home,
      "stored.read",
      pair.home.app,
      { key },
    );
    const opened = await pair.restartHome();
    await bothRead(pair);
    const storedAfter = await rpcAnswer(opened, "stored.read", opened.app, {
      key,
    });
    expect([storedBefore, storedAfter]).toEqual([
      { value: null },
      { value: null },
    ]);
  } finally {
    await pair.stop();
  }
});
