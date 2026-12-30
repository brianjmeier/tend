import { describe, expect, test } from "bun:test";

import { KIT_DESCRIBER, staticNote } from "../../describer";
import { mediaIn, withMedia } from "../../media";
import { said } from "../../said";
import { inStack } from "../../test-support/stack";

const HASHED = `media-${"a1".repeat(32)}.mp4`;

describe("a Media", () => {
  test("takes an absolute path of an image or a video, or a file Tend keeps, and a caption", () => {
    const drawn = (source: string, caption = "The gate") =>
      said(inStack(`Media("${source}", "${caption}")`)).length;
    expect(
      ["/tmp/gate.PNG", "/tmp/two words.mov", HASHED].map((one) => drawn(one)),
    ).toEqual([0, 0, 0]);
    expect(
      [
        "gate.png",
        "https://example.org/gate.png",
        "data:image/png;base64,AAAA",
        "/tmp/gate.svg",
        "/tmp/gate",
        "media-1.png",
      ].map((one) => drawn(one)),
    ).toEqual([1, 1, 1, 1, 1, 1]);
    expect(drawn("/tmp/gate.png", "")).toBe(1);
  });

  test("stands in a note and in the drawing on a question", () => {
    const statements = 'Media("/tmp/gate.mp4", "The gate opens")';
    expect([
      KIT_DESCRIBER.prepareNote("gate", "gate__", "Gate", statements).kind,
      staticNote(statements).kind,
    ]).toEqual(["prepared", "drawn"]);
  });
});

describe("the files statements show", () => {
  test("are each named once, wherever Media is called and never where it is only written about", () => {
    expect(
      mediaIn(
        [
          'root = Stack("stack", [clip, Media( "/tmp/a \\"b\\".png", "Two"), clip2, said])',
          "clip = Media('/tmp/c.mp4', \"One\")",
          'clip2 = Media("/tmp/c.mp4", "Again")',
          'said = Text("Media(\\"/tmp/d.png\\", \\"No\\")")',
        ].join("\n"),
      ),
    ).toEqual({ kind: "read", sources: ['/tmp/a "b".png', "/tmp/c.mp4"] });
  });

  test("are not read from a path that is not in quotes", () => {
    expect(mediaIn('clip = "/tmp/c.mp4"\nroot = Media(clip, "One")').kind).toBe(
      "unquoted",
    );
  });

  test("are replaced by the names they are kept under, and nothing else changes", () => {
    const example = 'said = Text("Media(\\"/tmp/c.mp4\\", \\"No\\")")';
    expect(
      withMedia(
        `one = Media( '/tmp/c.mp4', "/tmp/c.mp4")\n${example}\ntwo = Media("/tmp/other.png", "Two")`,
        new Map([["/tmp/c.mp4", HASHED]]),
      ),
    ).toBe(
      `one = Media( "${HASHED}", "/tmp/c.mp4")\n${example}\ntwo = Media("/tmp/other.png", "Two")`,
    );
  });
});
