import {
  type ReactNode,
  createContext,
  useContext,
  useEffect,
  useId,
  useMemo,
  useState,
} from "react";
import type { Call } from "../../../../packages/client/src/index";
import {
  readReview,
  type LockReview,
  type SaveAsked,
  type SaveReview,
  type SaveEdit,
} from "../../../../packages/protocol/src/index";
import { thrownWords } from "../../../../packages/world/src/index";
import { Icon } from "../kit/icons";
import { pressClass } from "../kit/primitives";
import { noticeOf, outcomeOf } from "../outcome";
import { Diff, NotesContext, type DiffLine } from "../transcript/diff";
import { useWords } from "../transcript/words-context";

export const SavingCalls = createContext<{
  readonly call: Call;
  readonly draw: (text: string) => ReactNode;
} | null>(null);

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

type Review = SaveReview | LockReview;

const delay = (ms: number) => (ms % 1000 === 0 ? ms / 1000 + "s" : ms + "ms");

function ListenerSource({
  listener,
}: {
  readonly listener: LockReview["listener"];
}) {
  return (
    <div className="min-w-0 divide-y divide-line rounded-press border border-line">
      {(["when", "then"] as const).map((field) => (
        <div className="p-3" key={field}>
          <p className="m-0 mb-1 text-meta font-semibold text-muted">
            {field === "when" ? "Check" : "Action"}
          </p>
          <pre
            className="m-0 whitespace-pre-wrap break-all font-mono text-fact text-ink"
            dir="ltr"
          >
            {listener[field].replace(/[\r\u202a-\u202e\u2066-\u2069]/g, (c) =>
              c === "\r" ? "\\r" : "\\u" + c.charCodeAt(0).toString(16),
            )}
          </pre>
        </div>
      ))}
    </div>
  );
}

function Explanation({
  review,
  draw,
}: {
  readonly review: Review;
  readonly draw: (text: string) => ReactNode;
}) {
  const { why, statements } = review.explanation;
  return (
    <div className="flex min-w-0 flex-col gap-3 [overflow-wrap:anywhere]">
      <p className="m-0 text-ui text-ink">{why}</p>
      <div data-save-explanation="" className="min-w-0">
        {draw(statements)}
      </div>
      {"listener" in review ? (
        <div className="flex flex-col gap-1 text-meta text-muted">
          <p className="m-0 font-semibold text-ink">
            All Builders in every garden · every {delay(review.listener.every)}
          </p>
          <p className="m-0">
            <code>{review.listener.id}</code> from {review.machine} will run on
            current and future Builders wherever listeners are on. Each Builder
            uses its own permissions. Drop keeps the local trial running.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-1 text-meta text-muted">
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
            <Icon name="machine" size={14} />
            {review.machine}
            <Icon name="right" size={14} />
            <span className="font-mono text-ink">{review.folder}</span>
          </div>
          <p className="m-0">
            Saving loads the code on your computer and syncs it to linked
            machines. Role assignments stay the same.
          </p>
        </div>
      )}
    </div>
  );
}

export function SaveCard({ request }: { readonly request: SaveAsked }) {
  const port = useContext(SavingCalls);
  const call = port?.call;
  const { notice } = useWords();
  const { ask, version } = request;
  const [review, setReview] = useState<Review | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState<"save" | "drop" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [finished, setFinished] = useState(false);
  const diffId = useId();

  // Fetch the immutable proposal as soon as its card opens. The diff is
  // calculated only if the person wants the source behind the explanation.
  useEffect(() => {
    if (!call) return;
    let live = true;
    const read = async () => {
      const result = outcomeOf(await call("code.review", { ask, version }));
      if (result.kind !== "answer") throw new Error(result.why);
      if (result.answer.kind !== "done")
        throw new Error(
          noticeOf(result.answer) ?? "Could not read this proposal.",
        );
      const decoded = readReview(result.answer.done.review);
      if (decoded.kind === "refused")
        throw new Error(
          "This draft needs an explanation. Ask the Builder to propose it again.",
        );
      if (live) setReview(decoded.value);
    };
    void read().catch((problem: unknown) => {
      if (live) setError(thrownWords(problem));
    });
    return () => {
      live = false;
    };
  }, [ask, version, call, retry]);
  if (!port || !call)
    return (
      <p className="text-meta text-muted">
        Open this board on your computer to review and save.
      </p>
    );
  if (finished) return <p className="text-meta text-muted">Decision sent</p>;

  const locking = review && "listener" in review;
  const decide = async (action: "save" | "drop") => {
    if (busy || (action === "save" && !review)) return;
    setBusy(action);
    try {
      const answer = await call("code.decide", {
        ask,
        version,
        approval: action === "save" ? review!.approval : null,
      });
      const why = noticeOf(answer);
      if (why !== null) throw new Error(why);
      setFinished(true);
      notice({
        tone: "info",
        words:
          action === "save"
            ? locking
              ? "Listener locked for all Builders."
              : "Saved and reloaded your Tend folder."
            : "Proposal dropped. Nothing changed.",
      });
    } catch (problem) {
      setExpanded(false);
      setReview(null);
      setError(thrownWords(problem));
    } finally {
      setBusy(null);
    }
  };
  if (!review && !error)
    return (
      <p role="status" className="m-0 text-meta text-muted">
        Checking the proposed changes…
      </p>
    );
  return (
    <div
      className="flex min-w-0 flex-1 basis-full flex-col gap-3"
      data-save-review=""
    >
      {review && <Explanation review={review} draw={port.draw} />}
      {error && (
        <p
          role="alert"
          className="m-0 text-meta text-red [overflow-wrap:anywhere]"
        >
          {error}
        </p>
      )}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-line pt-2.5">
        {review ? (
          <button
            type="button"
            className={pressClass("ghost")}
            aria-expanded={expanded}
            aria-controls={diffId}
            onClick={() => setExpanded((value) => !value)}
          >
            <Icon name={expanded ? "chevron_u" : "chevron_d"} size={14} />
            {"listener" in review ? (
              expanded ? (
                "Hide source"
              ) : (
                "Show source"
              )
            ) : (
              <>
                {expanded ? "Hide diff" : "Show diff"}
                <span className="text-meta text-muted">
                  {review.edits.length}{" "}
                  {review.edits.length === 1 ? "file" : "files"}
                </span>
              </>
            )}
          </button>
        ) : (
          <button
            type="button"
            className={pressClass("quiet")}
            disabled={!!busy}
            onClick={() => {
              setError(null);
              setRetry((n) => n + 1);
            }}
          >
            Retry
          </button>
        )}
        <div className="ml-auto flex min-w-0 flex-wrap justify-end gap-2">
          <button
            type="button"
            className={pressClass("quiet")}
            disabled={!!busy}
            onClick={() => void decide("drop")}
          >
            {busy === "drop" ? "Dropping…" : "Drop"}
          </button>
          {review && (
            <button
              type="button"
              className={pressClass("primary")}
              disabled={!!busy}
              onClick={() => void decide("save")}
            >
              <Icon name="check" size={15} />
              {busy === "save"
                ? "Saving…"
                : locking
                  ? "Lock for all Builders"
                  : "Approve and save"}
            </button>
          )}
        </div>
      </div>
      <div id={diffId} hidden={!expanded}>
        {expanded && review && (
          <div className="flex max-h-[41vh] min-w-0 flex-col gap-2 overflow-y-auto overscroll-contain [&>details]:shrink-0">
            {"listener" in review ? (
              <ListenerSource listener={review.listener} />
            ) : (
              review.edits.map((edit) => (
                <FileDiff key={edit.path} edit={edit} />
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
