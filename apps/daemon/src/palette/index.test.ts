import { afterEach, expect, test } from "bun:test";

import {
  PALETTE_HISTORY_BOUNDS,
  type Json,
} from "../../../../packages/protocol/src/index";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
} from "../../../../packages/world/src/fake";
import {
  openWriter,
  parsePartKey,
  type PartKey,
  type Writer,
} from "../state/index";
import { openPaletteRuns, type PaletteRead } from "./index";

const STATE = "/tend/state";
const MINUTE = 60_000;
const KEY = parsePartKey("palette/runs") as PartKey;

const writers: Writer[] = [];
afterEach(async () => {
  await Promise.all(writers.splice(0).map((writer) => writer.close()));
});

const writerOn = async (fake: FakeWorld): Promise<Writer> => {
  const opened = await openWriter(fake.world, STATE, "the palette test");
  if (opened.kind !== "opened") throw new Error(JSON.stringify(opened));
  writers.push(opened.writer);
  return opened.writer;
};

const recorded = async (
  runs: ReturnType<typeof openPaletteRuns>,
  row: string,
  query: string,
): Promise<void> => {
  expect(await runs.record({ row, query })).toEqual({ kind: "recorded" });
};

test("runs read back as newest-first distinct rows with each row's uses, and the last row each query picked, through a restart", async () => {
  const fake = fakeWorld(FAKE_START);
  const writer = await writerOn(fake);
  const runs = openPaletteRuns(writer, fake.clock);
  const at = (minutes: number): number => FAKE_START + minutes * MINUTE;
  await recorded(runs, "tendy-t-a", "ass");
  fake.clock.advance(MINUTE);
  await recorded(runs, "tendy-t-b", "");
  fake.clock.advance(MINUTE);
  await recorded(runs, "tendy-t-a", "ASS ");
  fake.clock.advance(MINUTE);
  await recorded(runs, "tendy-t-c", "ass");
  const expected: PaletteRead = {
    kind: "read",
    history: {
      rows: [
        { row: "tendy-t-c", uses: [at(3)] },
        { row: "tendy-t-a", uses: [at(2), at(0)] },
        { row: "tendy-t-b", uses: [at(1)] },
      ],
      picks: [{ query: "ass", row: "tendy-t-c", at: at(3) }],
    },
  };
  expect(runs.read()).toEqual(expected);
  await writers.splice(0)[0]!.close();
  expect(openPaletteRuns(await writerOn(fake), fake.clock).read()).toEqual(
    expected,
  );
});

test(`history beyond ${PALETTE_HISTORY_BOUNDS.runs} runs is dropped, oldest first`, async () => {
  const fake = fakeWorld(FAKE_START);
  const runs = openPaletteRuns(await writerOn(fake), fake.clock);
  for (const at of Array.from(
    { length: PALETTE_HISTORY_BOUNDS.runs + 1 },
    (_, n) => n,
  )) {
    await recorded(runs, `row-${at}`, "");
    fake.clock.advance(MINUTE);
  }
  const read = runs.read();
  if (read.kind !== "read") throw new Error(read.why);
  expect(read.history.rows).toHaveLength(PALETTE_HISTORY_BOUNDS.runs);
  expect(read.history.rows.map((use) => use.row).slice(-2)).toEqual([
    "row-2",
    "row-1",
  ]);
  expect(read.history.rows[0]!.row).toBe(`row-${PALETTE_HISTORY_BOUNDS.runs}`);
});

test("a kept history that does not read is left as it is, and reading or recording says why", async () => {
  const fake = fakeWorld(FAKE_START);
  const writer = await writerOn(fake);
  const broken: Json = [{ row: "", query: "x", at: 1 }];
  await writer.commit(() => new Map<PartKey, Json | null>([[KEY, broken]]));
  const runs = openPaletteRuns(writer, fake.clock);
  const read = runs.read();
  if (read.kind !== "refused") throw new Error("the broken history read");
  expect(read.why).toMatch(
    /^The ⌘K history kept as palette\/runs does not read: .*1 to 400 characters.*Move it aside to start over; Tend leaves it as it is\.$/,
  );
  expect(await runs.record({ row: "tendy-t-a", query: "" })).toEqual(read);
  expect(writer.doc().part(KEY)).toEqual(broken);
});
