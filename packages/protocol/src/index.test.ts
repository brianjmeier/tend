import { describe, expect, test } from "bun:test";

import * as wire from "./index";
import { decodeWith } from "./decode";

describe("the wire's public surface", () => {
  test("Mail names only a Tendy: there is no address type; a role is no address and the person is reached through an ask", () => {
    expect(
      Object.keys(wire).filter((name) =>
        /address|recipient|mailto/i.test(name),
      ),
    ).toEqual([]);
    expect(
      decodeWith(wire.letter, {
        kind: "comments",
        to: "reviewer-role",
        comments: [],
      }).kind,
    ).toBe("decoded");
    expect(
      decodeWith(wire.letter, {
        kind: "comments",
        to: { role: "reviewer" },
        comments: [],
      }).kind,
    ).toBe("refused");
    expect(
      decodeWith(wire.letter, {
        kind: "comments",
        to: "the person",
        comments: [],
      }).kind,
    ).toBe("refused");
    expect(
      decodeWith(wire.letter, {
        kind: "answers",
        to: { tendy: "t-a" },
        answers: [],
      }).kind,
    ).toBe("refused");
  });

  test("each procedure input refuses a field it does not name", () => {
    expect(
      decodeWith(wire.PROCEDURES["tendies.state"].input, {
        tendy: "t-a",
        verbose: true,
      }).kind,
    ).toBe("refused");
    expect(
      decodeWith(wire.PROCEDURES["memory.configure"].input, { machine: "mac" })
        .kind,
    ).toBe("refused");
    expect(
      decodeWith(wire.PROCEDURES["boards.saveFilter"].input, {
        board: { kind: "home" },
        filter: { text: "", clauses: {} },
      }).kind,
    ).toBe("refused");
  });
});
