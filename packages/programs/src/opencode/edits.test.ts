import { describe, expect, test } from "bun:test";

import { following } from "./translate";

describe("a file edit's diff, from OpenCode", () => {
  test("OpenCode sends the new text with no old side, so its edit carries none", () => {
    const update = JSON.stringify({
      jsonrpc: "2.0",
      method: "session/update",
      params: {
        sessionId: "ses_1",
        update: {
          sessionUpdate: "tool_call_update",
          toolCallId: "call_w",
          status: "completed",
          content: [
            {
              type: "diff",
              path: "/work/app/note.txt",
              oldText: "",
              newText: "a note\n",
            },
          ],
        },
      },
    });
    expect(
      following()
        .heard(update)
        .filter((event) => event.kind === "tool-edits"),
    ).toEqual([]);
  });
});

describe("a file edit's diff, from OpenCode's edit and write", () => {
  const completed = (rawInput: object, metadata: object): string =>
    JSON.stringify({
      jsonrpc: "2.0",
      method: "session/update",
      params: {
        sessionId: "ses_1",
        update: {
          sessionUpdate: "tool_call_update",
          toolCallId: "call_e",
          status: "completed",
          rawInput,
          rawOutput: { output: "Edit applied successfully.", metadata },
        },
      },
    });

  test("an edit carries OpenCode's own diff, numbered by its hunk headers", () => {
    const diff =
      "Index: /work/a.ts\n===================================================================\n--- /work/a.ts\n+++ /work/a.ts\n@@ -1,1 +1,3 @@\n-let a = 1\n+let a = 2\n+let b = 3\n+let c = 4";
    const events = following().heard(
      completed(
        {
          filePath: "/work/a.ts",
          oldString: "let a = 1",
          newString: "let a = 2\nlet b = 3\nlet c = 4",
        },
        { diff },
      ),
    );
    expect(events.filter((event) => event.kind === "tool-edits")).toMatchObject(
      [{ edits: [{ kind: "numbered", path: "/work/a.ts", diff }] }],
    );
  });

  test("a write with no diff is its content as added lines", () => {
    const events = following().heard(
      completed({ filePath: "/work/n.txt", content: "one\ntwo" }, {}),
    );
    expect(events.filter((event) => event.kind === "tool-edits")).toMatchObject(
      [
        {
          edits: [
            { kind: "unnumbered", path: "/work/n.txt", diff: "+one\n+two" },
          ],
        },
      ],
    );
  });
});
