import { expect, test } from "bun:test";
import { done, isRecord, type Answer, type Tend } from "tend";
import { garden, memoryStore } from "tend/testing";
import memory from "../memory";
import { recordWithMemory, sendMemories } from "./memory";

// Keep the producer's store separate from the actual memory toolkit's store.
function fixture() {
  const g = garden({ toolkits: [memory], roles: [] });
  const actor = g.tendOf(g.home);
  const store = memoryStore({}, () => false);
  const tend = { ...actor, store };
  const queue = () => store.get(JSON.stringify(["memory", 1, g.home]));
  const issue = (words: string) =>
    recordWithMemory(
      tend,
      g.home,
      "review " + words,
      (before) => (before === null ? { posted: words } : null),
      { about: "Reviewed", words, paths: [] },
      done("posted", words),
    );
  const drain = (call: Tend["call"] = actor.call) =>
    sendMemories({ ...tend, call }, g.home);
  const visible = async () => {
    const result = await actor.call("memory.recall", {
      about: "",
      touching: [],
    });
    if (result.kind !== "done") throw Error(result.kind);
    const entries = result.done["inFull"];
    if (!Array.isArray(entries)) throw Error("No memories");
    return entries.map((item) => item.words).sort();
  };
  return { issue, drain, queue, visible, call: actor.call };
}

const observed = (reply: Promise<Answer>, sending: Promise<unknown>) =>
  Promise.race([
    reply,
    sending.then((): never => {
      throw Error("The sender missed the expected reply");
    }),
  ]);

test("a late acknowledgement for one memory cannot discard the next pending memory", async () => {
  const f = fixture();
  const first = Promise.withResolvers<Answer>();
  const second = Promise.withResolvers<Answer>();
  const resumeFirst = Promise.withResolvers<void>();
  const resumeSecond = Promise.withResolvers<void>();
  expect((await f.issue("one")).kind).toBe("done");
  const old = f.drain(async (name, input) => {
    const answer = await f.call(name, input);
    first.resolve(answer);
    await resumeFirst.promise;
    return answer;
  });
  try {
    const original = await observed(first.promise, old);
    expect(original.kind).toBe("done");
    expect((await f.issue("two")).kind).toBe("done");
    const both = await f.queue();
    expect(both).toMatchObject({
      next: 3,
      pending: [{ words: "one" }, { words: "two" }],
    });

    // A second drain retries one, then commits two before either delayed
    // answer returns. Only the second memory should still need its receipt.
    let replay: Answer | undefined;
    const newer = f.drain(async (name, input) => {
      const answer = await f.call(name, input);
      if (!replay) replay = answer;
      else {
        second.resolve(answer);
        await resumeSecond.promise;
      }
      return answer;
    });
    expect((await observed(second.promise, newer)).kind).toBe("done");
    expect(replay).toEqual(original);
    const pending = await f.queue();
    expect(pending).toMatchObject({ next: 3, pending: [{ words: "two" }] });
    resumeFirst.resolve();
    await old;
    expect(await f.queue()).toEqual(pending);
    resumeSecond.resolve();
    await newer;
    expect(await f.queue()).toMatchObject({ next: 3, pending: [] });
    expect(await f.visible()).toEqual(["one", "two"]);
  } finally {
    resumeFirst.resolve();
    resumeSecond.resolve();
  }
});

test("concurrent decisions issue consecutive IDs and a rejected duplicate consumes no number", async () => {
  const f = fixture();
  const answers = await Promise.all(["a", "b", "a", "c"].map(f.issue));
  expect(answers.map((a) => a.kind)).toEqual([
    "done",
    "done",
    "refused",
    "done",
  ]);
  const saved = await f.queue();
  if (!isRecord(saved) || typeof saved.stream !== "string")
    throw Error("Missing producer stream");
  expect(saved).toEqual({
    stream: saved.stream,
    next: 4,
    pending: ["a", "b", "c"].map((words, i) => ({
      about: "Reviewed",
      words,
      paths: [],
      operationId: `seq/${saved.stream}/${i + 1}`,
    })),
  });
  await Promise.all([f.drain(), f.drain()]);
  expect(await f.queue()).toEqual({
    stream: saved.stream,
    next: 4,
    pending: [],
  });
  expect(await f.visible()).toEqual(["a", "b", "c"]);
});

test("a thrown memory response leaves the exact request pending for another check", async () => {
  const f = fixture();
  await f.issue("one");
  const before = await f.queue();
  const failure = await f.drain(async (name, input) => {
    await f.call(name, input);
    throw new Error("delivery outcome unknown");
  });
  expect(failure).toMatchObject({ kind: "refused" });
  expect(await f.queue()).toEqual(before);
  expect(await f.visible()).toEqual(["one"]);
  await f.drain();
  expect(await f.queue()).toMatchObject({ next: 2, pending: [] });
  expect(await f.visible()).toEqual(["one"]);
});
