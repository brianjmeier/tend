import { expect, test } from "bun:test";

import { signInStatus } from "./accounts";
import { decodedOr } from "./decode";

test("a failed sign-in from an older daemon, sent without its printed lines, reads with none", () => {
  const otherwise = { kind: "waiting" } as const;
  expect([
    decodedOr(
      signInStatus,
      { kind: "failed", why: "That code was not accepted." },
      otherwise,
    ),
    decodedOr(
      signInStatus,
      {
        kind: "failed",
        why: "That code was not accepted.",
        said: ["Bad Request"],
      },
      otherwise,
    ),
  ]).toEqual([
    { kind: "failed", why: "That code was not accepted.", said: [] },
    {
      kind: "failed",
      why: "That code was not accepted.",
      said: ["Bad Request"],
    },
  ]);
});
