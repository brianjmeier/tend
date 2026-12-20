import "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  within,
} from "@testing-library/react";

import {
  Diff,
  linesOf,
  noteText,
  NotesContext,
  numberDiffLines,
  type Note,
  type Notes,
} from "./diff";

afterEach(cleanup);

const collecting = (answer: boolean) => {
  const collected: Note[] = [];
  const notes: Notes = {
    quote: null,
    collect: (note) => {
      if (answer) collected.push(note);
      return answer;
    },
  };
  return { notes, collected };
};

const drawn = (notes: Notes | null, file: string, diff: string) =>
  render(
    <NotesContext.Provider value={notes}>
      <Diff
        file={file}
        lines={linesOf({ kind: "numbered", path: file, diff })}
      />
    </NotesContext.Provider>,
  );

const DIFF = "@@ -10,3 +10,3 @@\n keep\n-old line\n+new line\n tail";

describe("the numbering rule", () => {
  test("an added line takes the new number, a removed line -old, context the new number, hunk and file lines none", () => {
    expect(
      numberDiffLines(`--- a/x.ts\n+++ b/x.ts\n${DIFF}`).map((line) => [
        line.tone,
        line.anchor,
      ]),
    ).toEqual([
      ["context", null],
      ["context", null],
      ["hunk", null],
      ["context", "10"],
      ["removed", "-11"],
      ["added", "11"],
      ["context", "12"],
    ]);
  });

  test("a diff ending in a newline draws no empty line after its last", () => {
    expect([
      numberDiffLines(`${DIFF}\n`).length,
      linesOf({ kind: "unnumbered", path: "a.ts", diff: "-a\n+b\n" }).map(
        (line) => line.text,
      ),
    ]).toEqual([5, ["-a", "+b"]]);
  });

  test("an unnumbered diff's lines have no anchor and are toned by their first mark, a line of old text starting with dashes still removed", () => {
    expect(
      linesOf({ kind: "unnumbered", path: "a.ts", diff: "--- x\n+y" }).map(
        (line) => [line.tone, line.anchor],
      ),
    ).toEqual([
      ["removed", null],
      ["added", null],
    ]);
  });

  test("a note reads file and anchor, a blank line, the quote, a blank line, the note trimmed", () => {
    expect(
      noteText({
        on: { kind: "line", file: "a.ts", anchor: "-11" },
        quote: "-old line",
        note: "  why?  ",
      }),
    ).toBe("a.ts:-11\n\n> -old line\n\nwhy?");
    expect(
      noteText({
        on: { kind: "line", file: "a.ts", anchor: null },
        quote: "+y",
        note: "ok",
      }),
    ).toBe("a.ts\n\n> +y\n\nok");
  });
});

describe("noting a line", () => {
  test("a line note is collected with its old-side anchor and exact quote", async () => {
    const { notes, collected } = collecting(true);
    const view = drawn(notes, "src/a.ts", DIFF);
    const line = view.getByRole("button", { name: "Annotate line -11" });
    fireEvent.click(line);
    const field = view.getByRole("textbox", { name: "Annotation" });
    expect(document.activeElement).toBe(field);
    expect(field.getAttribute("placeholder")).toBe("Note…");
    fireEvent.change(field, { target: { value: "why the old line?" } });
    await act(async () => {
      fireEvent.keyDown(field, { key: "Enter", metaKey: true });
    });
    expect(collected).toEqual([
      {
        on: { kind: "line", file: "src/a.ts", anchor: "-11" },
        quote: "-old line",
        note: "why the old line?",
      },
    ]);
    expect(view.queryByRole("textbox", { name: "Annotation" })).toBeNull();
  });

  test("Enter, Space or a click opens a note under the line, and a second press closes it; a hunk line is no press", () => {
    const view = drawn(collecting(true).notes, "a.ts", DIFF);
    expect(
      [...view.container.querySelectorAll("[data-diff-line]")].map((one) => [
        one.getAttribute("data-diff-line"),
        one.getAttribute("role"),
      ]),
    ).toEqual([
      ["hunk", null],
      ["context", "button"],
      ["removed", "button"],
      ["added", "button"],
      ["context", "button"],
    ]);
    const line = view.getByRole("button", { name: "Annotate line 11" });
    fireEvent.keyDown(line, { key: "Enter" });
    expect(view.getByRole("textbox", { name: "Annotation" })).toBeTruthy();
    fireEvent.keyDown(line, { key: " " });
    expect(view.queryByRole("textbox", { name: "Annotation" })).toBeNull();
    fireEvent.click(line);
    fireEvent.click(line);
    expect(view.queryByRole("textbox", { name: "Annotation" })).toBeNull();
  });

  test("empty notes cannot be collected and cancellation collects nothing", () => {
    const { notes, collected } = collecting(true);
    const view = drawn(notes, "a.ts", DIFF);
    fireEvent.click(view.getByRole("button", { name: "Annotate line 10" }));
    const add = view.getByRole("button", {
      name: "Add note",
    }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    fireEvent.change(view.getByRole("textbox", { name: "Annotation" }), {
      target: { value: "   " },
    });
    expect(add.disabled).toBe(true);
    fireEvent.keyDown(view.getByRole("textbox", { name: "Annotation" }), {
      key: "Enter",
      ctrlKey: true,
    });
    fireEvent.change(view.getByRole("textbox", { name: "Annotation" }), {
      target: { value: "a word" },
    });
    fireEvent.click(view.getByRole("button", { name: "Cancel" }));
    fireEvent.click(view.getByRole("button", { name: "Annotate line 10" }));
    fireEvent.keyDown(view.getByRole("textbox", { name: "Annotation" }), {
      key: "Escape",
    });
    expect([
      collected,
      view.queryByRole("textbox", { name: "Annotation" }),
    ]).toEqual([[], null]);
  });

  test("a refused collection retains its editable note", () => {
    const view = drawn(collecting(false).notes, "a.ts", DIFF);
    fireEvent.click(view.getByRole("button", { name: "Annotate line 12" }));
    fireEvent.change(view.getByRole("textbox", { name: "Annotation" }), {
      target: { value: "keep these words" },
    });
    fireEvent.click(view.getByRole("button", { name: "Add note" }));
    expect(view.getByRole("alert").textContent).toBe(
      "The note could not be added.",
    );
    expect(
      (view.getByRole("textbox", { name: "Annotation" }) as HTMLTextAreaElement)
        .value,
    ).toBe("keep these words");
  });

  test("unscoped diffs remain read-only and unnumbered anchors stay unknown", () => {
    const view = drawn(null, "a.ts", DIFF);
    expect(within(view.container).queryAllByRole("button")).toEqual([]);
    const unnumbered = render(
      <NotesContext.Provider value={collecting(true).notes}>
        <Diff
          file="b.ts"
          lines={linesOf({ kind: "unnumbered", path: "b.ts", diff: "-a\n+b" })}
        />
      </NotesContext.Provider>,
    );
    expect(
      unnumbered
        .getAllByRole("button")
        .map((button) => button.getAttribute("aria-label")),
    ).toEqual(["Annotate line 1", "Annotate line 2"]);
  });
});
