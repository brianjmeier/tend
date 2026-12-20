import { describe, expect, test } from "bun:test";

import { decodeWith } from "./decode";
import { PROCEDURES } from "./procedures";

const decodes = (value: unknown): boolean =>
  decodeWith(PROCEDURES["code.yours"].answer, value).kind !== "refused";

describe("your folder, as the machine that loads it reads it", () => {
  test("is asked of one machine and answered there", () => {
    const reading = PROCEDURES["code.yours"];
    expect([
      decodeWith(reading.input, { machine: "mac" }).kind,
      reading.addresses({ machine: "mac" }),
      reading.silent,
    ]).toEqual([
      "decoded",
      { kind: "machine", machine: "mac" },
      "refused",
    ] as never);
  });

  test("is unnamed, loading a folder, current with the roles and toolkits that came from it, or refused in words with what still runs from it and from the shipped folder", () => {
    expect([
      decodes({ kind: "unnamed", from: "here" }),
      decodes({
        kind: "loading",
        from: "here",
        folder: "/Users/you/tend-code",
      }),
      decodes({
        kind: "current",
        plugins: [],
        from: "here",
        refused: [],
        notes: [],
        folder: "/Users/you/tend-code",
        roles: ["lighter"],
        toolkits: ["Lamp"],
      }),
      decodes({
        kind: "refused",
        plugins: [],
        from: "here",
        folder: "/Users/you/tend-code",
        why: "/Users/you/tend-code/roles/lighter.ts: lighter picks lamp.off, which no toolkit has",
        roles: [],
        toolkits: [],
        shipped: { roles: ["gardener"], toolkits: ["Pull requests"] },
      }),
    ]).toEqual([true, true, true, true]);
  });

  test("says whether the folder was named on this machine or handed to it from the machine you sit at, and refuses a reading that says neither", () => {
    expect([
      decodes({ kind: "unnamed", from: "handed" }),
      decodes({
        kind: "current",
        plugins: [],
        from: "handed",
        refused: [],
        notes: [],
        folder: "/Users/you/tend-code",
        roles: ["lighter"],
        toolkits: [],
      }),
      decodes({ kind: "unnamed" }),
      decodes({
        kind: "loading",
        from: "somewhere",
        folder: "/Users/you/tend-code",
      }),
    ]).toEqual([true, true, false, false]);
  });

  test("a loaded folder carries the words that stand beside it, none or several, and a reading without them is refused", () => {
    expect([
      decodes({
        kind: "current",
        plugins: [],
        from: "here",
        refused: [],
        notes: [
          "the SDK carried in /Applications/Tend.app/Contents/Resources/code is not the one this daemon was built with, so .tend/sdk is not set and a test in your folder cannot run: install Tend again",
        ],
        folder: "/mine",
        roles: [],
        toolkits: [],
      }),
      decodes({
        kind: "current",
        plugins: [],
        from: "here",
        folder: "/mine",
        roles: [],
        toolkits: [],
      }),
      decodes({
        kind: "current",
        plugins: [],
        from: "here",
        refused: [],
        notes: [3],
        folder: "/mine",
        roles: [],
        toolkits: [],
      }),
    ]).toEqual([true, false, false]);
  });

  test("a loaded folder carries the list of what it refused, each by name with its words, empty when none, and a reading without the list or with a refusal missing its words is refused", () => {
    expect([
      decodes({
        kind: "current",
        plugins: [],
        from: "here",
        refused: [
          {
            name: "toolkits/kettle.ts",
            why: "has the id shelf, as a toolkit of Tend's own does: give it an id of its own",
          },
        ],
        notes: [],
        folder: "/mine",
        roles: [],
        toolkits: [],
      }),
      decodes({
        kind: "current",
        plugins: [],
        from: "here",
        notes: [],
        folder: "/mine",
        roles: [],
        toolkits: [],
      }),
      decodes({
        kind: "current",
        plugins: [],
        from: "here",
        refused: [{ name: "toolkits/kettle.ts" }],
        notes: [],
        folder: "/mine",
        roles: [],
        toolkits: [],
      }),
    ]).toEqual([true, false, false]);
  });

  test("refuses a reading that names no folder while it loads, or a refusal without its words", () => {
    expect([
      decodes({ kind: "loading" }),
      decodes({
        kind: "refused",
        plugins: [],
        from: "here",
        folder: "/mine",
        roles: [],
        toolkits: [],
        shipped: { roles: [], toolkits: [] },
      }),
      decodes({
        kind: "current",
        plugins: [],
        from: "here",
        refused: [],
        notes: [],
        folder: "/mine",
        roles: ["Not An Id"],
        toolkits: [],
      }),
    ]).toEqual([false, false, false]);
  });
});
