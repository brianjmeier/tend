import {
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { linksByName } from "../../../../packages/protocol/src/index";
import { ScrollContext } from "../transcript/scroll";
import { FOCUS_RING, labelledPress } from "../kit/primitives";
import { Segmented } from "../kit/segmented";
import { useCanvasSeat } from "../descriptions/selection";
import { BranchPreview } from "./branch-preview";

import type { QuestionBranch } from "../../../../packages/view/src/asks";
import type {
  AskQuestionView,
  AskView,
} from "../../../../packages/view/src/index";
import { cx, Icon } from "../kit/icons";

import type { Answering } from "./answering";

type DrawQuestion = (question: AskQuestionView, at: number) => ReactNode;

export function Opens({
  id,
  words,
}: {
  readonly id: string;
  readonly words: string;
}) {
  return (
    <span
      id={id}
      className="flex items-center gap-1 text-meta font-medium text-accent-text"
    >
      <Icon name="fold" size={14} />
      {words}
    </span>
  );
}

type Diagram = {
  readonly roots: readonly QuestionBranch[];
  readonly answering: Answering;
  readonly edit: (at: number) => void;
};

type Line = {
  readonly id: string;
  readonly path: string;
  readonly live: boolean;
};

// The buttons and SVG have the same positioned ancestor. Layout coordinates
// stay in the board's units even when the canvas is zoomed.
const connection = (from: HTMLElement, to: HTMLElement): string => {
  const across =
    from.parentElement !== null &&
    window.getComputedStyle(from.parentElement).flexDirection === "row";
  if (!across && to.hasAttribute("data-indented")) {
    const x = from.offsetLeft + 9;
    const y = to.offsetTop + 18;
    const end = to.offsetLeft - 1;
    return `M${x} ${from.offsetTop + from.offsetHeight} V${y} H${end} m-4 -3 l4 3 -4 3`;
  }
  const start = across
    ? from.offsetLeft + from.offsetWidth
    : from.offsetTop + from.offsetHeight;
  const end = across ? to.offsetLeft : to.offsetTop;
  const center = (button: HTMLElement) =>
    across
      ? button.offsetTop + button.offsetHeight / 2
      : button.offsetLeft + button.offsetWidth / 2;
  const point = (along: number, cross: number) =>
    across ? `${along} ${cross}` : `${cross} ${along}`;
  const middle = (start + end) / 2;
  const a = center(from);
  const b = center(to);
  return [
    `M${point(start, a)} C${point(middle, a)} ${point(middle, b)} ${point(end - 2, b)}`,
    `M${point(end - 7, b - 4)} L${point(end - 2, b)} ${point(end - 7, b + 4)}`,
  ].join(" ");
};

function Connections({
  roots,
  mode,
}: Pick<Diagram, "roots"> & Pick<Answering, "mode">) {
  const drawing = useRef<SVGSVGElement>(null);
  const scroll = useContext(ScrollContext);
  const [lines, setLines] = useState<readonly Line[]>([]);
  useLayoutEffect(() => {
    const board = drawing.current?.parentElement;
    if (!board) return;
    const nodes = new Map(
      [...board.querySelectorAll<HTMLElement>("[data-map-node]")].map(
        (node) => [node.dataset.mapNode!, node] as const,
      ),
    );
    const measure = () => {
      const next: Line[] = [];
      for (const [id, node] of nodes) {
        const from = nodes.get(node.dataset.from ?? "");
        if (from)
          next.push({
            id,
            path: connection(from, node),
            live: node.dataset.path === "open",
          });
      }
      setLines(next);
    };
    measure();
    const sizes = scroll?.sizes(measure);
    sizes?.watch(board);
    nodes.forEach((node) => sizes?.watch(node));
    return () => sizes?.stop();
  }, [scroll, roots, mode]);
  return (
    <svg
      ref={drawing}
      data-connections=""
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 size-full overflow-visible"
      fill="none"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {lines.map(({ id, path, live }) => (
        <path
          key={id}
          d={path}
          className={live ? "stroke-accent" : "stroke-muted"}
          strokeDasharray={live ? undefined : "4 5"}
          opacity={live ? 1 : 0.65}
        />
      ))}
    </svg>
  );
}

// Use the full tree for breakpoints so a pick or a mode change never
// flips the direction of the graph. Deep maps use a single indented column.
type Layout = "small" | "wide" | "deep";
const layoutOf = (roots: readonly QuestionBranch[]): Layout => {
  let depth = 0;
  let leaves = 0;
  const walk = (node: QuestionBranch, level: number) => {
    depth = Math.max(depth, level);
    if (node.children.length === 0) leaves++;
    for (const child of node.children) walk(child, level + 1);
  };
  for (const root of roots) walk(root, 1);
  if (depth > 4) return "deep";
  return depth <= 3 && leaves <= 2 && roots.length === 1 ? "small" : "wide";
};

const descendants = (node: QuestionBranch): number =>
  node.children.reduce((sum, child) => sum + 1 + descendants(child), 0);

type BranchProps = Pick<Diagram, "answering" | "edit"> & {
  readonly layout: Layout;
  readonly inspect: (key: string) => void;
};

function Branch({
  node,
  depth,
  ...props
}: BranchProps & { readonly node: QuestionBranch; readonly depth: number }) {
  const { layout, answering, edit, inspect } = props;
  const { question, at, state, answer, consequence } = node;
  const { when, author, topic } = question;
  const open = state === "open";
  const selected = answering.editing === at;
  const review = answering.reviews[at];
  const hidden = !open && answering.mode === "compact" ? descendants(node) : 0;
  const small = layout === "small";
  const across = layout !== "deep";
  const title = linksByName(question.words);
  return (
    <div
      className={cx(
        "flex min-w-0 flex-col",
        small ? "items-center gap-6" : "gap-2",
        across &&
          "@min-[610px]/paths:flex-row @min-[610px]/paths:items-center @min-[610px]/paths:gap-6",
      )}
    >
      <button
        type="button"
        title={title}
        data-map-node={at}
        data-from={when === undefined ? undefined : when.question - 1}
        data-indented={!small ? "" : undefined}
        data-path={state}
        aria-pressed={open ? selected : undefined}
        aria-haspopup={open ? undefined : "dialog"}
        disabled={answering.held || answering.pressed !== null}
        onClick={() => (open ? edit(at) : inspect(question.key))}
        className={cx(
          "flex min-w-0 flex-none flex-col gap-1 rounded-press border p-2 text-left text-meta wrap-anywhere transition-colors enabled:cursor-pointer enabled:hover:border-accent",
          small
            ? depth === 0
              ? "w-[min(268px,calc(100cqw-32px))]"
              : "w-[min(180px,calc(50cqw-22px))]"
            : "w-full",
          small &&
            "@min-[610px]/paths:w-[min(214px,calc(33cqw-28px))] @min-[610px]/paths:p-2.5",
          layout === "wide" &&
            "@min-[610px]/paths:w-[min(190px,calc(25cqw-27px))]",
          selected
            ? "border-accent bg-surface text-ink ring-2 ring-accent/25"
            : open
              ? "border-line-strong bg-card text-ink"
              : "border-line bg-paper text-muted",
          FOCUS_RING,
        )}
      >
        <span className="flex w-full flex-wrap items-center gap-x-1.5 gap-y-1 font-medium">
          <span
            className={cx(
              "grid size-5 place-items-center rounded-full text-fact font-semibold tabular-nums",
              selected || answer !== null
                ? "bg-accent text-accent-foreground"
                : "bg-turn text-muted",
            )}
          >
            {at + 1}
          </span>
          {author && (
            <span className={open ? "text-accent-text" : "text-muted"}>
              {author}
            </span>
          )}
          {review && <span className="text-amber">Review</span>}
          {state === "excluded" && (
            <span className="ml-auto text-fact">Ruled out</span>
          )}
          {selected || state === "waiting" ? (
            <span className="ml-auto">
              <Icon name={selected ? "pencil" : "read"} size={13} />
            </span>
          ) : null}
        </span>
        {topic !== undefined && (
          <span className="text-ui font-semibold">{linksByName(topic)}</span>
        )}
        {when !== undefined && (
          <span
            className={open ? "sr-only" : "text-muted"}
          >{`If ${when.question} → ${when.option}`}</span>
        )}
        <span
          className={
            topic === undefined
              ? "font-medium"
              : small && open && answer === null
                ? "text-muted"
                : "sr-only"
          }
        >
          {title}
        </span>
        {answer !== null && (
          <span className="flex w-full flex-col gap-1 border-t border-line pt-1.5">
            <span className="flex min-w-0 items-start gap-1 font-semibold text-accent-text">
              <Icon name={review ? "clock" : "check"} size={15} />
              <span className="min-w-0">{answer}</span>
            </span>
            {consequence && (
              <span className="text-muted">{linksByName(consequence)}</span>
            )}
          </span>
        )}
        {hidden > 0 && (
          <span className="font-medium text-accent-text">{`Explore ${hidden} more`}</span>
        )}
        {!open && <span className="sr-only">Inspect branch</span>}
      </button>
      {hidden === 0 && node.children.length > 0 && (
        <div
          className={cx(
            "flex min-w-0",
            small ? "items-start gap-3" : "flex-col gap-2",
            !small && depth < 4 && "ml-4",
            across &&
              "@min-[610px]/paths:ml-0 @min-[610px]/paths:flex-col @min-[610px]/paths:items-start",
          )}
        >
          {node.children.map((child) => (
            <Branch
              key={child.question.key}
              {...props}
              node={child}
              depth={depth + 1}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function Paths({ roots, answering, edit }: Diagram) {
  const [inspected, inspect] = useState<string | null>(null);
  const layout = layoutOf(roots);
  // Resolve by key on each update. A peer may revise a question while it is open.
  const path: QuestionBranch[] = [];
  if (inspected !== null) {
    const find = (one: QuestionBranch): boolean => {
      if (one.question.key !== inspected && !one.children.some(find))
        return false;
      path.push(one);
      return true;
    };
    roots.some(find);
    path.reverse();
  }
  return (
    <>
      <div
        role="group"
        aria-label="Decision paths"
        className="@container/paths min-w-0 rounded-card border border-line bg-paper bg-[radial-gradient(var(--color-line)_1px,transparent_1px)] bg-size-[14px_14px]"
      >
        <div
          className={cx(
            "relative flex min-w-0 flex-col gap-4 p-3.5",
            layout !== "deep" && "@min-[610px]/paths:items-center",
          )}
        >
          <Connections roots={roots} mode={answering.mode} />
          {roots.map((node) => (
            <Branch
              key={node.question.key}
              node={node}
              layout={layout}
              answering={answering}
              edit={edit}
              inspect={inspect}
              depth={0}
            />
          ))}
        </div>
      </div>
      {path.length > 0 && (
        <BranchPreview path={path} close={() => inspect(null)} />
      )}
    </>
  );
}

type QuestionProps = {
  readonly view: AskView;
  readonly answering: Answering;
  readonly children: DrawQuestion;
};

function MapQuestions({
  view,
  answering,
  children,
  roots,
}: QuestionProps & Pick<Diagram, "roots">) {
  const { editing, left, next, reviews } = answering;
  const current = view.questions[editing]!;
  const review = reviews[editing];
  const pending = reviews.find((one) => one !== null);
  const editor = useRef<HTMLDivElement>(null);
  const move = useRef<string | true | null>(null);
  const scroll = useContext(ScrollContext);
  const seat = useCanvasSeat();
  const focusEditor = () => {
    const row = editor.current;
    if (!row) return;
    const button =
      row.querySelector<HTMLElement>(
        "[data-option][aria-checked=true]:not(:disabled)",
      ) ??
      row.querySelector<HTMLElement>("[data-option]:not(:disabled)") ??
      row.querySelector<HTMLElement>("[data-question]");
    button?.focus({ preventScroll: true });
    if (seat) seat.bring(row, button ?? undefined);
    else if (scroll) scroll.reveal(row, "nearest");
    else row.scrollIntoView?.({ block: "nearest" });
  };
  // Move only on an explicit press. Resizing, editing a note and switching
  // modes must not pull the person away from the branch they are reading.
  useLayoutEffect(() => {
    if (move.current !== null && move.current !== current.key) focusEditor();
    move.current = null;
  });
  const edit = (at: number) => {
    if (at === editing) return focusEditor();
    move.current = true;
    answering.edit(at);
  };
  return (
    <div
      role="group"
      aria-label="Question map"
      className="flex min-w-0 flex-col gap-2 border-t border-line pt-2"
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <Segmented
          label="Map view"
          value={answering.mode}
          onChange={answering.setMode}
          options={[
            { value: "compact", label: "Compact" },
            { value: "expanded", label: "Expanded" },
          ]}
        />
        <button
          type="button"
          className={labelledPress("ghost")}
          onClick={focusEditor}
        >
          Go to question {editing + 1} <Icon name="down" size={14} />
        </button>
      </div>
      <span className="text-meta font-medium text-muted wrap-anywhere">
        {answering.caption}
      </span>
      <Paths roots={roots} answering={answering} edit={edit} />
      <span role="status" className="sr-only">
        {left === 0
          ? "Ready to answer"
          : `Question ${next} needs ${reviews[next - 1] ? "review" : "an answer"}`}
      </span>
      <div ref={editor} className="flex min-w-0 flex-col gap-2">
        {pending && !review && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-ui text-amber">
            <span>Check an earlier answer before sending.</span>
            <button
              type="button"
              className={labelledPress("quiet")}
              onClick={() => edit(pending.at)}
            >
              Review question {pending.at + 1}
            </button>
          </div>
        )}
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 pt-1 text-meta text-muted">
          <span className="font-semibold text-accent-text">{`Question ${editing + 1}${current.author === undefined ? "" : " · " + current.author}`}</span>
          {current.sharing && (
            <span className="wrap-anywhere">{current.sharing}</span>
          )}
          {left > 0 && next !== editing + 1 && !pending && (
            <button
              type="button"
              className={cx(labelledPress("ghost"), "ml-auto touch:min-h-11")}
              onClick={() => edit(next - 1)}
            >
              Next question <Icon name="right" size={14} />
            </button>
          )}
        </div>
        {review && (
          <div
            role="group"
            aria-label="Review answer"
            className="flex min-w-0 flex-wrap items-center gap-2 rounded-press border border-line-strong bg-paper px-3 py-2"
          >
            <span className="min-w-0 flex-1 basis-48 text-ui text-ink wrap-anywhere">
              {review.restored &&
                "This branch is active again. Check your restored answer. "}
              {review.added && `${review.added} will now see this answer.`}
            </span>
            <button
              type="button"
              disabled={answering.held || answering.pressed !== null}
              className={labelledPress("quiet")}
              onClick={() => {
                move.current = true;
                answering.confirmAnswer(editing);
              }}
            >
              {review.added ? "Confirm sharing" : "Keep answer"}
            </button>
          </div>
        )}
        <div
          className="min-w-0"
          onClickCapture={(event) => {
            if (
              event.target instanceof Element &&
              event.target.closest("button")
            )
              move.current = current.key;
          }}
        >
          {children(current, editing)}
        </div>
      </div>
    </div>
  );
}

export function Questions(props: QuestionProps) {
  const roots = props.answering.branches;
  const questions =
    roots === null ? (
      props.view.questions.map(props.children)
    ) : (
      <MapQuestions {...props} roots={roots} />
    );
  return props.answering.localOnly ? (
    <>
      <p role="status" className="m-0 text-meta text-muted">
        These picks are only on this screen. Tend couldn’t save them.
      </p>
      {questions}
    </>
  ) : (
    questions
  );
}
