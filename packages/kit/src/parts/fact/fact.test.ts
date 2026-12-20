import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Fact names its id, its label, the source it is read from, what that source is given and the field shown", () => {
  expect(
    said(
      inStack(
        'Fact("release", "Release", "shop.change", "change=41", "state")',
      ),
    ),
  ).toEqual([]);
  expect(
    said(
      inStack('Fact("started", "Started", "shop.jobs", "", "counts.started")'),
    ),
  ).toEqual([]);
  expect(
    said(
      inStack(
        'Fact("decision", "Decision", "garden.ask", "ask=ask-7", "state")',
      ),
    ),
  ).toEqual([]);
});

test("a Fact's id is a handle, and an Ask is read only by its id and its state", () => {
  expect(
    said(
      inStack(
        'Fact("Release one", "Release", "shop.change", "change=41", "state")',
      ),
    ),
  ).toEqual([expect.stringMatching(/^In root, Fact .*small letters/)]);
  expect(
    said(inStack('Fact("decision", "Decision", "garden.ask", "", "state")')),
  ).toEqual([expect.stringMatching(/^In root, Fact .*ask=/)]);
  expect(
    said(
      inStack(
        'Fact("decision", "Decision", "garden.ask", "ask=ask-7", "replies")',
      ),
    ),
  ).toEqual([expect.stringMatching(/^In root, Fact .*state/)]);
});
