import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup } from "@testing-library/react";

import {
  answered,
  fakeClient,
} from "../../../../../../packages/client/src/fake";
import { fixture } from "../../../../../../packages/view/src/fake";
import { drawnLiveCalling } from "../../../../test-support/descriptions/seen-live";
import { GATHER_MS } from "../../../transcript/live-words";
import { drawnFrom } from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

test("a Text draws its words", () => {
  expect(
    drawnFrom('root = Stack("stack", [Text("Writing the kit.")])').getByText(
      "Writing the kit.",
    ),
  ).toBeTruthy();
});

test("board prose and table cells use the same reference lookup as a conversation", async () => {
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "words.find": ({ texts }) =>
        answered({
          found: ["#12", "LEAF-3"]
            .filter((said) => texts.some((line) => line.includes(said)))
            .map((said) => ({
              said,
              chip: { words: "done", tone: "ok" },
              card: 'root = Stack("stack", [Text("Done")])',
              url: null,
            })),
          plain: [],
        }),
    },
  });
  const { view, clock } = drawnLiveCalling(
    'root = Stack("stack", [Text("Landed #12"), Table("Tickets", ["Name", "Change"], [["LEAF-3", "#12"]], false)])',
    fixture(),
    client.call,
  );
  await act(async () => clock.advance(GATHER_MS));
  expect(
    [...view.container.querySelectorAll("[data-live-word]")].map((node) =>
      node.getAttribute("data-live-word"),
    ),
  ).toEqual(["#12", "LEAF-3", "#12"]);
});
