import { expect, test } from "bun:test";

import { TendyId, type Json } from "../../../../packages/protocol/src/index";
import { ToolkitId } from "../../../../packages/tend/src/ids";
import type { Excused } from "../../../../packages/tend/src/ports";
import type { Doc } from "../state/index";
import { finishingIn, finishingPart, obligationsOnly } from "./finishing";

const FERN = TendyId.spelled("t-fern");

const promising = (excuses: Excused) => ({
  toolkit: ToolkitId.spelled("shelf"),
  key: excuses,
  words: "its jam",
  until: "2026-12-24T11:00:00.000Z",
  excuses,
});

test("a promise that excuses everything is kept as it was before promises said so, and each reads back as it was made", () => {
  const made = {
    ...obligationsOnly(),
    promised: [promising("everything"), promising("result")],
  };
  const [key, part] = finishingPart(FERN, made);
  const doc: Pick<Doc, "part"> = {
    part: (asked) => (asked === key ? part : null),
  };
  const { excuses: _excuses, ...before } = promising("everything");
  expect([
    (part as { readonly promised: Json }).promised,
    finishingIn(doc as Doc, FERN),
  ]).toEqual([[before, promising("result")], made]);
});
