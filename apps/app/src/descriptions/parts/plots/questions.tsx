import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  distinctMaps,
  mapKeyOf,
} from "../../../../../../packages/view/src/asks";
import { createPortal } from "react-dom";

import {
  countedCalls,
  SHARED_CALLS,
} from "../../../../../../packages/protocol/src/index";
import {
  tallyOf,
  type Act,
  type AskView,
} from "../../../../../../packages/view/src/index";
import {
  ANSWER_FOCUS,
  answersHere,
  useSheeted,
} from "../../../asks/answer-sheet";
import { CallCard } from "../../../asks/call-card";
import { Sprite } from "../../../face/sprite";
import { cx } from "../../../kit/icons";
import { FOCUS_RING } from "../../../kit/primitives";
import { Segmented } from "../../../kit/segmented";
import { useCover } from "../../../kit/use-overlay-focus";
import { useSheetBack } from "../../../screen/back";
import { useOnPhone } from "../../../screen/on-screen";
import { askIn, type Live } from "../../live";
import type { Grown } from "../plot/plot";
import { linksByName } from "../../../../../../packages/protocol/src/index";

type Shows = "questions" | "tendies";

const WORDS = {
  show: "Show",
  tendies: "Tendies",
  draft: "Draft",
  in: "in",
} as const;

const waitingIn = (live: Live, grown: readonly Grown[]): readonly AskView[] =>
  grown
    .filter((one) => one.sleep.kind === "awake")
    .flatMap((one) =>
      one.needs.flatMap((need) =>
        need.on === "you" ? (askIn(live, need.key) ?? []) : [],
      ),
    );

function Asked({
  view,
  under,
  draft,
  current,
  locked,
  onOpen,
}: {
  readonly view: AskView;
  readonly under: string | null;
  readonly draft: boolean;
  readonly current: boolean;
  readonly locked: boolean;
  readonly onOpen: () => void;
}) {
  const onPhone = useOnPhone();
  return (
    <li className="min-w-0">
      <button
        type="button"
        data-asked={view.key}
        data-stop=""
        data-need="you"
        data-need-from={view.who.id}
        aria-current={current || undefined}
        disabled={locked && !current}
        className={cx(
          "flex min-h-11 w-full min-w-0 cursor-pointer items-start gap-3 rounded-card border p-3 text-left disabled:cursor-default disabled:opacity-60",
          current
            ? "border-accent bg-accent-wash"
            : "border-line bg-card hover:bg-hover",
          FOCUS_RING,
        )}
        onClick={onOpen}
      >
        <Sprite
          palette={view.who.palette}
          size="mini"
          pose="attentive"
          ahead={null}
        />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-baseline gap-2">
            <span className="min-w-0 flex-1 text-ui text-ink wrap-break-word">
              <span className="font-semibold wrap-anywhere">
                {view.who.name}
              </span>
              {under === null ? null : (
                <span className="text-ui font-medium text-ink">{` ${WORDS.in} ${under}`}</span>
              )}
            </span>
            <span className="flex-none tabular-nums text-meta text-muted">
              {view.at}
            </span>
          </span>
          <span
            data-preview={onPhone ? "" : undefined}
            className={cx(
              "min-w-0 text-ui text-ink wrap-anywhere",
              onPhone && "line-clamp-2",
            )}
          >
            {draft ? (
              <span className="mr-2 font-medium text-muted">
                {WORDS.draft}{" "}
              </span>
            ) : null}
            {linksByName(view.title)}
          </span>
        </span>
      </button>
    </li>
  );
}

function Beside({
  list,
  children,
  onClose,
}: {
  readonly list: ReactNode;
  readonly children: ReactNode;
  readonly onClose: () => void;
}) {
  const cover = useCover(ANSWER_FOCUS, onClose);
  useSheetBack(onClose);
  return createPortal(
    <div
      ref={cover.ref}
      role="dialog"
      aria-modal="true"
      aria-label={SHARED_CALLS.title}
      data-question-layer=""
      onKeyDown={cover.onKeyDown}
      className="fixed inset-x-0 top-0 z-[var(--z-dialog)] grid h-[var(--screen-height,100dvh)] grid-cols-[minmax(0,2fr)_minmax(0,3fr)] bg-surface pt-[var(--safe-area-inset-top,0px)] pr-[var(--safe-area-inset-right,0px)] pl-[var(--safe-area-inset-left,0px)] text-ink"
    >
      <div className="min-h-0 min-w-0 overflow-y-auto overscroll-contain border-r border-line p-4 pb-[max(var(--safe-area-inset-bottom,0px),16px)]">
        {list}
      </div>
      <aside
        data-question-panel=""
        className="grid min-h-0 min-w-0 grid-rows-[minmax(0,1fr)] bg-card"
      >
        {children}
      </aside>
    </div>,
    document.body,
  );
}

export function QuestionsFirst({
  live,
  grown,
  roster,
}: {
  readonly live: Live;
  readonly grown: readonly Grown[];
  readonly roster: ReactNode;
}) {
  const asks = distinctMaps(waitingIn(live, grown), mapKeyOf);
  const [shows, setShows] = useState<Shows>(() =>
    asks.length === 0 ? "tendies" : "questions",
  );
  const { sheet, locked, wide, drafted, answer, drawsIt } = useSheeted();
  const { opened, show, close } = sheet;
  const board = useRef<HTMLDivElement | null>(null);
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (opened !== null || last.current === null) return;
    const rows = [
      ...(board.current?.querySelectorAll<HTMLButtonElement>("[data-asked]") ??
        []),
    ];
    const back =
      rows.find((row) => row.getAttribute("data-asked") === last.current) ??
      rows[0];
    back?.focus();
  }, [opened]);
  const drawsHere = shows === "questions" && wide;
  useLayoutEffect(
    () => (drawsHere ? drawsIt() : undefined),
    [drawsHere, drawsIt],
  );
  if (asks.length === 0 && shows === "questions") setShows("tendies");
  const openOf = (view: AskView) => () => {
    last.current = view.key;
    if (answersHere(live.data, view)) return show(view, "");
    close();
    void live.act(view.open);
  };
  const lookOf = (view: AskView) => (act: Act) => {
    last.current = view.key;
    close();
    return live.act(act);
  };
  const listed = (
    <ul
      aria-label={SHARED_CALLS.title}
      className="m-0 flex min-w-0 list-none flex-col gap-2 p-0"
    >
      {asks.map((view) =>
        view.wants.kind === "look" ? (
          <li
            key={view.key}
            className="min-w-0 rounded-card border border-line bg-card px-3 py-2"
          >
            <CallCard
              call={view}
              onAct={lookOf(view)}
              opens={view.who.id !== live.here}
              rows={null}
            />
          </li>
        ) : (
          <Asked
            key={view.key}
            view={view}
            under={
              grown.some((one) => one.tendy.id === view.who.id)
                ? null
                : view.who.garden
            }
            draft={drafted(view)}
            current={view.ask === opened}
            locked={locked && answer !== null}
            onOpen={openOf(view)}
          />
        ),
      )}
    </ul>
  );
  const beside = shows === "questions" && wide && answer !== null;
  return (
    <div
      ref={board}
      data-questions-first={shows}
      className="flex min-w-0 flex-col gap-3"
    >
      {asks.length > 0 ? (
        <Segmented
          label={WORDS.show}
          value={shows}
          options={[
            {
              value: "questions",
              label: countedCalls(asks.map(tallyOf)).join(", "),
            },
            { value: "tendies", label: `${WORDS.tendies} ${grown.length}` },
          ]}
          onChange={setShows}
        />
      ) : null}
      {shows === "tendies" ? roster : null}
      {shows === "questions" && !beside ? listed : null}
      {beside ? (
        <Beside list={listed} onClose={close}>
          {answer}
        </Beside>
      ) : null}
    </div>
  );
}
