import { describe, expect, test } from "bun:test";
import { NO_SIGNS } from "../spent";

import type { FileEdit } from "../../../protocol/src/index";
import type { ProgramEvent } from "../index";
import { FAKE_START, manualClock } from "../../../world/src/fake";
import { following } from "./translate";

const follow = () => following(NO_SIGNS, manualClock(FAKE_START));

const editsIn = (
  events: readonly ProgramEvent[],
): readonly (readonly FileEdit[])[] =>
  events.flatMap((event) => (event.kind === "tool-edits" ? [event.edits] : []));

const toolUse = (id: string, name: string, input: object): string =>
  JSON.stringify({
    type: "assistant",
    message: {
      id: `msg_${id}`,
      role: "assistant",
      content: [{ type: "tool_use", id, name, input }],
    },
    session_id: "c0ffee00-0000-4000-8000-000000000000",
    uuid: `u-${id}`,
  });

describe("a file edit's diff, from Claude Code's edit", () => {
  test("Claude Code's Edit and MultiEdit are their old and new strings as removed and added lines, unnumbered", () => {
    const edit = follow()(
      toolUse("toolu_1", "Edit", {
        file_path: "/work/a.ts",
        old_string: "let a = 1",
        new_string: "let a = 2",
      }),
    );
    expect(editsIn(edit)).toEqual([
      [
        {
          kind: "unnumbered",
          path: "/work/a.ts",
          diff: "-let a = 1\n+let a = 2",
        },
      ],
    ]);
    const multi = follow()(
      toolUse("toolu_2", "MultiEdit", {
        file_path: "/work/b.ts",
        edits: [
          { old_string: "x", new_string: "y" },
          { old_string: "", new_string: "z" },
        ],
      }),
    );
    expect(editsIn(multi)).toEqual([
      [{ kind: "unnumbered", path: "/work/b.ts", diff: "-x\n+y\n+z" }],
    ]);
    expect(
      editsIn(follow()(toolUse("toolu_3", "Bash", { command: "ls" }))),
    ).toEqual([]);
  });

  test("Claude Code's Write is its content as added lines", () => {
    expect(
      editsIn(
        follow()(
          toolUse("toolu_4", "Write", {
            file_path: "/work/c.ts",
            content: "a\nb",
          }),
        ),
      ),
    ).toEqual([[{ kind: "unnumbered", path: "/work/c.ts", diff: "+a\n+b" }]]);
  });
});
