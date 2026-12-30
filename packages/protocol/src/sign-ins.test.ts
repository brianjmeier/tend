import { expect, test } from "bun:test";

import type { PickedCredential } from "./picks";
import {
  credentialOf,
  heldBy,
  programHolds,
  providerOf,
  runsOnKey,
  type HeldBy,
} from "./sign-ins";

const EVERY: readonly HeldBy[] = [
  { kind: "program" },
  { kind: "signIn", provider: "openai-codex" },
  { kind: "folder", name: "work" },
  { kind: "key", id: "0123456789abcdef" },
  { kind: "name", name: "team-base" },
];

test("every kind of sign-in is written as one credential and read back as itself", () => {
  expect(EVERY.map((one) => heldBy(credentialOf(one)))).toEqual([...EVERY]);
  const written = EVERY.map((one) => JSON.stringify(credentialOf(one)));
  expect(new Set(written).size).toBe(EVERY.length);
});

test("credentials an earlier Tend saved keep their meaning", () => {
  const saved: readonly PickedCredential[] = [
    { kind: "own" },
    { kind: "home", name: "work" },
    { kind: "tag", name: "api.0123456789abcdef" },
    { kind: "tag", name: "team-base" },
    { kind: "tag", name: "openai-codex" },
  ];
  expect(saved.map((one) => heldBy(one).kind)).toEqual([
    "program",
    "folder",
    "key",
    "name",
    "name",
  ]);
});

test("a credential is either held by the program, a folder of its own, or a key", () => {
  expect(
    EVERY.map((one) => {
      const credential = credentialOf(one);
      return [one.kind, programHolds(credential), runsOnKey(credential)];
    }),
  ).toEqual([
    ["program", true, false],
    ["signIn", true, false],
    ["folder", false, false],
    ["key", false, true],
    ["name", false, true],
  ]);
});

test("a model names its provider before the first slash", () => {
  expect(
    ["openai-codex/gpt-6.1", "litellm/openai/us/gpt-5.5", "opus"].map(
      providerOf,
    ),
  ).toEqual(["openai-codex", "litellm", null]);
});
