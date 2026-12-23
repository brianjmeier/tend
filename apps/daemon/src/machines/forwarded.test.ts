import { expect, test } from "bun:test";

import { doneCodec } from "../../../../packages/protocol/src/index";
import type { MachineId } from "../../../../packages/world/src/index";
import { manualClock } from "../../../../packages/world/src/fake";
import type { Link } from "../link/index";
import { forwarded, readOf, refusedAs } from "./forwarded";

const DEVBOX = "devbox" as MachineId;

const readOver = async (state: "connected" | "down", why: string) => {
  const link = {
    state: () => ({ kind: state }),
    request: async () => ({ kind: "fault", fault: { reason: why } }),
  } as unknown as Link;
  const sent = await forwarded(
    link,
    DEVBOX,
    "call-1",
    "resources.read",
    {},
    { kind: "person" },
    new AbortController().signal,
    readOf(doneCodec),
    { clock: manualClock(0), limitMs: null },
  );
  return sent.kind === "refused"
    ? refusedAs("resources.read", sent.refusal)
    : null;
};

test("a read that failed on a machine that did answer is told apart from a link that gave no answer, and keeps its reason", async () => {
  expect([
    await readOver("connected", "the disk could not be read"),
    await readOver("down", "gone"),
  ]).toEqual([
    {
      kind: "refused",
      error: "failed",
      why: "devbox refused it: the disk could not be read",
    },
    {
      kind: "refused",
      error: "machine",
      why: "the link to devbox is down, so it got no answer",
    },
  ]);
});
