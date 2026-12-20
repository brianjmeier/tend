import { expect, test } from "bun:test";
import { readSweeps, writeSweeps } from "./sweep";

test("Supabase sweep history keeps its on-disk project key across SDK updates", () => {
  const machines = { local: { lookedAt: 120, unnamed: { other: 15 } } };
  const info = { machine: "local", at: 110, unnamedFor: 30 };
  const stored = {
    machines,
    swept: [{ project: "databases-disposable", ...info }],
  };
  const shared = { machines, swept: [{ id: "databases-disposable", ...info }] };
  expect(readSweeps(stored)).toEqual(shared);
  expect(readSweeps(shared)).toEqual(shared);
  expect(writeSweeps(shared)).toEqual(stored);
});
