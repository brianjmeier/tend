import { describe, expect, test } from "bun:test";

import {
  RoleId,
  TendyId,
  type StartWorks,
  type TendyStart,
} from "../../protocol/src/index";
import { onceOf, startedAgain } from "./once";

const TENDY = TendyId.spelled("t-moss");

const startIn = (works: StartWorks): TendyStart => ({
  role: RoleId.spelled("builder"),
  parent: TendyId.spelled("t-juniper"),
  name: null,
  brief: "tidy the shelf",
  machine: null,
  route: null,
  works,
  once: "shelf",
  reads: { kind: "tip" },
  tells: "nobody",
  reach: "all",
});

describe("a start asked again under its key", () => {
  test("in the same folder answers the Tendy it started; in another folder it is refused as another start", () => {
    const first = {
      kind: "asked",
      tendy: TENDY,
      asked: onceOf(
        startIn({ kind: "folder", at: "/Users/you/notes" }),
        "local",
      ),
    } as const;
    const again = startedAgain(
      "shelf",
      first,
      onceOf(startIn({ kind: "folder", at: "/Users/you/notes" }), "local"),
      true,
    );
    const elsewhere = startedAgain(
      "shelf",
      first,
      onceOf(startIn({ kind: "folder", at: "/Users/you/code" }), "local"),
      true,
    );
    expect([again.kind, elsewhere.kind]).toEqual(["done", "refused"]);
  });
});
