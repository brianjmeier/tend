import { describe, expect, test } from "bun:test";
import { NO_SIGNS } from "../spent";

import type { FileEdit } from "../../../protocol/src/index";
import { itemRef, type ProgramEvent } from "../index";
import { following } from "./translate";

const line = (frame: object): string => JSON.stringify(frame);

const editsIn = (
  events: readonly ProgramEvent[],
): readonly (readonly FileEdit[])[] =>
  events.flatMap((event) => (event.kind === "tool-edits" ? [event.edits] : []));

const PATH = "apps/daemon/src/host.ts";

const ARGS = {
  path: PATH,
  edits: [
    {
      oldText: "const token = mintToken()",
      newText: "const token = mintToken()\nrecordSpawn(token)",
    },
  ],
};

const DIFF =
  "@@ -475,2 +475,3 @@\n-const token = mintToken()\n+const token = mintToken()\n+recordSpawn(token)";

const started = (args: object): string =>
  line({
    type: "tool_execution_start",
    toolCallId: "call_fake_1",
    toolName: "edit",
    args,
  });

const ended = (result: object, isError: boolean): string =>
  line({
    type: "tool_execution_end",
    toolCallId: "call_fake_1",
    toolName: "edit",
    result,
    isError,
  });

describe("a file edit's diff, from Pi's edit", () => {
  test("Pi's edit carries the program's own diff when its result has one, numbered by its hunk headers", () => {
    const events = [
      started(ARGS),
      ended(
        {
          content: [{ type: "text", text: `Edited ${PATH}` }],
          details: { diff: DIFF, firstChangedLine: 477 },
        },
        false,
      ),
    ].flatMap(following(NO_SIGNS));
    expect(editsIn(events).at(-1)).toEqual([
      { kind: "numbered", path: PATH, diff: DIFF },
    ]);
    expect(
      events.findIndex(
        (event) =>
          event.kind === "tool-edits" && event.edits[0]?.kind === "numbered",
      ),
    ).toBeLessThan(events.findIndex((event) => event.kind === "item-closed"));
  });

  test("Pi's edit with no diff in its result is its old and new text as removed and added lines, unnumbered; one pair or a list of them", () => {
    const pairs = [
      started(ARGS),
      ended({ content: [{ type: "text", text: "Edited" }] }, false),
    ].flatMap(following(NO_SIGNS));
    expect(editsIn(pairs)).toEqual([
      [
        {
          kind: "unnumbered",
          path: PATH,
          diff: "-const token = mintToken()\n+const token = mintToken()\n+recordSpawn(token)",
        },
      ],
    ]);
    const one = [started({ path: PATH, oldText: "a", newText: "b" })].flatMap(
      following(NO_SIGNS),
    );
    expect(editsIn(one)).toEqual([
      [{ kind: "unnumbered", path: PATH, diff: "-a\n+b" }],
    ]);
  });

  test("Pi's edit that failed takes no diff from its result", () => {
    const events = [
      started(ARGS),
      ended(
        {
          content: [{ type: "text", text: "no match" }],
          details: { diff: DIFF },
        },
        true,
      ),
    ].flatMap(following(NO_SIGNS));
    expect(
      editsIn(events).some((edits) =>
        edits.some((edit) => edit.kind === "numbered"),
      ),
    ).toBe(false);
  });

  test("another Pi tool carries no edits", () => {
    expect(
      editsIn(
        [
          line({
            type: "tool_execution_start",
            toolCallId: "call_2",
            toolName: "bash",
            args: { command: "ls" },
          }),
        ].flatMap(following(NO_SIGNS)),
      ),
    ).toEqual([]);
  });

  test("Pi's write is its content as added lines", () => {
    const events = following(NO_SIGNS)(
      line({
        type: "tool_execution_start",
        toolCallId: "call_w",
        toolName: "write",
        args: { path: PATH, content: "a\nb" },
      }),
    );
    expect(editsIn(events)).toEqual([
      [{ kind: "unnumbered", path: PATH, diff: "+a\n+b" }],
    ]);
  });

  test("an edit's ref is its call's", () => {
    expect(
      following(NO_SIGNS)(started(ARGS)).find(
        (event) => event.kind === "tool-edits",
      ),
    ).toMatchObject({ item: itemRef("call_fake_1") });
  });
});
