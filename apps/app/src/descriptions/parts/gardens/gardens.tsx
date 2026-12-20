import { GardenDraft, NewGarden } from "../../../shell/garden-draft";
import {
  memo,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";

import {
  sameJson,
  type After,
  type TendyId,
} from "../../../../../../packages/protocol/src/index";
import { Gardens } from "../../../../../../packages/kit/src/parts/gardens/gardens";
import {
  gardenTreeOf,
  placedBefore,
  type GardenTree,
} from "../../../../../../packages/view/src/fill";
import {
  activityOf,
  listedAt,
  type Choice,
  type MoveAsked,
  type Palette,
  type TendyRowView,
} from "../../../../../../packages/view/src/index";
import { cx, Icon } from "../../../kit/icons";
import { navGround, navRowClass } from "../../../kit/primitives";
import {
  usePointerDrag,
  type Point,
  type PointerDrag,
} from "../../../kit/pointer-drag";
import { WordsDialog, type WordsAsked } from "../../../kit/words-dialog";
import {
  lookOf,
  stepOf,
  treeLines,
  type LeafLook,
  type ListedLine,
} from "../../region-kinds/lines";
import { useScroll } from "../../../transcript/scroll";
import { usePhoneApp } from "../../../kit/offered";
import { Leaf } from "../../../kit/leaf";
import { HeldCalls } from "../../region-kinds/regions";
import { movingWhy, RowMenu } from "../../region-kinds/tendy-menu";
import {
  callingRows,
  gardenInView,
  pathTo,
  Reading,
  type Live,
} from "../../live";
import { drawn } from "../drawing";
import { NameInPlace, sideSpot } from "../../name-in-place";
import { GlyphPress, glyphPressClass } from "../../../kit/glyph-press";
import { Tip } from "../../../kit/tip";
import {
  SnoozeDialog,
  useSnoozeClock,
  wakeWhen,
  type SnoozeClock,
} from "../../region-kinds/snooze-menu";

const NO_HOME = { words: "No garden is here yet." };

const STEP = 16;

const REACHED =
  "opacity-0 group-hover/line:opacity-100 group-focus-within/line:opacity-100 group-has-[[data-popup-open]]/line:opacity-100 [@media(hover:none)]:opacity-100";

const MARK: Readonly<Record<Palette, string>> = {
  "role-1": "text-role-1-mark",
  "role-2": "text-role-2-mark",
  "role-3": "text-role-3-mark",
  "role-4": "text-role-4-mark",
  "role-5": "text-role-5-mark",
  "role-6": "text-role-6-scarf",
  home: "text-home-mark",
  unlisted: "text-faint",
};

type Seen = {
  readonly live: Live;
  readonly chosen: TendyId | null;
  readonly calling: ReadonlySet<TendyId>;
  readonly tree: GardenTree;
  readonly clock: SnoozeClock;
};

const named = (rows: readonly TendyRowView[]): string =>
  rows.map((one) => one.name).join(", ");

const toldOf = ({ look, own, inside }: LeafLook): string | null => {
  if (look === "waits") {
    if (!own) return `inside, waits on you: ${named(inside)}`;
    return inside.length === 0
      ? "waits on you"
      : `waits on you, and inside: ${named(inside)}`;
  }
  if (look === "working") return own ? "working" : "working inside";
  if (look === "stuck") return own ? "not moving" : "not moving inside";
  return null;
};

const CARET = 8;

const opened = (seen: Seen, row: TendyRowView) =>
  seen.live.act({ kind: "open", subject: seen.tree.lineOf(row).subject });

const homeLine = (tree: GardenTree): ListedLine => ({
  row: tree.home,
  depth: 0,
  fold: "leaf",
  hides: [],
});

const keep = (event: { readonly stopPropagation: () => void }) =>
  event.stopPropagation();

type Band = {
  readonly left: number;
  readonly top: number;
  readonly width: number;
};

type Measured = Band & {
  readonly id: TendyId;
  readonly height: number;
  readonly level: number;
  readonly indent: number;
};

type Drop =
  | { readonly kind: "order"; readonly after: After; readonly line: Band }
  | { readonly kind: "into"; readonly parent: Choice<TendyId> }
  | { readonly kind: "wake"; readonly parent: Choice<TendyId> }
  | { readonly kind: "snooze"; readonly backyard: TendyId };

const EDGE = 0.25;

const sameDrop = (a: Drop | null, b: Drop | null): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

const measured = (root: HTMLElement | null): readonly Measured[] =>
  [...(root?.querySelectorAll<HTMLElement>("[data-garden]") ?? [])].map(
    (element) => {
      const box = element.getBoundingClientRect();
      const indent = parseFloat(element.style.paddingLeft);
      return {
        id: element.dataset.garden as TendyId,
        left: box.left,
        top: box.top,
        width: box.width,
        height: box.height,
        level: Number(element.getAttribute("aria-level")),
        indent,
      };
    },
  );

const lastInside = (rows: readonly Measured[], under: Measured): Measured => {
  const at = rows.indexOf(under);
  const end = rows.findIndex(
    (one, index) => index > at && one.level <= under.level,
  );
  return rows[(end < 0 ? rows.length : end) - 1]!;
};

const orderLine = (
  rows: readonly Measured[],
  under: Measured,
  above: boolean,
): Band => {
  const edge = above
    ? under.top
    : (({ top, height }) => top + height)(lastInside(rows, under));
  return {
    left: under.left + under.indent,
    top: edge,
    width: under.width - under.indent,
  };
};

const dropAt = (
  at: Point,
  rows: readonly Measured[],
  row: TendyRowView,
): Drop | null => {
  const beside = row.moves.beside;
  const under = rows.find(
    (one) => at.y >= one.top && at.y < one.top + one.height,
  );
  if (under === undefined || under.id === row.id) return null;
  const part = (at.y - under.top) / under.height;
  if ((part < EDGE || part > 1 - EDGE) && beside.includes(under.id)) {
    const above = part < EDGE;
    const after = placedBefore(
      beside,
      row.id,
      above ? under.id : (beside[beside.indexOf(under.id) + 1] ?? null),
    );
    return after === null
      ? null
      : { kind: "order", after, line: orderLine(rows, under, above) };
  }
  if (row.snooze.kind === "snoozable" && row.snooze.backyard === under.id)
    return { kind: "snooze", backyard: under.id };
  if (row.snooze.kind === "snoozed") {
    const into = row.snooze.wakesInto.find((one) => one.value === under.id);
    return into === undefined ? null : { kind: "wake", parent: into };
  }
  const parent = row.moves.parents.find(
    (one) => one.value === under.id && one.value !== row.moves.parent,
  );
  return parent === undefined ? null : { kind: "into", parent };
};

const droppedOn = (drop: Drop | null): TendyId | null => {
  if (drop === null || drop.kind === "order") return null;
  return drop.kind === "snooze" ? drop.backyard : drop.parent.value;
};

const refusingWhy = (asked: MoveAsked): WordsAsked => ({
  title: `Refuse moving ${asked.name} from ${asked.from} into ${asked.into}?`,
  label: "Why",
  verb: "Refuse",
  icon: "x",
  press: "danger",
});

type Asking =
  | {
      readonly kind: "move";
      readonly row: TendyRowView;
      readonly parent: Choice<TendyId>;
    }
  | {
      readonly kind: "wake";
      readonly row: TendyRowView;
      readonly parent: Choice<TendyId>;
    }
  | { readonly kind: "snooze"; readonly row: TendyRowView }
  | {
      readonly kind: "refuse";
      readonly head: TendyId;
      readonly asked: MoveAsked;
    };

const wakingWhy = (name: string, into: string): WordsAsked => ({
  title: `Wake ${name} and move it into ${into}?`,
  label: "Why",
  verb: "Wake and move",
  icon: "sun",
  press: "primary",
});

const askedWords = (
  asking: Exclude<Asking, { readonly kind: "snooze" }>,
): WordsAsked => {
  if (asking.kind === "move")
    return movingWhy(asking.row.name, asking.parent.label);
  if (asking.kind === "wake")
    return wakingWhy(asking.row.name, asking.parent.label);
  return refusingWhy(asking.asked);
};

const indentOf = (depth: number): number => 20 + Math.max(0, depth - 1) * STEP;

const BESIDE_MARK = 22;

function AskedOf({
  head,
  depth,
  asked,
  seen,
  onRefuse,
}: {
  readonly head: TendyId;
  readonly depth: number;
  readonly asked: MoveAsked;
  readonly seen: Seen;
  readonly onRefuse: (asking: Asking) => void;
}) {
  const moving = `${asked.name} from ${asked.from} into ${asked.into}`;
  return (
    <div
      role="group"
      aria-label={asked.question}
      style={{ paddingLeft: `${indentOf(depth) + BESIDE_MARK}px` }}
      className="flex w-full min-w-0 items-start gap-1 pb-2 pr-1 text-meta"
    >
      <span className="flex min-w-0 flex-1 flex-col [overflow-wrap:anywhere]">
        <span className="text-ink">{asked.question}</span>
        <span className="text-muted">{asked.why}</span>
        {asked.changes.map((change) => (
          <span key={change} className="text-warning-text">
            {change}
          </span>
        ))}
      </span>
      <GlyphPress
        glyph="check"
        words={`Agree to move ${moving}`}
        keys={null}
        look="row"
        current={false}
        disabled={false}
        onPress={() =>
          void seen.live.act({
            kind: "answerMove",
            tendy: asked.tendy,
            head,
            answer: "agree",
            words: "",
          })
        }
      />
      <GlyphPress
        glyph="x"
        words={`Refuse moving ${moving}…`}
        keys={null}
        look="row"
        current={false}
        disabled={false}
        onPress={() => onRefuse({ kind: "refuse", head, asked })}
      />
    </div>
  );
}

type LineProps = {
  readonly seen: Seen;
  readonly line: ListedLine;
  readonly look: LeafLook;
  readonly stop: boolean;
  readonly onStop: (tendy: TendyId) => void;
  readonly onFold: (tendy: TendyId, folded: boolean) => void;
  readonly drag: PointerDrag<TendyRowView, Drop>;
  readonly onAsk: (asking: Asking) => void;
};

const sameLineProps = (prev: LineProps, next: LineProps): boolean => {
  const a = prev.line.row;
  const b = next.line.row;
  const prevWakes =
    a.snooze.kind === "snoozed"
      ? wakeWhen(a.snooze.until, prev.seen.clock)
      : null;
  const nextWakes =
    b.snooze.kind === "snoozed"
      ? wakeWhen(b.snooze.until, next.seen.clock)
      : null;
  return (
    prev.stop === next.stop &&
    prev.onStop === next.onStop &&
    prev.onFold === next.onFold &&
    prev.onAsk === next.onAsk &&
    prev.seen.live.act === next.seen.live.act &&
    (a.id === prev.seen.chosen) === (b.id === next.seen.chosen) &&
    (prev.drag.held?.dragged.id === a.id) ===
      (next.drag.held?.dragged.id === b.id) &&
    (droppedOn(prev.drag.target) === a.id) ===
      (droppedOn(next.drag.target) === b.id) &&
    prevWakes === nextWakes &&
    sameJson(prev.line, next.line) &&
    sameJson(prev.look, next.look) &&
    sameJson(prev.seen.tree.lineOf(a), next.seen.tree.lineOf(b))
  );
};

const Line = memo(function Line({
  seen,
  line,
  look,
  stop,
  onStop,
  onFold,
  drag,
  onAsk,
}: LineProps) {
  const { row, depth, fold } = line;
  const here = row.id === seen.chosen;
  const said = seen.tree.lineOf(row);
  const name = said.name;
  const told = toldOf(look);
  const mobile = usePhoneApp();
  const leaf = (
    <Leaf
      glyph={said.glyph}
      current={here}
      look={look.look}
      palette={row.palette}
      ink={MARK[row.palette]}
    />
  );
  const moving = row.moves.moving;
  const held = drag.held?.dragged.id === row.id;
  const into = droppedOn(drag.target) === row.id;
  const yard = row.snooze.kind === "backyard";
  const wakes =
    row.snooze.kind === "snoozed"
      ? wakeWhen(row.snooze.until, seen.clock)
      : null;
  const ground = into
    ? "bg-accent-wash ring-1 ring-inset ring-accent"
    : held
      ? ""
      : navGround("window", here);
  return (
    <>
      <div
        role="treeitem"
        aria-level={depth + 1}
        aria-current={here ? "page" : undefined}
        aria-expanded={fold === "leaf" ? undefined : fold === "open"}
        aria-label={[
          name,
          ...[
            moving,
            row.wake,
            wakes === null ? null : `wakes ${wakes}`,
          ].filter((words) => words !== null),
        ].join(", ")}
        {...(told === null ? {} : { "aria-description": told })}
        tabIndex={stop ? 0 : -1}
        data-garden={row.id}
        data-name-spot={sideSpot(row.id)}
        data-group={depth === 1 ? "" : undefined}
        style={{ paddingLeft: `${indentOf(depth)}px` }}
        className={cx(
          navRowClass("window"),
          "group/line relative pr-1",
          mobile ? "min-h-14! gap-3 rounded-press py-1.5" : "min-h-10!",
          depth === 1 && "font-semibold",
          ground,
          held && "opacity-50",
        )}
        onClick={() => {
          if (!drag.swallowsClick()) opened(seen, row);
        }}
        onPointerDown={(event) => {
          if (said.subject.kind !== "home" && !yard)
            drag.begin(event, row, event.currentTarget);
        }}
        onFocus={() => onStop(row.id)}
      >
        {fold === "leaf" ? (
          leaf
        ) : (
          <Tip
            detail={null}
            text={fold === "folded" ? `Unfold ${name}` : `Fold ${name}`}
            keys={null}
          >
            <button
              type="button"
              tabIndex={-1}
              aria-label={fold === "folded" ? `Unfold ${name}` : `Fold ${name}`}
              className={cx(
                glyphPressClass("tree"),
                mobile
                  ? "-mr-2.5 min-h-11 pr-2.5 touch:before:hidden"
                  : "-mr-[5px] pr-[5px]",
              )}
              onClick={(event) => {
                keep(event);
                onFold(row.id, fold === "open");
              }}
            >
              <span
                aria-hidden="true"
                className={cx(
                  "flex w-5 justify-center text-faint group-hover/line:text-ink group-focus-within/line:text-ink",
                  fold === "open" && REACHED,
                )}
              >
                <Icon
                  name={fold === "folded" ? "chevron_r" : "chevron_d"}
                  size={CARET}
                />
              </span>
              {leaf}
            </button>
          </Tip>
        )}
        <span
          className={cx(
            "flex min-w-0 flex-1 [overflow-wrap:anywhere]",
            mobile ? "flex-col" : "flex-wrap items-baseline gap-x-2",
          )}
        >
          {said.subject.kind === "home" || yard ? (
            name
          ) : (
            <NameInPlace
              tendy={row.id}
              name={row.name}
              spot={sideSpot(row.id)}
              act={seen.live.act}
            >
              {name}
            </NameInPlace>
          )}
          <span
            data-garden-role=""
            className="text-fact font-normal text-muted touch:text-meta"
          >
            {row.role}
          </span>
          {moving === null ? null : (
            <span className="basis-full text-meta font-normal text-muted">
              {moving}
            </span>
          )}
          {row.wake === null ? null : (
            <span
              data-row-wake=""
              className="basis-full text-meta font-normal text-muted"
            >
              {row.wake}
            </span>
          )}
          {row.unrevived === null ? null : (
            <span
              data-row-unrevived=""
              className="text-meta font-normal text-waits-text"
            >
              {row.unrevived}
            </span>
          )}
          {wakes === null ? null : (
            <span
              data-row-wakes=""
              className="basis-full text-meta font-normal text-muted"
            >
              {wakes}
            </span>
          )}
        </span>
        {wakes === null ? <HeldCalls row={row} /> : null}
        {said.subject.kind === "home" ? null : (
          <span
            className={cx("flex flex-none", REACHED)}
            onClick={keep}
            onKeyDown={keep}
          >
            <RowMenu row={row} spot={sideSpot(row.id)} />
          </span>
        )}
      </div>
      {row.moves.asked.map((asked) => (
        <AskedOf
          key={asked.tendy}
          head={row.id}
          depth={depth}
          asked={asked}
          seen={seen}
          onRefuse={onAsk}
        />
      ))}
    </>
  );
}, sameLineProps);

function Tree({
  name,
  tree,
  live,
}: {
  readonly name: string;
  readonly tree: GardenTree;
  readonly live: Live;
}) {
  const [held, setHeld] = useState<ReadonlyMap<TendyId, boolean>>(new Map());
  const [cursor, setCursor] = useState<TendyId | null>(null);
  const current = useContext(GardenDraft)?.draft?.visible
    ? null
    : gardenInView(live);
  const chosen = current === null ? null : listedAt(live.data, current);
  const calling = callingRows(live);
  const seen: Seen = { live, chosen, calling, tree, clock: useSnoozeClock() };
  const listed = listedAt(live.data, live.here);
  const [arrived, setArrived] = useState(listed);
  if (arrived !== listed) {
    const above = new Set(pathTo(live.data, listed).map((one) => one.id));
    setArrived(listed);
    setHeld(
      (was) =>
        new Map(
          [...was].filter(
            ([id, folded]) => id === listed || !folded || !above.has(id),
          ),
        ),
    );
  }
  const folds = {
    current: listed,
    folds: new Map([
      ...tree.gardens.map((row) => [row.id, false] as const),
      ...held,
    ]),
  };
  const lines = [
    homeLine(tree),
    ...treeLines(tree.gardens, 1, folds, calling),
    ...treeLines(tree.backyards, 1, folds, calling),
  ];
  const stop =
    [cursor, listed].find((id) => lines.some((line) => line.row.id === id)) ??
    tree.home.id;
  const fold = useCallback(
    (tendy: TendyId, folded: boolean) =>
      setHeld((was) => new Map([...was, [tendy, folded]])),
    [],
  );
  const root = useRef<HTMLDivElement | null>(null);
  const scroll = useScroll();
  useEffect(() => {
    const row = root.current?.querySelector<HTMLElement>(
      `[data-garden="${CSS.escape(listed)}"]`,
    );
    if (row) scroll.reveal(row, "nearest");
  }, [listed, scroll]);
  const [asking, setAsking] = useState<Asking | null>(null);
  const drag = usePointerDrag<TendyRowView, Drop>({
    targetAt: (at, row) => dropAt(at, measured(root.current), row),
    same: sameDrop,
    onDrop: (row, drop) => {
      if (drop?.kind === "order")
        void live.act({ kind: "order", tendy: row.id, after: drop.after });
      if (drop?.kind === "into")
        setAsking({ kind: "move", row, parent: drop.parent });
      if (drop?.kind === "wake")
        setAsking({ kind: "wake", row, parent: drop.parent });
      if (drop?.kind === "snooze") setAsking({ kind: "snooze", row });
    },
  });
  const answered = (words: string) => {
    setAsking(null);
    if (asking?.kind === "move")
      void live.act({
        kind: "move",
        tendy: asking.row.id,
        parent: asking.parent.value,
        why: words,
      });
    if (asking?.kind === "wake")
      void live.act({
        kind: "wakeInto",
        tendy: asking.row.id,
        parent: asking.parent.value,
        why: words,
      });
    if (asking?.kind === "refuse")
      void live.act({
        kind: "answerMove",
        tendy: asking.asked.tendy,
        head: asking.head,
        answer: "refuse",
        words,
      });
  };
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
    if (step.kind === "open") opened(seen, lines[at]!.row);
  };
  return (
    <>
      <NewGarden />
      <div
        ref={root}
        role="tree"
        aria-label={name}
        className="@container flex flex-col garden-rows"
        onKeyDown={onKeyDown}
      >
        {lines.map((line) => (
          <Line
            key={line.row.id}
            seen={seen}
            line={line}
            look={lookOf(line, seen.calling, (one) =>
              activityOf(seen.live.data, one.id),
            )}
            stop={line.row.id === stop}
            onStop={setCursor}
            onFold={fold}
            drag={drag}
            onAsk={setAsking}
          />
        ))}
      </div>
      {drag.target?.kind === "order" ? (
        <div
          aria-hidden="true"
          data-drop-line=""
          className="pointer-events-none fixed z-[var(--z-drag)] h-0.5 rounded-full bg-accent"
          style={{
            left: drag.target.line.left,
            top: drag.target.line.top - 1,
            width: drag.target.line.width,
          }}
        />
      ) : null}
      {asking === null ? null : asking.kind === "snooze" ? (
        <SnoozeDialog
          tendy={asking.row.id}
          name={asking.row.name}
          act={live.act}
          onClose={() => setAsking(null)}
        />
      ) : (
        <WordsDialog
          asked={askedWords(asking)}
          onSend={answered}
          onCancel={() => setAsking(null)}
        />
      )}
    </>
  );
}

export const DrawnGardens = drawn(Gardens, ({ props }) => (
  <Reading find={(live) => gardenTreeOf(live.data, live.now)} missing={NO_HOME}>
    {(tree, live) => <Tree name={props.name} tree={tree} live={live} />}
  </Reading>
));
