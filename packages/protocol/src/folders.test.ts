import { describe, expect, test } from "bun:test";

import { decodeWith } from "./decode";
import { folderPathOf, parentFolderOf } from "./folders";
import { PROCEDURES } from "./procedures";

describe("the folders directly under a path, as the app asks a machine for them", () => {
  const reading = PROCEDURES["folders.list"];

  test("is asked of one machine, or of the machine a garden is kept on, and never kept", () => {
    expect([
      reading.addresses({
        on: { kind: "machine", machine: "devbox" },
        at: "/home/you",
      }),
      reading.addresses({
        on: { kind: "garden", garden: "t-shelf" as never },
        at: null,
      }),
      reading.silent,
    ]).toEqual([
      { kind: "machine", machine: "devbox" },
      { kind: "tendy", tendy: "t-shelf" },
      "refused",
    ] as never);
  });

  test("asks at a path or at the machine's home, and is answered with the path read, the names of its folders and the folders Tend knows there", () => {
    expect([
      decodeWith(reading.input, {
        on: { kind: "machine", machine: "mac" },
        at: null,
      }).kind,
      decodeWith(reading.input, { on: { kind: "machine", machine: "mac" } })
        .kind,
      decodeWith(reading.answer, {
        at: "/Users/you",
        folders: ["code", ".config"],
        known: ["/Users/you/tend-code"],
      }).kind,
      decodeWith(reading.answer, { at: "/Users/you", folders: ["code"] }).kind,
    ]).toEqual(["decoded", "refused", "decoded", "refused"]);
  });
});

describe("a folder's path", () => {
  test("is read from the root, with its dots and doubled or trailing slashes taken out; anything else is no folder's path", () => {
    expect([
      folderPathOf("/Users/you/"),
      folderPathOf("/Users//you/./code/../tend"),
      folderPathOf("/"),
      folderPathOf("/.."),
      folderPathOf("code"),
      folderPathOf(""),
    ]).toEqual(["/Users/you", "/Users/you/tend", "/", "/", null, null]);
  });

  test("has the folder it sits in, and the root sits in none", () => {
    expect([
      parentFolderOf("/Users/you"),
      parentFolderOf("/Users"),
      parentFolderOf("/"),
    ]).toEqual(["/Users", "/", null]);
  });
});
