import { expect, test } from "bun:test";
import assert from "node:assert/strict";
import {
  heldIn,
  heldText,
  NOTHING_HELD,
} from "../../../apps/daemon/src/turns/held";
import {
  conversations,
  routeNamesOf,
  type Delivery,
  type TurnRow,
} from "../../../apps/daemon/src/turns/index";
import {
  dispatchFence,
  LOST_RECEIPT,
  UNCONFIRMED,
} from "../../../apps/daemon/src/turns/recover";
import { rowLine } from "../../../apps/daemon/src/turns/transcript";
import { FOUR_IMAGES } from "../../../packages/programs/src/attachments";
import { NONE } from "../../../packages/programs/src/index";
import { eventQueue } from "../../../packages/programs/src/queue";
import {
  PERSON,
  isRecord,
  ProgramName,
  SayId,
  TendyId,
} from "../../../packages/protocol/src/index";
import {
  FAKE_START,
  fakeWorld,
  manualClock,
} from "../../../packages/world/src/fake";
import { nowAt, type Files } from "../../../packages/world/src/index";

const unexpected = (): never => {
  throw Error("unexpected service call");
};
const id = TendyId.spelled("t-model");
const heldAt = "/turns/" + id + "/held.json";
const rowsAt = "/turns/" + id + "/rows.ndjson";
const message = (words: string, goes: Delivery["goes"] = "now"): Delivery => ({
  by: PERSON,
  kind: "words",
  id: SayId.spelled("say-" + words),
  words,
  goes,
  files: [],
  pointed: [],
  letter: null,
  pressed: null,
  from: "here",
  seen: null,
});
const prompt = message("first");
const waiting = [message("later", "after"), message("last", "after")];
const fresh = message("fresh");
const person = ({ id, words }: Delivery): TurnRow => ({
  kind: "person",
  id,
  words,
  how: { kind: "typed", from: "here" },
  pointed: [],
  files: [],
});
const lost = ({ id }: Delivery): TurnRow => ({
  kind: "note",
  words: LOST_RECEIPT,
  detail: { deliveryUnconfirmed: id },
});
const at = nowAt(manualClock(FAKE_START));
const lines = (...rows: TurnRow[]) =>
  rows.map((row) => rowLine(at, row)).join("");
type Disk = { held: string; rows: string };

// Each ASCII line admits three nonempty prefix classes under the real
// decoder. A recovery append can also start by delimiting a torn line.
function* prefixes(text: string) {
  for (let start = 0; start < text.length;) {
    const end = text.indexOf("\n", start);
    assert(end >= start);
    if (end > start) {
      yield text.slice(0, start + 1);
      yield text.slice(0, end);
    }
    yield text.slice(0, end + 1);
    start = end + 1;
  }
}

// The oracle tracks which IDs crossed the adapter boundary. Both images
// of the opening replacement race every transcript prefix independently.
function* starts(tail: Delivery[]) {
  const held = { ...NOTHING_HELD, words: tail };
  const accepted = {
    ...held,
    unseen: { words: [prompt], fyis: [], notice: held.notice },
  };
  const fenced = dispatchFence({ ...held, words: [prompt, ...tail] }, [prompt]);
  const opening = lines({ kind: "turn", edge: "opened" }, person(prompt));
  for (const previous of [
    "",
    lines({ kind: "turn", edge: "ended" }),
    lines({ kind: "turn", edge: "stopped" }),
  ])
    for (const initial of [fenced, accepted])
      for (const rows of ["", ...prefixes(opening)])
        yield {
          sent: [prompt],
          held: heldText(initial),
          rows: previous + rows,
        };

  // An unseen opening plus one or two steers. A lost reply to the last
  // steer can record that one before the other pending steer. A bare
  // adapter exit includes the opening itself in the uncertainty batch.
  for (const steers of [
    [message("second")],
    [message("second"), message("third")],
  ]) {
    const sent = [prompt, ...steers];
    const uncertain = (s: Delivery) => [person(s), lost(s)];
    const live = dispatchFence(accepted, steers);
    const exit = dispatchFence(accepted, sent);
    for (const [image, batch] of [
      [live, steers.map(person)],
      [live, [...steers].reverse().flatMap(uncertain)],
      [exit, [lost(prompt), ...steers.flatMap(uncertain)]],
    ] as const) {
      for (const prefix of ["", ...prefixes(lines(...batch))])
        yield { sent, held: heldText(image), rows: opening + prefix };
    }
  }
}

// Follow both files as readEdges runs the actual recovery. Reopening a
// captured image discards every in-memory decision made after that cut.
async function reboot(disk: Disk, cuts?: Disk[], dropPause = false) {
  const fake = fakeWorld(FAKE_START);
  let { held, rows } = disk;
  fake.files.place(heldAt, Buffer.from(held));
  fake.files.place(rowsAt, Buffer.from(rows));
  const files: Files = {
    ...fake.files,
    writePrivate: async (path, bytes) => {
      assert.equal(path, heldAt);
      if (dropPause) {
        dropPause = false;
        return;
      }
      await fake.files.writePrivate(path, bytes);
      held = new TextDecoder().decode(bytes);
      cuts?.push({ held, rows });
    },
    appendPrivate: async (path, bytes) => {
      assert.equal(path, rowsAt);
      if (cuts) {
        const before = rows;
        for (const prefix of prefixes(new TextDecoder().decode(bytes))) {
          rows = before + prefix;
          cuts.push({ held, rows });
        }
      }
      await fake.files.appendPrivate(path, bytes);
    },
  };
  const life = new AbortController();
  const reports: unknown[] = [];
  const talks = conversations(
    { ...fake.world, files },
    "/turns",
    { prepare: unexpected, onTheirWay: () => [] },
    async () => null,
    {
      reminded: () => true,
      forking: () => false,
      signedOut: () => false,
      paced: () => false,
      waitsFor: (_, why) => why,
    },
    unexpected,
    life.signal,
    () => {},
    unexpected,
    unexpected,
    (_, error) => reports.push(error),
    () =>
      routeNamesOf(
        (x) => x,
        () => null,
      ),
    (_, work) => work(),
  );
  for (const unmarked of await talks.readEdges([id]))
    await talks.marked(unmarked, "ended");
  return { life, talks, reports, saved: heldIn(await fake.files.read(heldAt)) };
}

async function check(disk: Disk, sent: Delivery[], tail: Delivery[]) {
  const { life, talks, reports, saved } = await reboot(disk);
  const entries: string[] = [];
  const events = eventQueue([]);
  try {
    const rows = (await talks.pages(id).page(null)).rows.map((r) => r.row);
    const people = rows.filter((r) => r.kind === "person");
    assert.equal(people.length, sent.length);
    const warnings = rows.flatMap((r) =>
      r.kind === "note" && (r.words === UNCONFIRMED || r.words === LOST_RECEIPT)
        ? [r.detail]
        : [],
    );
    assert.equal(warnings.length, sent.length, "one warning per attempted ID");
    for (const item of sent) {
      assert.deepEqual(
        people.find((r) => r.id === item.id),
        person(item),
      );
      assert(
        warnings.some(
          (detail) =>
            isRecord(detail) && detail.deliveryUnconfirmed === item.id,
        ),
        "one warning per attempted ID",
      );
    }
    assert.deepEqual(rows.at(-1), { kind: "turn", edge: "stopped" });
    assert(saved.kind === "read");
    assert.equal(saved.held.stopped, true);
    assert.equal(saved.held.unseen, null);
    assert.equal(saved.held.putBack, null);
    assert.deepEqual(
      saved.held.words.map((w) => w.id),
      tail.map((w) => w.id),
    );
    const c = talks.open(
      id,
      {
        events: events.events,
        deliver: async (d) => {
          entries.push(d.text);
          return { kind: "taken" };
        },
        stop: async () => ({ kind: "accepted" }),
        answer: unexpected,
        compact: unexpected,
        recheckBackground: async () => {},
      },
      NONE,
      FOUR_IMAGES,
      {
        program: ProgramName.spelled("fake"),
        credential: { kind: "own" },
        model: null,
        effort: null,
      },
    );
    await c.carry();
    for (const item of sent)
      assert.equal((await c.deliver(item)).kind, "refused");
    assert.equal(talks.programAdmission(id)(), false);
    assert.deepEqual(entries, []);
    if (tail.length)
      assert.deepEqual(
        (await c.stop(PERSON)).withdrawn.map((w) => w.words),
        tail.map((w) => w.words),
      );
    assert.equal((await c.deliver(fresh)).kind, "started");
    assert.deepEqual(entries, [fresh.words]);
    assert.deepEqual(reports, []);
  } finally {
    life.abort();
    events.end();
    await talks.drain();
  }
}

test("two interruptions preserve every attempted ID and leave the waiting tail withdrawable", async () => {
  let schedules = 0;
  const seen = new Set<string>();
  const distinct = new Set<string>();
  for (const tail of [[], waiting])
    for (const start of starts(tail)) {
      const key = JSON.stringify(start);
      if (seen.has(key)) continue;
      seen.add(key);
      const cuts: Disk[] = [{ held: start.held, rows: start.rows }];
      (await reboot(start, cuts)).life.abort();
      for (const cut of cuts) {
        schedules++;
        distinct.add(JSON.stringify(cut));
        try {
          await check(cut, start.sent, tail);
        } catch (error) {
          throw new Error(
            JSON.stringify({ start: seen.size, schedule: schedules, cut }),
            { cause: error },
          );
        }
      }
    }
  expect({
    startsChecked: seen.size,
    schedules,
    distinct: distinct.size,
  }).toEqual({
    startsChecked: 186,
    schedules: 2320,
    distinct: 1642,
  });
});

test("control catches a missing pause if a second crash commits just the person row", async () => {
  const start = [...starts([])].find(
    (s) => !s.rows && !JSON.parse(s.held).stopped,
  )!;
  const cuts: Disk[] = [];
  (await reboot(start, cuts, true)).life.abort();
  const torn = cuts.find((c) => c.rows.endsWith("\n"));
  assert(torn);
  assert.deepEqual(JSON.parse(torn.rows).row, person(prompt));
  await expect(check(torn, start.sent, [])).rejects.toThrow(
    "one warning per attempted ID",
  );
});
