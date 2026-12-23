import "../../test-support/dom";

import { describe, expect, test } from "bun:test";

import { downloadFor, versionWords } from "./this-phone";

describe("a phone and a computer on two candidates of one number", () => {
  const computer = "0.0.26+880.bbbbbbbb.0123456789ab";
  const agreeing = { here: "0.0.26", computer, outdated: false };
  const refused = { ...agreeing, outdated: true };

  test("once their line is refused as outdated, the computer's own candidate is offered", () => {
    expect(downloadFor(refused)).toBe(computer);
    expect(downloadFor(agreeing)).toBeNull();
    expect(downloadFor({ ...refused, here: "0.0.27" })).toBeNull();
    expect(
      downloadFor({
        here: "0.0.25",
        computer: "0.0.25+31efaa674eee",
        outdated: true,
      }),
    ).toBeNull();
  });

  test("the phone's settings name the computer's build only while the two cannot talk", () => {
    expect(versionWords(agreeing, true)).toBe("Tend 0.0.26");
    expect(versionWords(refused, true)).toBe(
      "Tend 0.0.26. The computer runs Tend 0.0.26 (bbbbbbbb).",
    );
  });
});
