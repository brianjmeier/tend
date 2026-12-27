import { expect, test } from "bun:test";
import assert from "node:assert/strict";
import { openWriter } from "../../../apps/daemon/src/state/index";
import { crossesHome } from "../../../apps/daemon/src/tendies/home-copy";
import { wroteFromHere } from "../../../apps/daemon/src/tendies/wrote";
import { SayId, TendyId } from "../../../packages/protocol/src/index";
import { FAKE_START, fakeWorld } from "../../../packages/world/src/fake";
import { nowAt } from "../../../packages/world/src/index";
import { stopsIn } from "../../../toolkits/computer/stops";

const fern = TendyId.spelled("t-fern");
const moss = TendyId.spelled("t-moss");
const a = SayId.spelled("say-a");
const b = SayId.spelled("say-b");
const events = [
  "stop",
  "fern-a",
  "fern-b",
  "moss-a",
  "moss-b",
  "unlisted",
  "restart",
] as const;
type Event = (typeof events)[number];

function* histories(prefix: Event[] = []): Generator<Event[]> {
  if (prefix.length === 4) yield prefix;
  else for (const event of events) yield* histories([...prefix, event]);
}

// Two unrelated recipients, each stopped directly. The Stop oracle uses
// no timestamps. Only a first submission to that recipient (or an answer
// without an ID) removes the recipient from the blocked set.
async function check(history: Event[], loseRetryId = false) {
  const { world, clock } = fakeWorld(FAKE_START);
  const blocked = new Set<TendyId>();
  const seen = new Map([
    [fern, new Set<SayId>()],
    [moss, new Set<SayId>()],
  ]);
  // Also check the visible writing times while each recipient is listed.
  const latest = new Map([
    [fern, ""],
    [moss, ""],
  ]);
  let listed = true;
  const reports: unknown[] = [];
  async function open() {
    const result = await openWriter(world, "/state", "writing model");
    assert(result.kind === "opened");
    const { writer } = result;
    const wrote = wroteFromHere(
      writer,
      (to) => listed || to !== fern,
      (_, error) => reports.push(error),
    );
    const stops = stopsIn(world, { kind: "folder", path: "/computer" });
    return { writer, wrote, stops };
  }
  let subject = await open();
  async function say(to: TendyId, id: SayId | null) {
    const ids = seen.get(to)!;
    const retry = id !== null && ids.has(id);
    if (!retry) {
      blocked.delete(to);
      latest.set(to, nowAt(clock));
    }
    if (id !== null) ids.add(id);
    await subject.wrote.note(
      to,
      nowAt(clock),
      loseRetryId && retry ? null : id,
    );
  }
  try {
    for (const event of ["fern-a", "stop", ...history]) {
      clock.advance(1);
      switch (event) {
        case "stop":
          for (const to of seen.keys()) {
            blocked.add(to);
            subject.stops.stop(to, nowAt(clock));
          }
          break;
        case "restart":
          // Wait for any removal saved by the last computer check.
          await subject.stops.holds([]);
          await subject.writer.close();
          subject = await open();
          break;
        case "unlisted":
          // Exercise a listing gap, including cleanup on a write elsewhere.
          // The visible time may be pruned. The IDs must survive.
          latest.delete(fern);
          listed = false;
          await say(moss, null);
          listed = true;
          break;
        case "moss-a":
          await say(moss, a);
          break;
        case "moss-b":
          await say(moss, b);
          break;
        case "fern-a":
          await say(fern, a);
          break;
        case "fern-b":
          await say(fern, b);
          break;
      }
      assert.deepEqual(reports, []);
      const { writer, wrote, stops } = subject;
      const doc = writer.doc();
      for (const tendy of seen.keys()) {
        const held = await stops.holds([{ tendy, wroteAt: wrote.at(tendy) }]);
        assert.equal(
          held,
          blocked.has(tendy) ? "stopped" : null,
          `computer Stop mismatch for ${tendy} at ${event} in ${history.join(" ")}`,
        );
        if (latest.has(tendy)) assert.equal(wrote.at(tendy), latest.get(tendy));
        // This store contains only local writing records. None can leave
        // with either garden when it moves to a linked machine.
        for (const key of doc.keys())
          assert.equal(crossesHome(tendy, key, doc.part(key)), false);
      }
    }
  } finally {
    await subject.writer.close();
  }
}

test("after a message and Stop, every prefix of four writing, Stop, listing or restart events", async () => {
  let count = 0;
  for (const history of histories()) {
    await check(history);
    count++;
  }
  expect(count).toBe(2401);
});

test("control catches a retry sent to the writing record without its ID", async () => {
  await expect(check(["unlisted", "restart", "fern-a"], true)).rejects.toThrow(
    "computer Stop mismatch for t-fern at fern-a",
  );
});
