// Same fixture as the Blood journal prefix sweep. No real files or processes.
import { expect, test } from "bun:test";
import { lastEdge, transcript, type TurnRow, WHOLES_BYTES } from "./transcript";
import { SayId } from "../../../../packages/protocol/src/index";
import { FileError, type Files } from "../../../../packages/world/src/index";
import { manualClock, memFiles } from "../../../../packages/world/src/fake";

const path = "/scratch/conversations/t/rows.ndjson";
const open = (files: Files) =>
  transcript(files, manualClock(0), path, WHOLES_BYTES);
const opening: TurnRow[] = [
  { kind: "turn", edge: "opened" },
  {
    kind: "person",
    words: "hi 🐝",
    id: SayId.spelled("s"),
    files: [],
    pointed: [],
    how: { kind: "typed", from: "here" },
  },
];
const finish: TurnRow[] = [
  { kind: "agent", words: "hello 🌿", ended: { kind: "whole" } },
  { kind: "turn", edge: "ended" },
];
const stop: TurnRow = { kind: "turn", edge: "stopped" };

// The oracle knows the fixture, timestamp and NDJSON layout, not rowLine.
const encode = (rows: TurnRow[]) =>
  new TextEncoder().encode(
    rows
      .map(
        (row) => JSON.stringify({ at: "1970-01-01T00:00:00.000Z", row }) + "\n",
      )
      .join(""),
  );

// Work out the prefix from the input rows and byte budget. A final
// object can be complete even when its newline has not been written.
function retained(fixture: TurnRow[], available: number) {
  const complete: TurnRow[] = [];
  for (const row of fixture) {
    if (available <= 0) break;
    const n = encode([row]).length;
    if (available < n - 1) {
      complete.push({
        kind: "note",
        words: "This row could not be read.",
        detail: null,
      });
      break;
    }
    complete.push(row);
    available -= n;
  }
  return complete;
}

test("every interrupted append preserves the next acknowledged row after a reopen", async () => {
  const counts = { staleView: 0, acceptedRetry: 0, lostStop: 0 };
  let positions = 0;
  for (const batch of [opening, finish]) {
    const final = batch === finish;
    const before = final ? opening : [];
    const expected = encode([...before, ...batch]);
    const base = encode(before).length;
    const size = expected.length - base;
    for (let cut = 0; cut <= size; cut++) {
      const disk = memFiles();
      const failure = new FileError("other", path, "lost acknowledgement");
      let fail = false;
      const current = open({
        ...disk,
        appendPrivate: async (name, bytes) => {
          if (!fail) return disk.appendPrivate(name, bytes);
          fail = false;
          await disk.appendPrivate(name, bytes.slice(0, cut));
          throw failure;
        },
      });
      await current.append(before);
      fail = true;
      await expect(current.append(batch)).rejects.toBe(failure);
      const bytes = await disk.read(path);
      expect(bytes).toEqual(expected.slice(0, base + cut));
      const rows = await open(disk).rows();
      const want = retained([...before, ...batch], base + cut);
      expect(
        rows.map<TurnRow>((row) =>
          row.kind === "note" ? { ...row, detail: null } : row,
        ),
      ).toEqual(want);
      const edge = want.filter((row) => row.kind === "turn").at(-1);
      const last = await lastEdge(disk, path, 64);
      expect(last.kind === "edge" ? last.edge.edge : last.kind).toBe(
        edge?.edge ?? (want.length ? "unmarked" : "none"),
      );

      // A retry and a restart begin from the same bytes on independent branches.
      if (!Bun.deepEquals(await current.rows(), rows)) counts.staleView++;
      if (cut === 0) {
        await current.append(batch);
        expect(await disk.read(path)).toEqual(expected);
      } else {
        try {
          await current.append(batch);
          counts.acceptedRetry++;
        } catch (error) {
          if (!(error instanceof FileError && error.message.includes("reopen")))
            throw error;
          expect(await disk.read(path)).toEqual(bytes);
        }
      }
      const restart = memFiles();
      await restart.writePrivate(path, bytes);
      const receipt = await open(restart).append([stop]);
      expect(receipt.map(({ n, row }) => [n, row])).toEqual([
        [want.length, stop],
      ]);
      expect((await restart.read(path)).slice(0, bytes.length)).toEqual(
        bytes.slice(),
      );
      const newest = await lastEdge(restart, path, 64);
      const reread = await open(restart).rows();
      const stopped = newest.kind === "edge" && newest.edge.edge === "stopped";
      expect(Bun.deepEquals(reread, [...rows, stop])).toBe(stopped);
      if (!stopped) counts.lostStop++;
      positions++;
    }
  }
  expect(positions).toBe(394);
  console.log(
    "SWEEP " +
      JSON.stringify({
        positions,
        opening: encode(opening).length,
        finish: encode(finish).length,
        ...counts,
      }),
  );
  expect(counts).toEqual({ staleView: 0, acceptedRetry: 0, lostStop: 0 });
});
