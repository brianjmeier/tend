import { createContext, useContext, useMemo, useState } from "react";
import type { Call } from "../../../../packages/client/src/index";
import {
  decodeWith,
  saveReview,
  type SaveAsked,
  type SaveReview,
  type SaveEdit,
} from "../../../../packages/protocol/src/index";
import { thrownWords } from "../../../../packages/world/src/index";
import { pressClass } from "../kit/primitives";
import { noticeOf, outcomeOf } from "../outcome";
import { Diff, NotesContext, type DiffLine } from "../transcript/diff";
import { useWords } from "../transcript/words-context";

export const SavingCalls = createContext<Call | null>(null);

const linesOf = (value: string) => value.match(/[^\n]*\n|[^\n]+$/g) ?? [];

// Trim the common edges first. Bound the LCS table for large rewrites,
// showing the whole replaced range if the table would be too large.
export const editLines = (edit: SaveEdit): DiffLine[] => {
  const a = linesOf(edit.before ?? ""),
    b = linesOf(edit.after);
  const out: DiffLine[] = [];
  const add = (tone: DiffLine["tone"], prefix: string, line: string) => {
    const display = line
      .replace(/\n$/, "")
      .replace(/[\r\u202a-\u202e\u2066-\u2069]/g, (c) =>
        c === "\r" ? "\\r" : "\\u" + c.charCodeAt(0).toString(16),
      );
    out.push({ tone, text: prefix + " " + display, anchor: null });
    if (!line.endsWith("\n"))
      out.push({
        tone: "hunk",
        text: "No newline at end of file",
        anchor: null,
      });
  };
  let start = 0,
    endA = a.length,
    endB = b.length;
  while (start < endA && start < endB && a[start] === b[start]) start++;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const from = Math.max(0, start - 3),
    tail = Math.min(3, a.length - endA);
  const m = endA - start,
    n = endB - start;
  out.push({
    tone: "hunk",
    text: `@@ -${a.length === 0 ? 0 : from + 1},${endA - from + tail} +${b.length === 0 ? 0 : from + 1},${endB - from + tail} @@`,
    anchor: null,
  });
  for (let i = from; i < start; i++) add("context", " ", a[i]!);
  const width = n + 1;
  const matrix =
    m > 0 && n > 0 && m * n <= 1000000
      ? new Uint32Array((m + 1) * width)
      : null;
  if (matrix) {
    for (let i = m - 1; i >= 0; i--)
      for (let j = n - 1; j >= 0; j--) {
        const at = i * width + j;
        matrix[at] =
          a[start + i] === b[start + j]
            ? 1 + matrix[at + width + 1]!
            : Math.max(matrix[at + width]!, matrix[at + 1]!);
      }
  }
  let i = 0,
    j = 0;
  while (i < m || j < n) {
    const at = i * width + j;
    if (i < m && j < n && a[start + i] === b[start + j]) {
      add("context", " ", a[start + i++]!);
      j++;
    } else if (
      i < m &&
      (j === n || matrix === null || matrix[at + width]! >= matrix[at + 1]!)
    )
      add("removed", "-", a[start + i++]!);
    else add("added", "+", b[start + j++]!);
  }
  for (let k = 0; k < tail; k++) add("context", " ", a[endA + k]!);
  return out;
};

function FileDiff({ edit }: { readonly edit: SaveEdit }) {
  const lines = useMemo(() => editLines(edit), [edit]);
  const count = (tone: DiffLine["tone"]) =>
    lines.filter((l) => l.tone === tone).length;
  return (
    <details
      open
      className="min-w-0 overflow-hidden rounded-press border border-line"
    >
      <summary className="cursor-pointer bg-control px-2 py-1.5 font-mono text-fact [overflow-wrap:anywhere]">
        {edit.path} <span className="text-green">+{count("added")}</span>{" "}
        <span className="text-red">−{count("removed")}</span>
        {edit.before === null ? " · New" : ""}
      </summary>
      <NotesContext.Provider value={null}>
        <Diff file={edit.path} lines={lines} />
      </NotesContext.Provider>
    </details>
  );
}

export function SaveCard({ request }: { readonly request: SaveAsked }) {
  const call = useContext(SavingCalls);
  const { notice } = useWords();
  const [review, setReview] = useState<SaveReview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [finished, setFinished] = useState(false);
  if (!call)
    return (
      <p className="text-meta text-muted">
        Open this board on your computer to review and save.
      </p>
    );
  if (finished) return <p className="text-meta text-muted">Decision sent</p>;
  const run = async (action: "review" | "save" | "drop") => {
    if (busy || !call) return;
    setBusy(true);
    setError(null);
    try {
      const answer =
        action === "review"
          ? await call("code.review", request)
          : await call("code.decide", {
              ...request,
              approval: action === "save" ? review!.approval : null,
            });
      const result = outcomeOf(answer);
      if (result.kind !== "answer" || result.answer.kind !== "done")
        throw new Error(noticeOf(answer) ?? "Could not read this proposal.");
      if (action === "review") {
        const read = decodeWith(saveReview, result.answer.done.review);
        if (read.kind === "refused") throw new Error(read.why);
        setReview(read.value);
      } else {
        setFinished(true);
        notice({
          tone: "info",
          words:
            action === "save"
              ? "Saved and reloaded your Tend folder."
              : "Draft dropped. No files changed.",
        });
      }
    } catch (problem) {
      setReview(null);
      setError(thrownWords(problem));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="min-w-0 flex-1 basis-full" data-save-review="">
      {review && (
        <>
          <div className="mb-2 text-meta text-muted [overflow-wrap:anywhere]">
            From {review.machine} · {review.edits.length}{" "}
            {review.edits.length === 1 ? "file" : "files"}
            <br />
            Save to <span className="font-mono text-ink">{review.folder}</span>
          </div>
          <div className="flex max-h-[41vh] min-w-0 flex-col gap-2 overflow-y-auto overscroll-contain [&>details]:shrink-0">
            {review.edits.map((edit) => (
              <FileDiff key={edit.path} edit={edit} />
            ))}
          </div>
          <p className="my-2 text-meta text-muted">
            Saving loads this code on your computer and syncs it to linked
            machines. Role assignments stay the same.
          </p>
        </>
      )}
      {error && (
        <p role="alert" className="my-2 text-meta text-red">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={pressClass("primary")}
          disabled={busy}
          onClick={() => void run(review ? "save" : "review")}
        >
          {busy ? "Working…" : review ? "Approve and save" : "Review diff"}
        </button>
        <button
          type="button"
          className={pressClass("quiet")}
          disabled={busy}
          onClick={() => void run("drop")}
        >
          Drop
        </button>
      </div>
    </div>
  );
}
