import { describe, expect, test } from "bun:test";

import {
  decodeWith,
  PROCEDURES,
  type PageBody,
} from "../../../../packages/protocol/src/index";
import { phonePageOf } from "./pages";

const onTheWire = (body: PageBody) =>
  decodeWith(
    PROCEDURES["boards.phonePage"].answer,
    phonePageOf({ revision: 3, body }),
  );

describe("a page read for the phone", () => {
  test("carries a page of words whole, html or markdown, as the wire decodes it", () => {
    const html: PageBody = {
      kind: "html",
      html: "<h1>Seed list</h1><p>Sow the beans.</p>",
    };
    const markdown: PageBody = {
      kind: "markdown",
      markdown: "# Seed list\n\nSow the beans.",
    };
    expect([onTheWire(html), onTheWire(markdown)]).toEqual([
      { kind: "decoded", value: { kind: "crossed", revision: 3, body: html } },
      {
        kind: "decoded",
        value: { kind: "crossed", revision: 3, body: markdown },
      },
    ]);
  });

  test("leaves a scripted page behind as not crossed because it runs a script, and carries none of its html", () => {
    const scripted: PageBody = {
      kind: "scripted",
      html: "<script>tend.tell('hi')</script>",
      presses: [],
      tells: true,
    };
    const crossed = phonePageOf({ revision: 3, body: scripted });
    expect([crossed, JSON.stringify(crossed).includes("script>")]).toEqual([
      { kind: "notCrossed", revision: 3 },
      false,
    ]);
  });
});
