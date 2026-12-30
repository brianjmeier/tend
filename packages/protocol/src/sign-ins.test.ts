import { expect, test } from "bun:test";

import type { PickedCredential } from "./picks";
import {
  heldBy,
  keyName,
  programHolds,
  providerOf,
  runsOnKey,
  signInName,
} from "./sign-ins";

const EVERY: readonly PickedCredential[] = [
  { kind: "own" },
  { kind: "tag", name: signInName("openai-codex") },
  { kind: "home", name: "work" },
  { kind: "tag", name: keyName("0123456789abcdef") },
  { kind: "tag", name: "team-base" },
];

test("every kind of sign-in is read back from its saved name", () => {
  expect(EVERY.map(heldBy)).toEqual([
    { kind: "program" },
    { kind: "signIn", provider: "openai-codex" },
    { kind: "folder", name: "work" },
    { kind: "key", id: "0123456789abcdef" },
    { kind: "name", name: "team-base" },
  ]);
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
    EVERY.map((credential) => [
      heldBy(credential).kind,
      programHolds(credential),
      runsOnKey(credential),
    ]),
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
