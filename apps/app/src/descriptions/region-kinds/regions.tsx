import {
  memo,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { useHolds } from "../canvas-holds";

import {
  countOfCalls,
  countedCalls,
  type CardAbout,
  type COMPONENTS,
  type ComponentName,
  type Erased,
  type TendyId,
} from "../../../../../packages/protocol/src/index";
import type {
  Act,
  AsksView,
  AskView,
  CallView,
  CanvasView,
  Drawing,
  DrawingView,
  FaceState,
  GraphView,
  HoldsView,
  ListItem,
  ListView,
  PressedOn,
  Pose,
  RunningView,
  ShapeViews,
  TendiesView,
  TendyHeaderView,
  TendyRowView,
} from "../../../../../packages/view/src/index";
import { isTroubleView, tallyOf } from "../../../../../packages/view/src/index";
import { Sprite } from "../../face/sprite";
import { AskCard } from "../../asks/ask-card";
import { CallCard } from "../../asks/call-card";
import { WaitingCallLine } from "../../asks/trouble-card";
import { ClearTogether } from "../../asks/clear-all";
import { clearAllsOf } from "../../../../../packages/view/src/asks";
import { RoleChip } from "../../kit/role-chip";
import { LastHeard } from "../../kit/heard";
import { cx, Icon } from "../../kit/icons";
import { Facts, FOCUS_RING, pressClass, StateDot } from "../../kit/primitives";
import { useSeats } from "../seats";
import { useOffered } from "../../kit/offered";
import { useOnPhone, useTouched } from "../../screen/on-screen";
import { boardIn, standingIn, useLive } from "../live";
import { Tip } from "../../kit/tip";
import { CommentablePage } from "../../comments/page";
import { PageFetched, type PageBar, type PageDrawing } from "../../pages/shown";
import { useDrawingNamer } from "../drawing-name";
import type { Send } from "../acts";
import { usePresses } from "../presses";
import { ListRow, TONE } from "../../kit/list-row";
import { COUNT_VOICE } from "../../kit/count-voice";
import { DrawnPieces } from "./press";
import { Holding } from "../parts/holds/holds";
import { GraphShown } from "../parts/graph/graph";
import { HeldSettings } from "../parts/settingrow/held";
import { ColumnsOf, type RowsAre } from "../parts/columns/columns";
import { fedBy, fromWords, SourceHead } from "../parts/listed/listed";
import {
  gardenLines,
  pressingIn,
  ROW_STATE,
  shownOf,
  leafLine,
  startedLines,
  stateWordsOf,
  stepOf,
  type ListedLine,
} from "./lines";
import { useListing } from "../listing";
import { Resources } from "./resources";

import type { Size } from "../../kit/measure";
import { FullScreen } from "../full";
import { PageFrame, type FramedBody, KeptSizeContext } from "./page-frame";
import { CARD, FRAMES, type Width } from "./frames";
import { RowMenu, terminalOf } from "./tendy-menu";
import { lineSpot, NameInPlace } from "../name-in-place";
import { Card, regionAbout, regionErased } from "../card";
import { GlyphPress } from "../../kit/glyph-press";
import { Linked } from "../../transcript/markdown";
import { WAITS } from "../../kit/waits";

const FACT = "tabular-nums text-fact text-muted";

export function RegionHeading({
  title,
  count,
  said,
  voice,
  end,
}: {
  readonly title: string | null;
  readonly count: number | null;
  readonly said: string | null;
  readonly voice: keyof typeof COUNT_VOICE;
  readonly end: ReactNode;
}) {
  if (title === null) return null;
  return (
    <header className="mb-1 flex min-h-7 flex-none flex-wrap items-center gap-x-2">
      <h3
        aria-label={said === null ? undefined : `${title}: ${said}`}
        className="m-0 [overflow-wrap:anywhere] text-meta font-semibold text-ink"
      >
        {title}
      </h3>
      {count === null ? null : (
        <span
          aria-hidden={said === null ? undefined : true}
          className={COUNT_VOICE[voice]}
        >
          {count}
        </span>
      )}
      <span className="flex-1" />
      {end}
    </header>
  );
}

const Quiet = ({ words }: { readonly words: string }) => (
  <p className="m-0 py-1 text-meta text-muted">{words}</p>
);

function TendyHeader({ view }: { readonly view: TendyHeaderView }) {
  const act = usePresses().send;
  const offers = useOffered();
  return (
    <div className="flex min-h-[38px] min-w-0 items-center gap-3">
      <Sprite palette={view.palette} size="small" pose="quiet" ahead={null} />
      <h1
        className="m-0 min-w-0 [overflow-wrap:anywhere] text-row-title font-semibold"
        title={view.name}
      >
        {view.name}
      </h1>
      {view.role === null ? (
        <span className="text-meta text-muted">Tendy</span>
      ) : (
        <RoleChip role={view.role} palette={view.palette} />
      )}
      {view.facts.length === 0 ? null : (
        <span className="flex min-w-0 flex-wrap gap-x-2 text-meta text-muted">
          <Facts words={view.facts} />
        </span>
      )}
      <LastHeard words={view.heard} className="" />
      {offers.openTerminals ? (
        <span className="ml-auto flex">
          <GlyphPress
            glyph="terminal"
            words="Open terminal"
            keys={null}
            look="square"
            current={false}
            disabled={false}
            onPress={() => void act(terminalOf(view.tendy))}
          />
        </span>
      ) : null}
    </div>
  );
}

const wentAheadOn = (asks: readonly AskView[]): readonly string[] => [
  ...new Set(
    asks.flatMap((ask) => (ask.wentAheadOn === null ? [] : [ask.wentAheadOn])),
  ),
];

function WentAhead({
  assumption,
  asks,
}: {
  readonly assumption: string;
  readonly asks: readonly AskView[];
}) {
  const act = usePresses().send;
  const line = useId();
  return (
    <section aria-labelledby={line} className="mt-3 flex min-w-0 flex-col">
      <p
        id={line}
        className="m-0 text-meta font-semibold text-muted [overflow-wrap:anywhere]"
      >
        Went ahead on: <Linked text={assumption} />
      </p>
      <ClearTogether alls={clearAllsOf(asks)} said="named" onAct={act} />
      <div className="divide-y divide-line">
        {asks.map((ask) => (
          <AskCard
            key={ask.key}
            ask={ask}
            onAct={act}
            opens
            rows={HeldSettings}
          />
        ))}
      </div>
    </section>
  );
}

const isAsk = (call: CallView): call is AskView => !isTroubleView(call);

const countedWords = (view: AsksView): readonly string[] => {
  const said = countedCalls(view.calls.map(tallyOf));
  return said.length === 0 ? [view.none] : said;
};

function NeedsYou({
  title,
  view,
}: {
  readonly title: string | null;
  readonly view: AsksView;
}) {
  const act = usePresses().send;
  const asks = view.calls.filter(isAsk);
  const blocking = view.calls.filter(
    (call) => isTroubleView(call) || call.wentAheadOn === null,
  );
  const wentAhead = countOfCalls(
    view.calls.filter((call) => !blocking.includes(call)).map(tallyOf),
  );
  const waiting = countOfCalls(view.calls.map(tallyOf));
  return (
    <>
      <RegionHeading
        title={title}
        count={waiting}
        said={[
          ...countedWords(view),
          ...(wentAhead === 0 ? [] : [`${wentAhead} went ahead`]),
        ].join(", ")}
        voice={waiting === 0 ? "quiet" : "loud"}
        end={
          wentAhead === 0 ? null : (
            <span aria-hidden className={COUNT_VOICE.quiet}>
              {wentAhead} went ahead
            </span>
          )
        }
      />
      {waiting + view.waiting.length === 0 ? <Quiet words={view.none} /> : null}
      <ClearTogether
        alls={clearAllsOf(blocking.filter(isAsk))}
        said="named"
        onAct={act}
      />
      <div className="divide-y divide-line">
        {blocking.map((call) => (
          <CallCard
            key={call.key}
            call={call}
            onAct={act}
            opens
            rows={HeldSettings}
          />
        ))}
        {view.waiting.map((line) => (
          <WaitingCallLine key={line.key} line={line} />
        ))}
      </div>
      {wentAheadOn(asks).map((assumption) => (
        <WentAhead
          key={assumption}
          assumption={assumption}
          asks={asks.filter((ask) => ask.wentAheadOn === assumption)}
        />
      ))}
    </>
  );
}

const POSE_OF: Readonly<Record<FaceState, Pose>> = {
  needs: "attentive",
  working: "working",
  idle: "quiet",
};

const opened = (row: TendyRowView): Act => ({
  kind: "open",
  subject: { kind: "tendy", tendy: row.id },
});

const keep = (event: { readonly stopPropagation: () => void }) =>
  event.stopPropagation();

const LINE_STEP = 18;

type Placed = { readonly row: TendyRowView; readonly depth: number };

const heldWords = (count: number): string =>
  count === 1 ? "1 call held" : `${count} calls held`;

export function HeldCalls({ row }: { readonly row: TendyRowView }) {
  const count = row.callsHeld.length;
  if (count === 0) return null;
  return (
    <span
      data-row-held=""
      className="ml-[6px] hidden flex-none items-center gap-[3px] whitespace-nowrap text-fact text-muted @[168px]:flex"
    >
      <span aria-hidden="true" className="flex text-faint">
        <Icon name="clock" size={12} />
      </span>
      {heldWords(count)}
    </span>
  );
}

const tipWords = (row: TendyRowView, words: readonly string[]): string =>
  [...words, row.heard ?? "", ...row.callsHeld]
    .filter((part) => part !== "")
    .join(" · ");

type Stop = {
  readonly stop: boolean;
  readonly onStop: (tendy: TendyId) => void;
};

function LineTree({
  label,
  lines,
  children,
}: {
  readonly label: string;
  readonly lines: readonly ListedLine[];
  readonly children: (stopOf: (line: ListedLine) => Stop) => ReactNode;
}) {
  const act = usePresses().send;
  const { current, fold } = useListing();
  const [cursor, setCursor] = useState<TendyId | null>(null);
  const stop =
    [cursor, current].find((id) => lines.some((line) => line.row.id === id)) ??
    lines[0]?.row.id ??
    null;
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = [
      ...event.currentTarget.querySelectorAll<HTMLElement>('[role="treeitem"]'),
    ];
    const at = items.indexOf(event.target as HTMLElement);
    const step = at === -1 ? null : stepOf(lines, at, event.key);
    if (step === null) return;
    event.preventDefault();
    if (step.kind === "go") items[step.to]?.focus();
    if (step.kind === "fold") fold(step.tendy, step.folded);
    if (step.kind === "open") void act(opened(lines[at]!.row));
  };
  return (
    <div
      role="tree"
      aria-label={label}
      className="@container"
      onKeyDown={onKeyDown}
    >
      {children((line) => ({ stop: line.row.id === stop, onStop: setCursor }))}
    </div>
  );
}

function FoldButton({
  folded,
  onFold,
  className,
}: {
  readonly folded: boolean;
  readonly onFold: (folded: boolean) => void;
  readonly className: string;
}) {
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={folded ? "Unfold" : "Fold"}
      className={cx(
        "flex h-5 w-3 flex-none cursor-pointer items-center justify-center rounded-chip border-0 bg-transparent p-0 text-faint hover:text-ink",
        className,
      )}
      onClick={(event) => {
        keep(event);
        onFold(!folded);
      }}
    >
      <Icon name={folded ? "chevron_r" : "chevron_d"} size={11} />
    </button>
  );
}

function TendyLine({
  line,
  placed,
  stop,
  onStop,
}: { readonly line: ListedLine; readonly placed: boolean } & Stop) {
  const act = usePresses().send;
  const { current, fold } = useListing();
  const { row, depth } = line;
  const shown = shownOf(line, current);
  const folded = line.fold === "folded";
  return (
    <div
      role="treeitem"
      aria-level={depth + 1}
      aria-expanded={line.fold === "leaf" ? undefined : !folded}
      tabIndex={stop ? 0 : -1}
      data-tendy={row.id}
      data-depth={depth}
      title={tipWords(row, [row.line])}
      className={cx(
        "flex min-h-9 min-w-0 cursor-pointer select-none items-center gap-2 rounded-press py-[6px] pr-1 text-ui hover:bg-hover touch:min-h-11",
        FOCUS_RING,
      )}
      style={{ paddingLeft: 6 + depth * LINE_STEP }}
      onClick={() => act(opened(row))}
      onFocus={() => onStop(row.id)}
    >
      {line.fold === "leaf" ? (
        <span className="w-3 flex-none" />
      ) : (
        <FoldButton
          folded={folded}
          onFold={(next) => fold(row.id, next)}
          className=""
        />
      )}
      <StateDot state={ROW_STATE[shown.state]} size={6} className="" />
      <Sprite
        palette={row.palette}
        size="mini"
        pose={POSE_OF[shown.state]}
        ahead={null}
      />
      <span className="w-[92px] flex-none [overflow-wrap:anywhere] font-medium text-ink @[560px]:w-[128px]">
        <NameInPlace
          tendy={row.id}
          name={row.name}
          spot={lineSpot(row.id)}
          act={act}
        >
          {row.name}
        </NameInPlace>
      </span>
      <span className="sr-only">{shown.stateWords}</span>
      <RoleChip role={row.role} palette={row.palette} />
      <span
        className={cx(
          "min-w-0 flex-1 [overflow-wrap:anywhere]",
          shown.state === "needs" ? "text-ink" : "text-muted",
        )}
      >
        {placed ? `in ${row.place} · ${shown.words}` : shown.words}
      </span>
      {row.machine === null ? null : (
        <span
          className="hidden flex-none whitespace-nowrap text-meta text-muted @[560px]:inline"
          data-machine={row.machine}
        >
          on {row.machine}
        </span>
      )}
      <LastHeard words={row.heard} className="hidden @[560px]:inline-flex" />
      <HeldCalls row={row} />
      <NeedsCount count={shown.waiting} />
      <span className={cx(FACT, "flex-none")}>{row.age}</span>
      <span className="flex flex-none" onClick={keep} onKeyDown={keep}>
        <RowMenu row={row} spot={lineSpot(row.id)} />
      </span>
    </div>
  );
}

function NeedsCount({ count }: { readonly count: number }) {
  if (count < 2) return null;
  return (
    <span
      data-waiting=""
      className={cx(
        "ml-[6px] flex-none font-semibold tabular-nums",
        WAITS.words,
      )}
    >
      {count}
    </span>
  );
}

const PLATES: readonly { readonly state: FaceState; readonly label: string }[] =
  [
    { state: "needs", label: "Needs you" },
    { state: "working", label: "Working" },
    { state: "idle", label: "Idle" },
  ];

const placedOf = (
  rows: readonly TendyRowView[],
  depth: number,
): readonly Placed[] =>
  rows.flatMap((row) => [{ row, depth }, ...placedOf(row.started, depth + 1)]);

const countTendies = (rows: readonly TendyRowView[]): number =>
  placedOf(rows, 0).length;

const STAGGER_MS = 400;

const startedWords = (count: number): string =>
  count === 0 ? "" : ` · started ${count}`;

const saidOf = (row: TendyRowView): string =>
  `${row.role} · ${row.line === "" ? stateWordsOf(row.state) : row.line}${startedWords(countTendies(row.started))}`;

function TendyMark({
  row,
  order,
}: {
  readonly row: TendyRowView;
  readonly order: number;
}) {
  const act = usePresses().send;
  const state = row.state;
  return (
    <Tip detail={null} keys={null} text={saidOf(row)}>
      <button
        type="button"
        data-tendy-mark={row.id}
        data-state={state}
        aria-label={`Open ${row.name}`}
        className={cx(
          "relative flex flex-none cursor-pointer rounded-press border-0 bg-transparent p-[3px] hover:bg-hover",
          FOCUS_RING,
        )}
        onClick={() => act(opened(row))}
      >
        <Sprite
          palette={row.palette}
          size="mark"
          pose={POSE_OF[state]}
          ahead={order * STAGGER_MS}
        />
        {state === "needs" ? (
          <span
            aria-hidden="true"
            className={cx(
              "absolute right-0 top-0 h-[7px] w-[7px] rounded-full",
              WAITS.dot,
            )}
          />
        ) : null}
      </button>
    </Tip>
  );
}

function TendyCluster({ rows }: { readonly rows: readonly TendyRowView[] }) {
  return (
    <div
      className="flex flex-wrap items-end gap-x-2 gap-y-2 py-1"
      data-tendy-cluster=""
    >
      {rows.map((row, index) => (
        <TendyMark key={row.id} row={row} order={index} />
      ))}
    </div>
  );
}

function TendyLines({
  label,
  rows,
}: {
  readonly label: string;
  readonly rows: readonly TendyRowView[];
}) {
  const lines = startedLines(rows, 0);
  return (
    <LineTree label={label} lines={lines}>
      {(stopOf) =>
        lines.map((line) => (
          <TendyLine
            key={line.row.id}
            line={line}
            placed={false}
            {...stopOf(line)}
          />
        ))
      }
    </LineTree>
  );
}

type Filed = {
  readonly state: FaceState;
  readonly placed: boolean;
  readonly lines: readonly ListedLine[];
};

function TendiesByState({
  label,
  rows,
}: {
  readonly label: string;
  readonly rows: readonly TendyRowView[];
}) {
  const filed: readonly Filed[] = placedOf(rows, 0).map(({ row, depth }) => ({
    state: row.state,
    placed: depth > 0,
    lines: [leafLine(row, 0, [])],
  }));
  const plates = PLATES.map((plate) => ({
    ...plate,
    held: filed.filter((each) => each.state === plate.state),
  })).filter((plate) => plate.held.length > 0);
  const lines = plates.flatMap((plate) =>
    plate.held.flatMap((each) => each.lines),
  );
  return (
    <LineTree label={label} lines={lines}>
      {(stopOf) =>
        plates.map(({ state, label: plateLabel, held }) => (
          <div key={state} data-plate={state}>
            <div className="flex h-7 items-center gap-2 px-[10px] text-meta font-medium text-muted">
              {plateLabel}
              <span className={FACT}>{held.length}</span>
            </div>
            {held.flatMap((each) =>
              each.lines.map((line) => (
                <TendyLine
                  key={line.row.id}
                  line={line}
                  placed={each.placed && line.depth === 0}
                  {...stopOf(line)}
                />
              )),
            )}
          </div>
        ))
      }
    </LineTree>
  );
}

function Folding({
  label,
  rows,
  lines,
}: {
  readonly label: string;
  readonly rows: readonly TendyRowView[];
  readonly lines: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <RegionHeading
        title={label}
        count={open ? countTendies(rows) : rows.length}
        said={null}
        voice="quiet"
        end={
          rows.length === 0 ? null : (
            <button
              type="button"
              aria-expanded={open}
              className={pressClass("ghost")}
              onClick={() => setOpen(!open)}
            >
              <Icon name="list" size={14} />
              {open ? "Hide details" : "Details"}
            </button>
          )
        }
      />
      {rows.length === 0 ? <Quiet words="None yet." /> : null}
      {open ? lines : <TendyCluster rows={rows} />}
    </>
  );
}

function Tendies({
  title,
  view,
}: {
  readonly title: string | null;
  readonly view: TendiesView;
}) {
  const label = title ?? "Tendies";
  return (
    <Folding
      label={label}
      rows={view.tendies}
      lines={<TendiesByState label={label} rows={view.tendies} />}
    />
  );
}

function TendiesStarted({
  title,
  view,
}: {
  readonly title: string | null;
  readonly view: TendiesView;
}) {
  const label = title ?? "Tendies it started";
  return (
    <Folding
      label={label}
      rows={view.tendies}
      lines={<TendyLines label={label} rows={view.tendies} />}
    />
  );
}

const GARDEN_INSET = 8;

const WORDS_INSET = 42.5;

const WORDS_VOICE: Readonly<Record<FaceState, string>> = {
  needs: WAITS.words,
  working: "text-ink",
  idle: "text-muted",
};

const tipOf = (row: TendyRowView): string =>
  tipWords(row, [saidOf(row), row.machine === null ? "" : `on ${row.machine}`]);

type LineProps = {
  readonly line: ListedLine;
  readonly current: TendyId | null;
} & Stop;

const useItem = ({ line, stop, current, onStop }: LineProps) => {
  const act = usePresses().send;
  const shown = shownOf(line, current);
  const item = {
    role: "treeitem",
    "aria-level": line.depth + 1,
    "aria-current": shown.marked ? "true" : undefined,
    "aria-expanded": line.fold === "leaf" ? undefined : line.fold === "open",
    tabIndex: stop ? 0 : -1,
    "data-garden": line.row.id,
    "data-name-spot": lineSpot(line.row.id),
    "data-depth": line.depth,
    onClick: () => act(opened(line.row)),
    onFocus: () => onStop(line.row.id),
  } as const;
  return {
    ...shown,
    act,
    item,
    ground: cx(
      "group/line relative min-w-0 cursor-pointer select-none rounded-press pr-[6px] text-meta touch:pr-11",
      shown.marked ? "bg-selected" : "hover:bg-hover",
      FOCUS_RING,
    ),
  };
};

const REACHED =
  "group-hover/line:opacity-100 group-focus-within/line:opacity-100 group-has-[[data-popup-open]]/line:opacity-100 [@media(hover:none)]:opacity-100";
const GIVEN_WAY =
  "group-hover/line:opacity-0 group-focus-within/line:opacity-0 group-has-[[data-popup-open]]/line:opacity-0 [@media(hover:none)]:opacity-0";

function LineEnd({
  row,
  waits,
}: {
  readonly row: TendyRowView;
  readonly waits: boolean;
}) {
  return (
    <span className="relative ml-[6px] flex h-5 w-[30px] flex-none items-center justify-end touch:static touch:ml-0 touch:w-0">
      <span
        data-age=""
        className={cx(
          "hidden tabular-nums @[168px]:inline touch:hidden",
          GIVEN_WAY,
          waits ? WAITS.words : "text-muted",
        )}
      >
        {row.age}
      </span>
      <span
        className={cx(
          "absolute inset-y-0 right-0 flex items-center opacity-0",
          REACHED,
        )}
        onClick={keep}
        onKeyDown={keep}
      >
        <RowMenu row={row} spot={lineSpot(row.id)} />
      </span>
    </span>
  );
}

function GardenLine(props: LineProps) {
  const { row, fold } = props.line;
  const { fold: folding } = useListing();
  const { words, state, stateWords, waiting, item, ground, act } =
    useItem(props);
  const pressing = pressingIn(row);
  return (
    <div
      {...item}
      title={tipOf(row)}
      className={cx(ground, "py-[3px] touch:min-h-11")}
      style={{ paddingLeft: GARDEN_INSET }}
    >
      <div className="flex h-6 min-w-0 items-center">
        {fold === "leaf" ? (
          <span className="w-3 flex-none" />
        ) : (
          <FoldButton
            folded={fold === "folded"}
            onFold={(next) => folding(row.id, next)}
            className=""
          />
        )}
        <span
          className={cx(
            "relative ml-[2px] flex flex-none",
            pressing === "idle" && "opacity-50 dark:opacity-100",
          )}
        >
          <Sprite
            palette={row.palette}
            size="small"
            pose={POSE_OF[pressing]}
            ahead={null}
          />
          {pressing === "idle" ? null : (
            <StateDot
              state={ROW_STATE[pressing]}
              size={6}
              className="absolute -right-[2px] top-0"
            />
          )}
        </span>
        <span className="ml-[6px] min-w-0 flex-1 [overflow-wrap:anywhere] text-ui font-medium text-ink">
          <NameInPlace
            tendy={row.id}
            name={row.name}
            spot={lineSpot(row.id)}
            act={act}
          >
            {row.name}
          </NameInPlace>
        </span>
        <HeldCalls row={row} />
        <NeedsCount count={waiting} />
        <LineEnd row={row} waits={state === "needs"} />
      </div>
      <div
        className={cx(
          "[overflow-wrap:anywhere]",
          state === "needs" ? WAITS.words : "text-muted",
          words === "" && "hidden touch:block",
        )}
        style={{ marginLeft: WORDS_INSET }}
      >
        <span
          data-state-words=""
          aria-hidden="true"
          className="hidden touch:inline"
        >
          {words === "" ? stateWords : `${stateWords} · `}
        </span>
        {words === "" ? null : <span data-said={state}>{words}</span>}
      </div>
      <span className="sr-only">{stateWords}</span>
    </div>
  );
}

const insetOf = (depth: number): number =>
  GARDEN_INSET + WORDS_INSET + (depth - 1) * LINE_STEP;

const Rule = () => (
  <span
    aria-hidden="true"
    className="absolute inset-y-0 w-px bg-line-strong"
    style={{ left: GARDEN_INSET + 6 }}
  />
);

function InsideLine(props: LineProps) {
  const { row, fold, depth } = props.line;
  const { fold: folding } = useListing();
  const { words, state, stateWords, waiting, item, ground, act } =
    useItem(props);
  return (
    <div
      {...item}
      title={`${row.name} · ${tipOf(row)}`}
      className={cx(
        ground,
        "flex min-h-[26px] items-center py-[3px] touch:min-h-11",
      )}
      style={{ paddingLeft: insetOf(depth) }}
    >
      <Rule />
      {fold === "leaf" ? null : (
        <FoldButton
          folded={fold === "folded"}
          onFold={(next) => folding(row.id, next)}
          className="absolute -ml-[15px]"
        />
      )}
      <span
        data-said={state}
        className={cx(
          "min-w-0 flex-1 [overflow-wrap:anywhere]",
          WORDS_VOICE[state],
        )}
      >
        <NameInPlace
          tendy={row.id}
          name={row.name}
          spot={lineSpot(row.id)}
          act={act}
        >
          {words === "" ? row.name : words}
        </NameInPlace>
      </span>
      <span className="sr-only">{stateWords}</span>
      <HeldCalls row={row} />
      <NeedsCount count={waiting} />
      <LineEnd row={row} waits={state === "needs"} />
    </div>
  );
}

function Gardens({
  title,
  view,
}: {
  readonly title: string | null;
  readonly view: TendiesView;
}) {
  const listing = useListing();
  const lines = gardenLines(view.tendies, listing);
  const lineOf = (line: ListedLine, stop: Stop) => {
    const props = { line, current: listing.current, ...stop };
    if (line.depth === 0) return <GardenLine key={line.row.id} {...props} />;
    return <InsideLine key={line.row.id} {...props} />;
  };
  return (
    <>
      <RegionHeading
        title={title}
        count={view.tendies.length}
        said={null}
        voice="quiet"
        end={null}
      />
      <LineTree label={title ?? "Gardens"} lines={lines}>
        {(stopOf) => lines.map((line) => lineOf(line, stopOf(line)))}
      </LineTree>
    </>
  );
}

const NOTHING_LISTED = "Nothing is listed here yet.";

const boundFrom = (title: string | null, from: string): string | null => {
  if (from === "") return null;
  return title === null ? from : fromWords(title, from);
};

function BoundHeading({
  title,
  count,
}: {
  readonly title: string | null;
  readonly count: number | null;
}) {
  if (title === null) return null;
  return (
    <>
      <h3 className="m-0 [overflow-wrap:anywhere] text-meta font-semibold text-ink">
        {title}
      </h3>
      {count === null ? null : (
        <span className={COUNT_VOICE.quiet}>{count}</span>
      )}
    </>
  );
}

// A fresh reading can replace every object. Compare the full JSON, including
// the press inputs and their target, without remounting a row's open fields.
const BoundRow = memo(
  function BoundRow({
    item,
    on,
    act,
  }: {
    readonly item: ListItem;
    readonly on: PressedOn;
    readonly act: Send;
    readonly itemKey: string;
    readonly onKey: string;
  }) {
    return (
      <ListRow
        item={item}
        on={on}
        onOpen={(tendy) =>
          act({ kind: "open", subject: { kind: "tendy", tendy } })
        }
      />
    );
  },
  (was, next) =>
    was.act === next.act &&
    was.onKey === next.onKey &&
    was.itemKey === next.itemKey,
);

function BoundList({
  title,
  view,
}: {
  readonly title: string | null;
  readonly view: ListView;
}) {
  const act = usePresses().send;
  if (!view.here) return null;
  const onKey = JSON.stringify(view.on);
  return (
    <>
      <SourceHead
        heading={<BoundHeading title={title} count={view.items.length} />}
        from={boundFrom(title, view.from)}
        fed={fedBy(view)}
      />
      {view.unpressed === null ? null : (
        <p
          data-unpressed
          className="m-0 pb-2 text-meta text-amber [overflow-wrap:anywhere]"
        >
          {view.unpressed}
        </p>
      )}
      {view.items.length === 0 && view.read.at !== null ? (
        <p className="m-0 text-meta text-muted">{NOTHING_LISTED}</p>
      ) : null}
      {view.items.map((item) => (
        <BoundRow
          key={item.id}
          item={item}
          itemKey={JSON.stringify(item)}
          on={view.on}
          onKey={onKey}
          act={act}
        />
      ))}
    </>
  );
}

const boundColumns = (are: RowsAre) =>
  function Bound({
    title,
    view,
  }: {
    readonly title: string | null;
    readonly view: ListView;
  }) {
    return (
      <ColumnsOf
        title={title ?? view.from}
        view={view}
        live={useLive()}
        are={are}
      />
    );
  };

const BoundColumns = boundColumns("rows");

const BoundGardens = boundColumns("gardens");

function BoundGraph({
  view,
}: {
  readonly title: string | null;
  readonly view: GraphView;
}) {
  const head = (
    <SourceHead
      heading={
        <BoundHeading
          title={view.name === "" ? null : view.name}
          count={null}
        />
      }
      from={null}
      fed={{
        name: view.name === "" ? view.read.source.name : view.name,
        on: view.on,
        read: view.read,
      }}
    />
  );
  if (view.drawn !== null)
    return <GraphShown name={view.name} head={head} graph={view.drawn} />;
  return (
    <section data-graph-none="" className="flex min-w-0 flex-col gap-1">
      {head}
      {view.none === "" ? null : (
        <p className="m-0 text-meta text-muted [overflow-wrap:anywhere]">
          {view.none}
        </p>
      )}
    </section>
  );
}

function AlwaysRunning({
  title,
  view,
}: {
  readonly title: string | null;
  readonly view: RunningView;
}) {
  return (
    <>
      <RegionHeading
        title={title}
        count={view.items.length}
        said={null}
        voice="quiet"
        end={null}
      />
      <div className="flex flex-wrap gap-x-8">
        {view.items.map((item) => (
          <div
            key={item.name}
            className="flex h-7 min-w-0 items-center gap-2 text-ui"
          >
            <b className="flex-none font-medium text-ink">{item.name}</b>
            <span className={cx("[overflow-wrap:anywhere]", TONE[item.tone])}>
              {item.line}
            </span>
          </div>
        ))}
      </div>
    </>
  );
}

function Holds({
  title,
  view,
}: {
  readonly title: string | null;
  readonly view: HoldsView;
}) {
  return (
    <>
      <RegionHeading
        title={title}
        count={null}
        said={null}
        voice="quiet"
        end={null}
      />
      {view.says === null ? null : <Quiet words={view.says} />}
      <ul className="m-0 list-none p-0">
        {view.tendies.map((holding) => (
          <Holding key={holding.tendy} holding={holding} layout="region" />
        ))}
      </ul>
    </>
  );
}

function PageShown({
  maker,
  drawing,
  name,
  bar,
}: {
  readonly maker: string | null;
  readonly drawing: PageDrawing;
  readonly name: string;
  readonly bar: PageBar;
}) {
  const title = maker === null ? name : `${name}, by ${maker}`;
  const opensAlone = useOnPhone();
  const place = useRef<HTMLDivElement>(null);
  // The card keeps the room its page took, so the board stands as it did: a page runs in one place at a time.
  const [room, setRoom] = useState<Size | null>(null);
  useEffect(() => {
    if (drawing.format === "markdown") setRoom(null);
  }, [drawing.format]);
  const kept = useRef(null);
  const framed = (body: FramedBody): ReactNode => (
    <PageFrame
      title={title}
      name={name}
      body={body}
      on={drawing.on}
      tendyName={maker ?? "its Tendy"}
    />
  );
  const pageBar: PageBar = (end, under) =>
    bar(
      <>
        {end}
        <GlyphPress
          glyph="grow"
          words={`Open ${name} full screen`}
          keys={null}
          look="square"
          current={false}
          disabled={false}
          onPress={() =>
            setRoom({
              width: place.current?.offsetWidth ?? 0,
              height: place.current?.offsetHeight ?? 0,
            })
          }
        />
      </>,
      under,
    );
  return (
    <PageFetched drawing={drawing} bar={bar}>
      {(body, above) => {
        const page = body.kind === "markdown" ? null : body;
        return (
          <>
            <CommentablePage
              tendy={drawing.tendy}
              page={drawing.page}
              body={body}
              name={name}
              bar={page === null || opensAlone ? bar : pageBar}
              above={above}
              frame={
                page === null ? null : (
                  <div
                    ref={place}
                    className="flex flex-none flex-col"
                    style={
                      room === null
                        ? undefined
                        : { minWidth: room.width, height: room.height }
                    }
                  >
                    {room === null ? (
                      <KeptSizeContext.Provider value={kept}>
                        {framed(page)}
                      </KeptSizeContext.Provider>
                    ) : null}
                  </div>
                )
              }
            />
            {page === null || room === null ? null : (
              <FullScreen name={name} onClose={() => setRoom(null)}>
                {framed(page)}
              </FullScreen>
            )}
          </>
        );
      }}
    </PageFetched>
  );
}

const UNHELD = "The page's words have not arrived.";

function NotPaged({
  view,
  drawing,
}: {
  readonly view: DrawingView;
  readonly drawing: Exclude<Drawing, PageDrawing>;
}) {
  if (drawing.kind === "view")
    return (
      <DrawnPieces
        key={JSON.stringify(drawing.pieces)}
        by={view.by}
        pieces={drawing.pieces}
        on={drawing.on}
      />
    );
  return <Quiet words={UNHELD} />;
}

const commentedOn = (
  drawing: Drawing,
  name: string,
): {
  readonly tendy: TendyId;
  readonly about: CardAbout;
  readonly erases: Erased | null;
} | null => {
  if (drawing.kind === "page")
    return {
      tendy: drawing.tendy,
      about: { kind: "page", page: drawing.page },
      erases: null,
    };
  if (drawing.kind === "unheld" || drawing.on.board.kind !== "tendy")
    return null;
  return {
    tendy: drawing.on.board.tendy,
    about: regionAbout(drawing.on.region, name),
    erases: regionErased(drawing.on.region, "drawn"),
  };
};

function CardHead({
  name,
  line,
  end,
}: {
  readonly name: string;
  readonly line: string;
  readonly end: ReactNode;
}) {
  return (
    <header className="flex min-h-7 min-w-0 flex-none flex-wrap items-center gap-2 text-meta text-muted">
      <div className="min-w-0 [overflow-wrap:anywhere]">
        <h3 className="m-0 inline text-meta font-semibold text-ink">{name}</h3>
        {line === "" ? null : ` · ${line}`}
      </div>
      <span className="flex-1" />
      {end}
    </header>
  );
}

export function DrawingCard({
  title,
  view,
}: {
  readonly title: string | null;
  readonly view: DrawingView;
}) {
  const drawing = view.drawing;
  const name = useDrawingNamer()(title, drawing);
  const bar: PageBar = (end, under) => (
    <>
      <CardHead name={name} line={view.line} end={end} />
      {under}
    </>
  );
  const commented = commentedOn(drawing, name);
  const frame = FRAMES[drawing.kind === "page" ? "its page" : "reading"];
  const marks = { "data-drawing-card": "", ...frame.marks };
  const shown =
    drawing.kind === "page" ? (
      <PageShown maker={view.maker} drawing={drawing} name={name} bar={bar} />
    ) : (
      <>
        {bar(null, null)}
        <NotPaged view={view} drawing={drawing} />
      </>
    );
  if (commented === null)
    return (
      <article {...marks} className={frame.look}>
        {shown}
      </article>
    );
  return (
    <Card
      tendy={commented.tendy}
      about={commented.about}
      name={name}
      proposals={[]}
      erases={commented.erases}
      as="article"
      look={frame.look}
      marks={marks}
    >
      {shown}
    </Card>
  );
}

function Conversation() {
  return null;
}

export const NOTHING_DRAWN = "Nothing is drawn on this board yet.";

const NOTHING_ON_IT = "Nothing is drawn on it yet.";

function PhoneBoardStatus() {
  const live = useLive();
  const { beside } = useSeats();
  const details = standingIn(live, live.here);
  return (
    <div className="flex min-w-0 flex-col items-start gap-3 rounded-card border border-line bg-surface p-4 shadow-card">
      <div className="flex min-w-0 items-center gap-2 text-meta text-muted">
        <Icon name="clock" size={16} />
        <span className="flex min-w-0 flex-wrap gap-x-2">
          <Facts words={details?.state ?? []} />
        </span>
      </div>
      <p className="m-0 text-prose wrap-anywhere">
        {details?.standing || NOTHING_DRAWN}
      </p>
      {beside.talk === null ? null : (
        <button
          type="button"
          className={cx(pressClass("primary"), "w-full justify-center")}
          onClick={() => beside.open(live.here)}
        >
          <Icon name="comment" size={17} />
          Open conversation
        </button>
      )}
    </div>
  );
}

function NothingDrawn() {
  const offered = useOffered();
  const mobile = useTouched();
  const board = boardIn(useLive(), offered);
  if (
    offered.arrangeBoards &&
    board !== null &&
    board.regions.some((shown) => shown.proposals.length > 0)
  )
    return null;
  if (mobile) return <PhoneBoardStatus />;
  return <p className="m-0 text-meta text-muted">{NOTHING_DRAWN}</p>;
}

export function CanvasShown({
  title,
  view,
}: {
  readonly title: string | null;
  readonly view: CanvasView;
}) {
  const holds = useHolds();
  if (view.drawn === null && title === null && holds === "a card") return null;
  if (view.drawn === null && title !== null)
    return (
      <article data-drawing-card="" className={CARD}>
        <CardHead name={title} line={view.emptyLine} end={null} />
        <p className="m-0 text-meta text-muted">{NOTHING_ON_IT}</p>
      </article>
    );
  if (view.drawn === null) return <NothingDrawn />;
  return (
    <div className="relative flex min-w-0 flex-col" data-canvas={view.tendy}>
      <DrawingCard title={title} view={view.drawn} />
    </div>
  );
}

type Renders = {
  readonly [C in ComponentName]: (props: {
    readonly title: string | null;
    readonly view: ShapeViews[(typeof COMPONENTS)[C]];
  }) => ReactNode;
};

export const WIDTHS: { readonly [C in ComponentName]: Width } = {
  "tendy-header": "reading",
  "needs-you": "reading",
  tendies: "reading",
  "tendies-started": "reading",
  gardens: "reading",
  "bound-list": "reading",
  "bound-columns": "its columns",
  "bound-gardens": "its columns",
  "bound-graph": "its page",
  "always-running": "reading",
  drawn: "reading",
  conversation: "reading",
  canvas: "reading",
  holds: "reading",
  resources: "reading",
};

export const RENDERS: Renders = {
  "tendy-header": TendyHeader,
  "needs-you": NeedsYou,
  tendies: Tendies,
  "tendies-started": TendiesStarted,
  gardens: Gardens,
  "bound-list": BoundList,
  "bound-columns": BoundColumns,
  "bound-gardens": BoundGardens,
  "bound-graph": BoundGraph,
  "always-running": AlwaysRunning,
  drawn: DrawingCard,
  conversation: Conversation,
  canvas: CanvasShown,
  holds: Holds,
  resources: Resources,
};
