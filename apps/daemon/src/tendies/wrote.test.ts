import { expect, test } from "bun:test";
import { TendyId, type At } from "../../../../packages/protocol/src/index";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import { partKey } from "../runtime/stores";
import { openWriter } from "../state/index";
import { wroteFromHere } from "./wrote";

const [FERN, MOSS] = ["t-fern", "t-moss"].map((id) => TendyId.spelled(id)) as [
  TendyId,
  TendyId,
];
const NOW = "2026-12-23T10:00:00.000Z" as At;

test("a damaged record of when the person wrote closes computer use, and their next words start it anew", async () => {
  const open = await openWriter(
    fakeWorld(FAKE_START).world,
    "/under/state",
    "the wrote test",
  );
  if (open.kind !== "opened") throw new Error(open.kind);
  const reports: string[] = [];
  const wrote = wroteFromHere(
    open.writer,
    () => true,
    (what) => void reports.push(what),
  );
  await wrote.note(MOSS, NOW);
  await open.writer.commit(
    () => new Map([[partKey(["wrote-from-here"]), "torn"]]),
  );
  expect(() => wrote.at(FERN)).toThrow("does not read");
  await wrote.note(FERN, NOW);
  expect(reports).toHaveLength(1);
  expect([wrote.at(FERN), wrote.at(MOSS)]).toEqual([NOW, ""]);

  await open.writer.close();
  await wrote.note(FERN, NOW);
  expect(reports).toHaveLength(2);
});
