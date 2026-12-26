import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  commentPlace,
  onWords,
  quotedWords,
  type CallId,
  type CommentAbout,
  type TendyId,
  type Thread,
} from "../../../../packages/protocol/src/index";
import type { Data } from "../../../../packages/view/src/index";
import { cx, Icon } from "../kit/icons";
import {
  COMMENT_FIELD,
  FOCUS_RING,
  Press,
  pressClass,
} from "../kit/primitives";
import { SearchBox } from "../kit/search-box";
import { focusKept, trapTabKey } from "../kit/use-overlay-focus";
import { Tip } from "../kit/tip";
import { heldIn, standsIn, type Draft } from "./book";
import { counted, SendTrouble } from "./composer";
import {
  isAboutTendy,
  isWaiting,
  procedureWords,
  waitsWords,
} from "../../../../packages/view/src/waiting";
import { Loader } from "../kit/loader";
import { usePresses } from "../descriptions/presses";
import { useScroll } from "../transcript/scroll";
import { BoxedContext, useCommenting } from "./context";
import type { BoardComments, Commented } from "./context";
import { useNamedCard, type CardFacts } from "./naming";
import { NumberChip, rowsOf, type Row, type State } from "./numbered";
import { CommentInput, SendComments, ThreadAction } from "./input";
import { unmarked } from "../../../../packages/protocol/src/markdown-blocks";
import { ThreadShown, timeOf, whoSaid } from "./thread";
import { glyphPressClass } from "../kit/glyph-press";
import { WAITS } from "../kit/waits";

export const DOCK_WIDTH = 352;

const toSendWords = (count: number): string =>
  `${counted(count, "comment")} to send`;

const sendWords = (count: number): string =>
  count === 0 ? "Send" : `Send ${count}`;

const repliesWord = (count: number): string =>
  count === 1 ? "1 reply" : `${count} replies`;

export type Held = {
  readonly back: ReadonlySet<string>;
  readonly hold: (draft: string, held: boolean) => void;
};

export const useHeldBack = (): Held => {
  const [back, setBack] = useState<ReadonlySet<string>>(new Set());
  return {
    back,
    hold: (draft, held) =>
      setBack(
        (was) =>
          new Set(
            held ? [...was, draft] : [...was].filter((one) => one !== draft),
          ),
      ),
  };
};

const askLeftWords = (facts: CardFacts, ask: CallId): string => {
  const kept = facts.ask(ask);
  if (kept === null) return "On an ask that is no longer kept";
  return kept.waiting
    ? `On the ask ${quotedWords(kept.question)}`
    : `On the ask ${quotedWords(kept.question)}, answered`;
};

const leftWords = (facts: CardFacts, about: CommentAbout): string => {
  if (about.kind === "board") return commentPlace(about, facts);
  if (about.kind === "ask") return askLeftWords(facts, about.ask);
  if (about.kind === "region")
    return `On ${facts.region(about.region)}, taken off the board`;
  if (about.kind === "page")
    return `On ${facts.page(about.page)}, no longer drawn`;
  return `On ${about.name}`;
};

const newWords = (count: number): string =>
  count === 1 ? "1 new reply" : `${count} new replies`;

const previewOf = (hand: Thread["from"], body: string): string =>
  hand.kind === "tendy" ? unmarked(body) : body;

function LastReply({
  thread,
  board,
}: {
  readonly thread: Thread;
  readonly board: BoardComments;
}) {
  const commenting = useCommenting();
  const last = thread.replies.at(-1);
  if (last === undefined) return null;
  const count = board.fresh(thread);
  return (
    <span className="mt-1 flex min-w-0 flex-col gap-1 rounded-press bg-surface px-2.5 py-2 text-meta">
      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-muted">
        <span data-panel-reply="" className="font-medium text-ink">
          {whoSaid(commenting, last.from)} replied
        </span>
        {count === 0 ? (
          repliesWord(thread.replies.length)
        ) : (
          <span
            data-panel-unread=""
            className="inline-flex items-center gap-1.5 font-medium text-ink"
          >
            <span
              aria-hidden="true"
              className={cx("size-2 rounded-full", WAITS.dot)}
            />
            {newWords(count)}
          </span>
        )}
      </span>
      <span className="line-clamp-2 text-ui text-ink [overflow-wrap:anywhere]">
        {previewOf(last.from, last.body)}
      </span>
    </span>
  );
}

function PinVisibility({ board }: { readonly board: BoardComments }) {
  const words = board.pins ? "Hide comment pins" : "Show comment pins";
  return (
    <Tip detail={null} keys={null} text={words}>
      <button
        type="button"
        aria-label={words}
        className={glyphPressClass("square")}
        onClick={() => board.showPins(!board.pins)}
      >
        <Icon name={board.pins ? "pin_off" : "pin"} size={16} />
      </button>
    </Tip>
  );
}

const ROW_PRESS = cx(
  "m-0 flex w-full min-w-0 cursor-pointer items-start gap-2.5 rounded-press border-0 bg-transparent p-2 text-left hover:bg-hover touch:min-h-11",
  FOCUS_RING,
);

const EMPTY_WORDS = "A comment needs words: write some, or remove the draft.";

const ON_BOARD_WORDS =
  "This draft is open beside its pin on the board: save or close it there first.";

function DraftField({
  number,
  body,
  onSave,
  onClose,
}: {
  readonly number: number;
  readonly body: string;
  readonly onSave: (words: string) => void;
  readonly onClose: () => void;
}) {
  const [words, setWords] = useState(body);
  const [empty, setEmpty] = useState(false);
  const typed = useRef({ words: body, left: false });
  typed.current.words = words;
  useEffect(
    () => () => {
      const last = typed.current;
      if (!last.left && last.words.trim() !== "" && last.words !== body)
        onSave(last.words);
    },
    [],
  );
  const leave = (then: () => void): void => {
    typed.current.left = true;
    then();
  };
  const save = (): void => {
    if (words.trim() === "") return setEmpty(true);
    leave(() => onSave(words));
  };
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-1.5">
      <span className="flex items-center gap-1">
        <CommentInput
          name="Save"
          glyph="check"
          busy={false}
          disabled={false}
          onPress={save}
        >
          <textarea
            ref={focusKept}
            aria-label={`Draft ${number}`}
            rows={2}
            value={words}
            className={COMMENT_FIELD}
            onChange={(event) => {
              setWords(event.target.value);
              setEmpty(false);
            }}
            onKeyDown={(event) => {
              if (event.key !== "Escape") return;
              event.preventDefault();
              event.stopPropagation();
              leave(onClose);
            }}
          />
        </CommentInput>
        <ThreadAction
          name="Cancel"
          glyph="x"
          busy={false}
          onPress={() => leave(onClose)}
        />
      </span>
      {empty ? (
        <span role="alert" className="text-meta text-red">
          {EMPTY_WORDS}
        </span>
      ) : null}
    </span>
  );
}

function DraftRow({
  row,
  data,
  held,
  board,
}: {
  readonly row: Row;
  readonly data: Data;
  readonly held: Held;
  readonly board: BoardComments;
}) {
  const { drafting, naming } = useCommenting();
  const namedCard = useNamedCard();
  const facts = namedCard(naming(row.tendy), row.tendy);
  const place = standsIn(data, row)
    ? commentPlace(row.about, facts)
    : leftWords(facts, row.about);
  const taken = board.inPanel === row.key;
  const elsewhere = board.onBoard.has(row.key);
  const editing = taken && !elsewhere;
  const edit = (): void => board.hold(row.key);
  return (
    <li data-panel-row={row.key} className="flex flex-col gap-1 px-2 py-3">
      <div data-panel-comment={row.key} className="flex items-start gap-2">
        <label
          data-panel-tick=""
          className="flex flex-none cursor-pointer justify-center pt-1 touch:size-11 touch:items-center touch:pt-0"
        >
          <input
            type="checkbox"
            aria-label={`Send draft ${row.number}`}
            className={cx(
              "m-0 size-4 cursor-pointer accent-accent touch:size-6",
              FOCUS_RING,
            )}
            checked={!held.back.has(row.key)}
            onChange={(event) => held.hold(row.key, !event.target.checked)}
          />
        </label>
        <span className="mt-0.5">
          <NumberChip number={row.number} state={row.state} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span
            data-panel-place=""
            className="text-fact text-muted [overflow-wrap:anywhere]"
          >
            {place}
          </span>
          {editing ? (
            <DraftField
              key={row.body}
              number={row.number}
              body={row.body}
              onSave={(words) => {
                drafting.reword(row.key, words);
                board.hold(null);
              }}
              onClose={() => board.hold(null)}
            />
          ) : (
            <button
              type="button"
              data-panel-words=""
              aria-label={`Edit the words of draft ${row.number}: ${row.body}`}
              className={cx(
                "m-0 cursor-text rounded-press border-0 bg-transparent p-0 text-left text-ui whitespace-pre-wrap text-ink hover:bg-hover [overflow-wrap:anywhere] touch:min-h-11",
                FOCUS_RING,
              )}
              onClick={edit}
            >
              {row.body}
            </button>
          )}
        </span>
        {editing ? null : (
          <span className="flex flex-none items-center">
            <Tip detail={null} keys={null} text={`Edit draft ${row.number}`}>
              <button
                type="button"
                aria-label={`Edit draft ${row.number}`}
                className={glyphPressClass("row")}
                onClick={edit}
              >
                <Icon name="pencil" size={12} />
              </button>
            </Tip>
            <Tip detail={null} keys={null} text={`Remove draft ${row.number}`}>
              <button
                type="button"
                aria-label={`Remove draft ${row.number}`}
                className={glyphPressClass("row")}
                onClick={() => drafting.remove(row.key)}
              >
                <Icon name="x" size={12} />
              </button>
            </Tip>
          </span>
        )}
      </div>
      {taken && elsewhere ? (
        <p role="status" className="m-0 pl-7 text-meta text-muted">
          {ON_BOARD_WORDS}
        </p>
      ) : null}
    </li>
  );
}

function ThreadRow({
  row,
  thread,
  place,
  board,
  open,
  onOpen,
}: {
  readonly row: Row;
  readonly thread: Thread;
  readonly place: string;
  readonly board: BoardComments;
  readonly open: boolean;
  readonly onOpen: (open: boolean) => void;
}) {
  const commenting = useCommenting();
  const who = whoSaid(commenting, thread.from);
  const rowRef = useRef<HTMLLIElement>(null);
  const scroll = useScroll();
  const saw = board.saw;
  const read = thread.replies.length;
  const previous = useRef(read);
  useLayoutEffect(() => {
    const actions = rowRef.current?.querySelector<HTMLElement>(
      "[data-reply-actions]",
    );
    const writing = actions?.contains(document.activeElement) === true;
    const sent = thread.replies.at(-1)?.from.kind === "person";
    if (open && read > previous.current && (writing || sent))
      actions?.scrollIntoView?.({ block: "nearest" });
    previous.current = read;
  }, [open, read]);
  useLayoutEffect(() => {
    if (open) rowRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [open]);
  useEffect(() => {
    const row = rowRef.current;
    if (!open || row === null || read === 0) return;
    const list = row.closest<HTMLElement>("[data-comment-list]");
    const last = [...row.querySelectorAll("[data-said-by]")].at(-1);
    if (list === null || last === undefined) return;
    return scroll.nearView(list, [last], 0, (entries) => {
      if (entries.some((entry) => entry.shown)) saw([thread]);
    });
  }, [open, read, saw, scroll]);
  const replies = read === 0 ? "" : ` · ${repliesWord(read)}`;
  return (
    <li
      ref={rowRef}
      data-panel-row={row.key}
      className={cx(
        "flex min-w-0 scroll-my-3 flex-col py-1",
        open && "rounded-card bg-card ring-1 ring-line",
      )}
    >
      <button
        type="button"
        data-panel-comment={row.key}
        aria-expanded={open}
        aria-label={`${open ? "Close" : "Open"} comment ${row.number}: ${who} · ${place}${replies}`}
        className={ROW_PRESS}
        onClick={() => onOpen(!open)}
      >
        <NumberChip number={row.number} state={row.state} />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-meta text-muted [overflow-wrap:anywhere]">
            <span data-panel-by="" className="font-medium text-ink">
              {open && read > 0 ? repliesWord(read) : who}
            </span>
            {open ? null : <span>{timeOf(commenting, thread.at)}</span>}
            {thread.resolved === null || open ? null : (
              <span className="ml-auto inline-flex items-center gap-1 font-medium text-accent-text">
                <Icon name="check" size={13} />
                Resolved
              </span>
            )}
          </span>
          <span
            data-panel-place=""
            className="text-meta text-muted [overflow-wrap:anywhere]"
          >
            {place}
          </span>
          {open ? null : (
            <span
              data-panel-words=""
              className="line-clamp-3 text-ui whitespace-pre-wrap text-ink [overflow-wrap:anywhere]"
            >
              {previewOf(thread.from, row.body)}
            </span>
          )}
          {open ? null : <LastReply thread={thread} board={board} />}
        </span>
        <span aria-hidden="true" className="mt-0.5 flex-none text-muted">
          <Icon name={open ? "chevron_u" : "chevron_d"} size={14} />
        </span>
      </button>
      {open ? (
        <div className="px-3 pb-1">
          <BoxedContext.Provider value={true}>
            <ThreadShown
              thread={thread}
              named={place}
              headed={false}
              changed={null}
            />
          </BoxedContext.Provider>
        </div>
      ) : null}
    </li>
  );
}

const goneWords = (facts: CardFacts, about: CommentAbout): string => {
  if (about.kind === "board") return commentPlace(about, facts);
  if (about.kind === "ask") return askLeftWords(facts, about.ask);
  if (about.kind === "region") return `On ${facts.region(about.region)}`;
  if (about.kind === "part") return `On ${about.name}`;
  const worded =
    about.on.kind === "element" ||
    (about.on.kind === "spot" && about.on.words !== "");
  return worded ? `On ${onWords(about.on)}` : `On ${facts.page(about.page)}`;
};

function PlacedRow({
  row,
  thread,
  board,
  gone,
  onOpen,
}: {
  readonly row: Row;
  readonly thread: Thread;
  readonly board: BoardComments;
  readonly gone: boolean;
  readonly onOpen: (key: string | null) => void;
}) {
  const { naming } = useCommenting();
  const namedCard = useNamedCard();
  const facts = namedCard(naming(row.tendy), row.tendy);
  const place = gone
    ? goneWords(facts, row.about)
    : commentPlace(row.about, facts);
  return (
    <ThreadRow
      row={row}
      thread={thread}
      place={place}
      board={board}
      open={board.inPanel === row.key}
      onOpen={(open) => onOpen(open ? row.key : null)}
    />
  );
}

type Clearing =
  | { readonly kind: "idle" }
  | { readonly kind: "going" }
  | { readonly kind: "refused"; readonly why: string };

function ClearResolved({ tendies }: { readonly tendies: readonly TendyId[] }) {
  const { ask } = usePresses();
  const commenting = useCommenting();
  const [clearing, setClearing] = useState<Clearing>({ kind: "idle" });
  const clear = (): void => {
    setClearing({ kind: "going" });
    void Promise.all(
      tendies.map((tendy) => ask({ kind: "clearComments", tendy })),
    ).then((answers) => {
      const refused = answers.flatMap((answer) =>
        answer.kind === "refused" ? [answer.why] : [],
      )[0];
      setClearing(
        refused === undefined
          ? { kind: "idle" }
          : { kind: "refused", why: refused },
      );
    });
  };
  const waits = tendies.flatMap((tendy) =>
    commenting.waiting
      .filter(
        (call) =>
          isWaiting(call) &&
          call.procedure === "comments.clear" &&
          isAboutTendy(call, tendy),
      )
      .map((call) => ({
        call,
        to: commenting.whoOf({ kind: "tendy", tendy }),
      })),
  );
  const going = clearing.kind === "going";
  return (
    <>
      <button
        type="button"
        aria-busy={going || undefined}
        disabled={going}
        className={cx(pressClass("ghost"), "ml-auto")}
        onClick={clear}
      >
        {going ? <Loader /> : <Icon name="trash" size={14} />}
        Clear resolved
      </button>
      <span className="flex w-full flex-col gap-1">
        {waits.map(({ call, to }) => (
          <span
            key={call.id}
            role="status"
            className="flex items-center gap-[6px] text-meta font-normal text-muted"
          >
            <span className="text-faint">
              <Icon name="clock" size={14} />
            </span>
            {`${waitsWords(procedureWords(call.procedure, to), call.machine)}.`}
          </span>
        ))}
        {clearing.kind === "refused" ? (
          <span className="flex flex-wrap items-center gap-2 font-normal">
            <span role="alert" className="min-w-0 text-meta text-red">
              {clearing.why}
            </span>
            <Press kind="quiet" icon="retry" onClick={clear}>
              Try again
            </Press>
          </span>
        ) : null}
      </span>
    </>
  );
}

function Group({
  title,
  count,
  head,
  children,
}: {
  readonly title: string;
  readonly count: number;
  readonly head: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <section aria-label={title} className="flex flex-col">
      <div className="flex flex-wrap items-center gap-x-1.5 px-2 pt-4 pb-2 text-meta font-medium text-muted">
        <h3 className="m-0 flex items-center gap-1.5 text-meta font-medium">
          {title}
          <span className="rounded-chip bg-chip px-1.5 text-meta text-muted tabular-nums">
            {count}
          </span>
        </h3>
        {head}
      </div>
      <ol className="m-0 flex list-none flex-col gap-1 p-0 [&>li+li]:border-t [&>li+li]:border-line">
        {children}
      </ol>
    </section>
  );
}

const namesOf = (names: readonly string[]): string =>
  names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

export const goingOf = (
  drafts: readonly Draft[],
  held: Held,
  busy: ReadonlySet<string>,
): readonly Draft[] =>
  drafts.filter((draft) => !held.back.has(draft.id) && !busy.has(draft.id));

const toWhom = (
  drafts: readonly Draft[],
  tendy: TendyId,
  whoOf: (tendy: TendyId) => string,
): string =>
  namesOf(
    [
      ...new Set(
        drafts.length === 0 ? [tendy] : drafts.map((draft) => draft.tendy),
      ),
    ].map(whoOf),
  );

export type Layout = "dock" | "sheet";

export function CommentPanel({
  side,
  layout,
  board,
  data,
  tendy,
  drafts,
  threads,
  entries,
  held,
  showResolved,
  onShowResolved,
  onBring,
  onClose,
}: {
  readonly side: "left" | "right";
  readonly layout: Layout;
  readonly board: BoardComments;
  readonly data: Data;
  readonly tendy: TendyId;
  readonly drafts: readonly Draft[];
  readonly threads: readonly Thread[];
  readonly entries: readonly Commented[];
  readonly held: Held;
  readonly showResolved: boolean;
  readonly onShowResolved: (on: boolean) => void;
  readonly onBring: (key: string) => void;
  readonly onClose: () => void;
}) {
  const commenting = useCommenting();
  const { drafting, whoOf, naming } = commenting;
  const namedCard = useNamedCard();
  const [query, setQuery] = useState("");
  const find = query.trim().toLowerCase();
  const searching = find !== "";
  const scroll = useScroll();
  const closeButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => focusKept(closeButton.current), []);
  const [list, setList] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (list === null) return;
    return scroll.resized(list, () => {
      const focused = list.ownerDocument.activeElement;
      if (focused instanceof HTMLElement && list.contains(focused)) {
        const actions = focused.closest<HTMLElement>("[data-reply-actions]");
        const target =
          actions !== null &&
          actions.offsetHeight <= list.clientHeight &&
          actions.offsetHeight > 0
            ? actions
            : focused;
        target.scrollIntoView?.({ block: "nearest" });
      }
    });
  }, [list, scroll]);
  const all = rowsOf(drafts, threads, entries);
  const byId = new Map<string, Thread>(
    threads.map((thread) => [thread.id, thread]),
  );
  const matches = (row: Row): boolean => {
    const thread = byId.get(row.key);
    const place = commentPlace(
      row.about,
      namedCard(naming(row.tendy), row.tendy),
    );
    const words = [
      place,
      String(row.number),
      previewOf(thread?.from ?? { kind: "person" }, row.body),
    ];
    if (thread !== undefined) {
      words.push(whoSaid(commenting, thread.from));
      for (const reply of thread.replies)
        words.push(
          whoSaid(commenting, reply.from),
          previewOf(reply.from, reply.body),
        );
    }
    return words.some((value) => value.toLowerCase().includes(find));
  };
  const rows = searching ? all.filter(matches) : all;
  useLayoutEffect(() => {
    if (board.inPanel === null) return;
    if (!all.some((row) => row.key === board.inPanel)) board.hold(null);
    else if (!rows.some((row) => row.key === board.inPanel)) setQuery("");
  }, [board.inPanel, threads, drafts]);
  const search = (value: string): void => {
    board.hold(null);
    setQuery(value);
  };
  const going = goingOf(drafts, held, heldIn(drafting.book));
  const backs = drafts.filter((draft) => held.back.has(draft.id)).length;
  const sending = [...drafting.book.sends.values()].some(
    (one) =>
      one.kind === "going" &&
      drafts.some((draft) => one.going.includes(draft.id)),
  );
  const stands = (row: Row): boolean =>
    row.state === "draft" || standsIn(data, row);
  const shown = (state: State) =>
    rows.filter((row) => row.state === state && stands(row));
  const opened = (key: string | null): void => {
    board.hold(key);
    if (key !== null) onBring(key);
  };
  const threadRow = (row: Row, gone: boolean) => {
    const thread = byId.get(row.key);
    return thread === undefined ? null : (
      <PlacedRow
        key={row.key}
        row={row}
        thread={thread}
        board={board}
        gone={gone}
        onOpen={opened}
      />
    );
  };
  const listOf = (state: State) =>
    shown(state).map((row) =>
      row.state === "draft" ? (
        <DraftRow
          key={row.key}
          row={row}
          data={data}
          held={held}
          board={board}
        />
      ) : (
        threadRow(row, false)
      ),
    );
  const resolved = all.filter((row) => row.state === "resolved").length;
  const onlyResolved = resolved > 0 && resolved === all.length;
  const showingResolved = showResolved || searching;
  const currentResolved = threads.some(
    (one) => one.id === board.inPanel && one.resolved !== null,
  );
  const unreadResolved = threads.some(
    (one) => one.resolved !== null && board.unread(one),
  );
  useLayoutEffect(() => {
    if (currentResolved || unreadResolved || onlyResolved) onShowResolved(true);
  }, [currentResolved, unreadResolved, onlyResolved, onShowResolved]);
  const resolvedLabel = showResolved
    ? "Hide resolved"
    : `Show ${resolved} resolved`;
  const jump = useRef(false);
  useLayoutEffect(() => {
    if (showResolved && jump.current)
      list
        ?.querySelector('[aria-label="Resolved"]')
        ?.scrollIntoView?.({ block: "start" });
    jump.current = false;
  }, [showResolved, list]);
  const reveal = (): void => {
    jump.current = !showResolved;
    if (showResolved && currentResolved) board.hold(null);
    onShowResolved(!showResolved);
  };
  const gone = rows.flatMap((row) => {
    const thread = byId.get(row.key);
    return thread === undefined ||
      stands(row) ||
      (row.state === "resolved" && !showingResolved)
      ? []
      : [{ row, thread }];
  });
  const count =
    going.length === 0 && drafts.length > 0
      ? "Every draft held back"
      : `${toSendWords(going.length)}${backs === 0 ? "" : ` · ${backs} held back`}`;
  const tendies = [...new Set(drafts.map((draft) => draft.tendy))];
  return (
    <aside
      aria-label="Board comments"
      data-comment-panel={layout}
      data-comment-side={side}
      className={cx(
        "pointer-events-auto flex min-h-0 min-w-0 flex-none flex-col overflow-hidden bg-paper text-ink select-text",
        layout === "sheet"
          ? "floating-quiet absolute inset-x-0 bottom-0 h-[85%] rounded-t-card border-t border-line pb-[var(--safe-area-inset-bottom)] keyboard:h-full keyboard:rounded-none"
          : "relative border-line data-[comment-side=left]:order-first data-[comment-side=left]:border-r data-[comment-side=right]:border-l",
      )}
      style={
        layout === "dock" ? { width: DOCK_WIDTH, contain: "size" } : undefined
      }
      onKeyDown={(event) => {
        if (layout === "sheet") trapTabKey(event, event.currentTarget);
        if (event.key !== "Escape" || event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
    >
      <div className="flex flex-none items-center gap-1 border-b border-line px-3 py-2.5 touch:gap-0 touch:py-1.5">
        <h2 className="m-0 flex-1 text-ui font-semibold">Comments</h2>
        {resolved === 0 || searching ? null : (
          <Tip detail={null} keys={null} text={resolvedLabel}>
            <button
              type="button"
              aria-label={resolvedLabel}
              aria-pressed={showResolved}
              className={cx(
                "inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-press border-0 bg-transparent px-1.5 text-meta font-medium text-muted hover:bg-hover aria-pressed:bg-selected aria-pressed:text-ink touch:min-h-11",
                FOCUS_RING,
              )}
              onClick={reveal}
            >
              <Icon name="check" size={14} />
              Resolved
              <span className="tabular-nums">{resolved}</span>
            </button>
          </Tip>
        )}
        <PinVisibility board={board} />
        <Tip detail={null} keys={null} text="Close comments">
          <button
            ref={closeButton}
            type="button"
            aria-label="Close comments"
            className={glyphPressClass("row")}
            onClick={onClose}
          >
            <Icon name="x" size={14} />
          </button>
        </Tip>
      </div>
      {all.length < 2 && query === "" ? null : (
        <div className="flex flex-none items-center gap-1 px-3 pt-3 pb-2">
          <SearchBox
            label="Search comments"
            placeholder="Search comments and replies"
            width="min-w-0 flex-1 bg-card"
            value={query}
            onChange={search}
            onKeyDown={(event) => {
              if (event.key !== "Escape" || query === "") return;
              event.preventDefault();
              search("");
            }}
          />
          {query === "" ? null : (
            <Tip detail={null} keys="Esc" text="Clear search">
              <button
                type="button"
                aria-label="Clear search"
                className={glyphPressClass("row")}
                onClick={() => search("")}
              >
                <Icon name="x" size={14} />
              </button>
            </Tip>
          )}
        </div>
      )}
      <div
        data-comment-list=""
        ref={setList}
        className="h-0 min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-3"
      >
        {searching && rows.length === 0 ? (
          <p role="status" className="m-0 p-3 text-ui text-muted">
            No matching comments
          </p>
        ) : null}
        {all.length === 0 ? (
          <p className="m-0 p-3 text-ui text-muted">
            Select words or press anywhere on the board in comment mode. Drafts
            stay yours until you send them.
          </p>
        ) : null}
        {shown("draft").length > 0 ? (
          <Group title="Drafts" count={shown("draft").length} head={null}>
            {listOf("draft")}
          </Group>
        ) : null}
        {shown("sent").length > 0 ? (
          <Group title="Open" count={shown("sent").length} head={null}>
            {listOf("sent")}
          </Group>
        ) : null}
        {shown("resolved").length > 0 && showingResolved ? (
          <Group
            title="Resolved"
            count={shown("resolved").length}
            head={
              searching ? null : (
                <ClearResolved
                  tendies={[
                    ...new Set(shown("resolved").map((row) => row.tendy)),
                  ]}
                />
              )
            }
          >
            {listOf("resolved")}
          </Group>
        ) : null}
        {gone.length > 0 ? (
          <Group title="No longer on the board" count={gone.length} head={null}>
            {gone.map(({ row }) => threadRow(row, true))}
          </Group>
        ) : null}
      </div>
      {searching || (drafts.length === 0 && !sending) ? null : (
        <div className="flex flex-none flex-col gap-2 border-t border-line px-3 py-2">
          <span
            data-panel-to=""
            className="flex items-center gap-1.5 text-meta text-muted [overflow-wrap:anywhere]"
          >
            <Icon name="send" size={12} />
            {`To ${toWhom(going, tendy, (one) => whoOf({ kind: "tendy", tendy: one }))}`}
          </span>
          <div className="flex items-center justify-between gap-2">
            <span className="text-fact text-muted">{count}</span>
            <SendComments
              name={sendWords(going.length)}
              tip={null}
              compact={false}
              busy={sending}
              disabled={!canSend(board, going)}
              onPress={() => drafting.sendThese(going.map((draft) => draft.id))}
            />
          </div>
          {tendies.map((one) => (
            <SendTrouble key={one} tendy={one} />
          ))}
        </div>
      )}
    </aside>
  );
}

const canSend = (board: BoardComments, going: readonly Draft[]): boolean =>
  going.length > 0 &&
  going.every(
    (draft) => board.inPanel !== draft.id && !board.onBoard.has(draft.id),
  );

const barWords = (going: number, to: string, fresh: number): string =>
  [
    "Comments",
    ...(going === 0 ? [] : [`${going} to send to ${to}`]),
    ...(fresh === 0 ? [] : [newWords(fresh)]),
  ].join(" · ");

export function CommentBar({
  width,
  board,
  tendy,
  drafts,
  held,
  fresh,
  onList,
}: {
  readonly width: number;
  readonly board: BoardComments;
  readonly tendy: TendyId;
  readonly drafts: readonly Draft[];
  readonly held: Held;
  readonly fresh: number;
  readonly onList: () => void;
}) {
  const { drafting, whoOf } = useCommenting();
  const going = goingOf(drafts, held, heldIn(drafting.book));
  const sending = [...drafting.book.sends.values()].some(
    (one) =>
      one.kind === "going" &&
      drafts.some((draft) => one.going.includes(draft.id)),
  );
  const to = toWhom(going, tendy, (one) =>
    whoOf({ kind: "tendy", tendy: one }),
  );
  const label = barWords(going.length, to, fresh);
  const withSend = fresh > 0 ? 862 : 712;
  const compact = width < (going.length > 0 ? withSend : 680);
  return (
    <div data-canvas-send="" className="contents">
      <div className="pointer-events-none absolute bottom-full left-0 mb-2 flex w-max max-w-[min(26rem,80vw)] flex-col gap-1 empty:hidden">
        {[...new Set(drafts.map((draft) => draft.tendy))].map((one) => (
          <SendTrouble key={one} tendy={one} />
        ))}
      </div>
      <div data-comment-bar="" className="flex min-w-0 items-center gap-0.5">
        {width < 300 ? null : (
          <span
            aria-hidden="true"
            className="mx-1 h-4 w-px flex-none bg-line"
          />
        )}
        <Tip detail={null} keys={null} text={label}>
          <button
            type="button"
            aria-label={label}
            className={cx(
              "relative m-0 inline-flex min-h-8 min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-press border-0 bg-transparent text-ui text-ink hover:bg-hover touch:min-h-11",
              compact ? "size-8 flex-none touch:size-11" : "px-2",
              FOCUS_RING,
            )}
            onClick={onList}
          >
            <Icon name="list" size={16} />
            {fresh > 0 ? (
              <span
                aria-hidden="true"
                data-count={fresh}
                className={
                  compact
                    ? cx(
                        "absolute top-0 right-0 min-w-4 rounded-full px-1 text-center text-fact leading-4 font-semibold tabular-nums after:content-[attr(data-count)]",
                        WAITS.count,
                      )
                    : cx("size-2 flex-none rounded-full", WAITS.dot)
                }
              />
            ) : null}
            <span
              className={
                compact ? "sr-only" : "min-w-0 [overflow-wrap:anywhere]"
              }
            >
              {label}
            </span>
          </button>
        </Tip>
        {width < 520 ? null : <PinVisibility board={board} />}
        {going.length === 0 && !sending ? null : (
          <SendComments
            name="Send"
            tip={`${sendWords(going.length)} to ${to}`}
            compact={compact}
            busy={sending}
            disabled={!canSend(board, going)}
            onPress={() => drafting.sendThese(going.map((draft) => draft.id))}
          />
        )}
      </div>
    </div>
  );
}
