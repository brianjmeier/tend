import { describe, expect, test } from "bun:test";

import { TendyId } from "../../../../packages/protocol/src/index";
import type { Place } from "../shell/tabs";
import {
  loadStash,
  saveStash,
  stashDiscard,
  stashKey,
  stashRestore,
  stashToggle,
} from "./stash";

const placeOf = (kept: Map<string, string>, key: string): Place => ({
  read: () => kept.get(key) ?? null,
  write: (text) => void kept.set(key, text),
});

describe("the draft stash", () => {
  test("quoted replies survive storage alongside plain drafts with the same visible Markdown", () => {
    const place = placeOf(new Map(), "drafts");
    const text = "> Shelf plan:\n\nkeep this";
    const reply = { quotes: ["Shelf plan:"], reply: "keep this" };
    saveStash(place, [text, reply]);
    const saved = loadStash(place);
    expect(stashRestore("", saved, 0).draft).toBe(text);
    expect(stashRestore("", saved, 1).draft).toEqual(reply);
    expect(
      loadStash({
        read: () => '[{"quotes":[1],"reply":"wrong type"}]',
        write: () => {},
      }),
    ).toEqual([]);
  });

  test("⌘S parks the words; ⌘S on an empty composer pops the latest back", () => {
    expect(stashToggle("park me", ["older"])).toEqual({
      draft: "",
      stash: ["older", "park me"],
    });
    expect(stashToggle("  ", ["older", "newer"])).toEqual({
      draft: "newer",
      stash: ["older"],
    });
    expect(stashToggle("", [])).toEqual({ draft: "", stash: [] });
  });

  test("restoring a chip over a draft swaps rather than clobbers; discarding drops only that chip", () => {
    expect(stashRestore("", ["a", "b"], 0)).toEqual({
      draft: "a",
      stash: ["b"],
    });
    expect(stashRestore("typing", ["a", "b"], 1)).toEqual({
      draft: "b",
      stash: ["a", "typing"],
    });
    expect(stashRestore("typing", ["a"], 4)).toEqual({
      draft: "typing",
      stash: ["a"],
    });
    expect(stashDiscard(["a", "b", "c"], 1)).toEqual(["a", "c"]);
  });

  test("is kept per Tendy in its own place, and a place that holds nothing readable, or throws, reads as no stash", () => {
    const kept = new Map<string, string>();
    const moss = placeOf(kept, stashKey(TendyId.spelled("t-moss")));
    const fern = placeOf(kept, stashKey(TendyId.spelled("t-fern")));
    saveStash(moss, ["for Moss"]);
    expect([loadStash(moss), loadStash(fern)]).toEqual([["for Moss"], []]);
    expect(loadStash({ read: () => "not json", write: () => {} })).toEqual([]);
    expect(loadStash({ read: () => '["a", 3, "b"]', write: () => {} })).toEqual(
      ["a", "b"],
    );
    expect(
      loadStash({
        read: () => {
          throw new Error("storage is off");
        },
        write: () => {},
      }),
    ).toEqual([]);
    expect(() =>
      saveStash(
        {
          read: () => null,
          write: () => {
            throw new Error("storage is full");
          },
        },
        ["x"],
      ),
    ).not.toThrow();
  });
});
