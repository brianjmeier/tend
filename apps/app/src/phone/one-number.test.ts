import "../../test-support/dom";

import { describe, expect, test } from "bun:test";

import { downloadFor, versionWords } from "./this-phone";

describe("a phone and a computer on two candidates of one number", () => {
  const computer = "0.0.26+880.bbbbbbbb.0123456789ab";
  const versions = { here: "0.0.26", computer };

  test("once their line is refused as outdated, the computer's own candidate is offered", () => {
    expect(downloadFor(versions, true)).toBe(computer);
    expect(downloadFor(versions, false)).toBeNull();
    expect(downloadFor({ here: "0.0.27", computer }, true)).toBeNull();
    expect(
      downloadFor({ here: "0.0.25", computer: "0.0.25+31efaa674eee" }, true),
    ).toBeNull();
  });

  test("the phone's settings name the build the computer runs", () => {
    expect(versionWords(versions, true)).toBe(
      "Tend 0.0.26. The computer runs Tend 0.0.26 (bbbbbbbb).",
    );
  });
});
