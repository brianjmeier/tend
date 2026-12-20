import { describe, expect, test } from "bun:test";

import { memFiles } from "../../../../packages/world/src/fake";
import { handedAt, handedFolders } from "./handed";

const PLACE = "/home/you/.local/lib/dev.tend/b1/own";

const pointing = async (pointer: string | null) => {
  const files = memFiles();
  if (pointer !== null)
    await files.writeAtomic(
      `${PLACE}/handed`,
      new TextEncoder().encode(pointer),
    );
  return handedAt(files, PLACE);
};

describe("what a linked daemon reads as handed, from the pointer in its place", () => {
  test("a pointer naming a folder a hand-off made is that folder, under the path named at Home, whole even with a line break in it", async () => {
    const sha = "a".repeat(64);
    expect([
      await pointing(`Hx7Qa2Lm9P\n${sha}\n/Users/you/tend code\n`),
      await pointing(`Rb4Tz8Wn1K\n${sha}\n/Users/you/odd\nname\n`),
    ]).toEqual([
      {
        kind: "handed",
        at: `${PLACE}/Hx7Qa2Lm9P`,
        from: "/Users/you/tend code",
      },
      {
        kind: "handed",
        at: `${PLACE}/Rb4Tz8Wn1K`,
        from: "/Users/you/odd\nname",
      },
    ]);
  });

  test("no place, no pointer, or a pointer naming anything but a folder a hand-off made is nothing handed, and nothing is loaded from it", async () => {
    const read = [
      handedAt(memFiles(), null),
      pointing(null),
      pointing(""),
      pointing("a\nsha\n/x\n"),
      pointing("handed\nsha\n/x\n"),
      pointing("Hx7Qa2Lm9/\nsha\n/x\n"),
      pointing("..\nsha\n/x\n"),
      pointing("/etc\nsha\n/x\n"),
      pointing("a/../../code\nsha\n/x\n"),
    ];
    const handed = await Promise.all(read);
    expect([
      handed.map((one) => one.kind),
      handed.flatMap(handedFolders),
    ]).toEqual([
      ["none", "none", "none", "none", "none", "none", "none", "none", "none"],
      [],
    ]);
  });
});
