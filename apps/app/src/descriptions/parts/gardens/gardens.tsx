import { NewGarden } from "../../../shell/garden-draft";
import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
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
  pathTo,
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
import { readKept } from "../../../composer/stash";
import { cx, Icon } from "../../../kit/icons";
import {
  MenuButton,
  menuGroups,
  type MenuEntry,
  type MenuItem,
} from "../../../kit/menu";
import { FOCUS_RING, navGround, navRowClass } from "../../../kit/primitives";
import type { Place } from "../../../shell/tabs";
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
import {
  movingWhy,
  RowMenu,
  useTendyMenus,
} from "../../region-kinds/tendy-menu";
import { useGardenChosen } from "../../garden-chosen";
import { useHomeDrop, type HomeSeat } from "../../home-drop";
import { callingRows, Reading, type Live } from "../../live";
import { drawn } from "../drawing";
import { useKeeping } from "../keeping";
import { NameInPlace, sideSpot } from "../../name-in-place";
import { useWindowPorts } from "../../window";
import { glyphPressClass } from "../../../kit/glyph-press";
import { Tip } from "../../../kit/tip";
import {
  SnoozeDialog,
  useSnoozeClock,
  wakeWhen,
  type SnoozeClock,
} from "../../region-kinds/snooze-menu";
import { AskedMove, RefusingMove } from "./asked-move";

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

type Box = Band & { readonly height: number };

type Measured = Box & {
  readonly id: TendyId;
  readonly level: number;
  readonly indent: number;
};

type Drop =
  | { readonly kind: "order"; readonly after: After; readonly line: Band }
  | { readonly kind: "into"; readonly parent: Choice<TendyId> }
  | { readonly kind: "wake"; readonly parent: Choice<TendyId> }
  | { readonly kind: "snooze" };

const EDGE = 0.25;

const sameDrop = (a: Drop | null, b: Drop | null): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

const boxOf = (element: HTMLElement): Box => {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { left, top, width, height };
};

const measured = (
  root: HTMLElement | null,
  home: HomeSeat | null,
): readonly Measured[] => [
  ...(home === null
    ? []
    : [{ id: home.garden, ...boxOf(home.element), level: 0, indent: 0 }]),
  ...[...(root?.querySelectorAll<HTMLElement>("[data-garden]") ?? [])].map(
    (element) => ({
      id: element.dataset.garden as TendyId,
      ...boxOf(element),
      level: Number(element.getAttribute("aria-level")),
      indent: parseFloat(element.style.paddingLeft),
    }),
  ),
];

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

const isOver = (at: Point, box: Box): boolean =>
  at.y >= box.top && at.y < box.top + box.height;

const dropAt = (
  at: Point,
  rows: readonly Measured[],
  shelf: Box | null,
  row: TendyRowView,
): Drop | null => {
  if (shelf !== null && isOver(at, shelf))
    return row.snooze.kind === "snoozable" && row.snooze.backyard !== null
      ? { kind: "snooze" }
      : null;
  const beside = row.moves.beside;
  const under = rows.find((one) => isOver(at, one));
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
  if (row.snooze.kind === "snoozed") {
    const into = row.snooze.wakesInto.find((one) => one.value === under.id);
    return into === undefined ? null : { kind: "wake", parent: into };
  }
  const parent = row.moves.parents.find(
    (one) => one.value === under.id && one.value !== row.moves.parent,
  );
  return parent === undefined ? null : { kind: "into", parent };
};

const droppedOn = (drop: Drop | null): TendyId | null =>
  drop?.kind === "into" || drop?.kind === "wake" ? drop.parent.value : null;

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
  asking: Extract<Asking, { readonly kind: "move" | "wake" }>,
): WordsAsked =>
  asking.kind === "move"
    ? movingWhy(asking.row.name, asking.parent.label)
    : wakingWhy(asking.row.name, asking.parent.label);

const indentOf = (depth: number): number => 20 + Math.max(0, depth - 1) * STEP;

const BESIDE_MARK = 22;

type LineProps = {
  readonly seen: Seen;
  readonly line: ListedLine;
  readonly heads: boolean;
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
    prev.heads === next.heads &&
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
  heads,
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
        data-group={heads ? "" : undefined}
        style={{ paddingLeft: `${indentOf(depth)}px` }}
        className={cx(
          navRowClass("window"),
          "group/line relative pr-1",
          mobile ? "min-h-14! gap-3 rounded-press py-1.5" : "min-h-10!",
          heads && "font-semibold",
          ground,
          held && "opacity-50",
        )}
        onClick={() => {
          if (!drag.swallowsClick()) opened(seen, row);
        }}
        onPointerDown={(event) => {
          if (said.subject.kind !== "home")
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
          {said.subject.kind === "home" ? (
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
        <AskedMove
          key={asked.tendy}
          head={row.id}
          indent={indentOf(depth) + BESIDE_MARK}
          asked={asked}
          act={seen.live.act}
          onRefuse={() => onAsk({ kind: "refuse", head: row.id, asked })}
        />
      ))}
    </>
  );
}, sameLineProps);

const SHELF = "Backyard";

const SHELF_KEY = "tend.side.backyard";

type Shelf = "open" | "folded";

const shelfKept = (place: Place): Shelf =>
  readKept(place) === "folded" ? "folded" : "open";

const asleepWords = (asleep: number): string => {
  if (asleep === 0) return "No gardens asleep";
  return asleep === 1 ? "1 garden asleep" : `${asleep} gardens asleep`;
};

const isItem = (entry: MenuEntry): entry is MenuItem =>
  entry.kind !== "separator" && entry.kind !== "group";

function ShelfMenu({
  yards,
  act,
}: {
  readonly yards: readonly TendyRowView[];
  readonly act: Live["act"];
}) {
  const menus = useTendyMenus(
    yards.map((row) => ({ row, home: false, spot: sideSpot(row.id) })),
  );
  const offered = yards.map((row, at) =>
    menuGroups(
      [
        {
          kind: "glyph",
          label: `Open ${row.name}`,
          icon: "arrow_ur",
          onSelect: () =>
            void act({
              kind: "open",
              subject: { kind: "tendy", tendy: row.id },
            }),
        },
      ],
      ...menus[at]!.groups,
    ),
  );
  const items: readonly MenuEntry[] =
    offered.length === 1
      ? offered[0]!
      : offered.map((entries, at) => ({
          kind: "group",
          label: yards[at]!.name,
          items: entries.filter(isItem),
        }));
  return (
    <>
      <MenuButton
        items={items}
        label={`More: ${SHELF}`}
        width={280}
        disabled={false}
      />
      {menus.map((menu, at) => (
        <Fragment key={yards[at]!.id}>{menu.held}</Fragment>
      ))}
    </>
  );
}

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
  const chosen = useGardenChosen(live);
  const calling = callingRows(live);
  const seen: Seen = { live, chosen, calling, tree, clock: useSnoozeClock() };
  const listed = listedAt(live.data, live.here);
  const { stashes } = useWindowPorts();
  const shelfPlace = useMemo(() => stashes(SHELF_KEY), [stashes]);
  const [shelf, setShelf] = useState<Shelf>(() => shelfKept(shelfPlace));
  useKeeping(shelfPlace, shelf);
  const shelfId = useId();
  const [arrived, setArrived] = useState(listed);
  if (arrived !== listed) {
    const above = new Set(pathTo(live.data, listed).map((one) => one.id));
    setArrived(listed);
    if (tree.backyards.some((yard) => above.has(yard.id))) setShelf("open");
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
  const gardens = [
    homeLine(tree),
    ...treeLines(tree.gardens, 1, folds, calling),
  ];
  const asleep = treeLines(tree.snoozed, 0, folds, calling);
  const fold = useCallback(
    (tendy: TendyId, folded: boolean) =>
      setHeld((was) => new Map([...was, [tendy, folded]])),
    [],
  );
  const root = useRef<HTMLDivElement | null>(null);
  const shelfBox = useRef<HTMLDivElement | null>(null);
  const scroll = useScroll();
  useEffect(() => {
    const row = root.current?.querySelector<HTMLElement>(
      `[data-garden="${CSS.escape(listed)}"]`,
    );
    if (row) scroll.reveal(row, "nearest");
  }, [listed, scroll]);
  const [asking, setAsking] = useState<Asking | null>(null);
  const homeDrop = useHomeDrop();
  const drag = usePointerDrag<TendyRowView, Drop>({
    targetAt: (at, row) =>
      dropAt(
        at,
        measured(root.current, homeDrop?.seat.current ?? null),
        shelfBox.current === null ? null : boxOf(shelfBox.current),
        row,
      ),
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
  const aimHome = homeDrop?.aim;
  const into = droppedOn(drag.target);
  useEffect(() => aimHome?.(into), [aimHome, into]);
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
  };
  const rowsOf = (
    label: string,
    lines: readonly ListedLine[],
    heading: number | null,
    controlledAs: string | null,
  ) => {
    const stop =
      [cursor, listed].find((id) => lines.some((line) => line.row.id === id)) ??
      lines[0]?.row.id;
    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
      const items = [
        ...event.currentTarget.querySelectorAll<HTMLElement>(
          '[role="treeitem"]',
        ),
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
      <div
        id={controlledAs ?? undefined}
        role="tree"
        aria-label={label}
        className="@container flex flex-col garden-rows"
        onKeyDown={onKeyDown}
      >
        {lines.map((line) => (
          <Line
            key={line.row.id}
            seen={seen}
            line={line}
            heads={line.depth === heading}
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
    );
  };
  const open = shelf === "open";
  return (
    <>
      <NewGarden />
      <div ref={root} className="flex grow flex-col">
        {rowsOf(name, gardens, 1, null)}
        {tree.backyards.length === 0 ? null : (
          <div
            ref={shelfBox}
            data-shelf={shelf}
            className="mt-auto flex flex-col pt-2"
          >
            <div
              data-shelf-head=""
              className={cx(
                "group/line flex min-h-8 items-center rounded-row pr-1 touch:min-h-11",
                drag.target?.kind === "snooze"
                  ? "bg-accent-wash ring-1 ring-inset ring-accent"
                  : navGround(
                      "window",
                      tree.backyards.some((yard) => yard.id === chosen),
                    ),
              )}
            >
              <button
                type="button"
                aria-expanded={open}
                aria-controls={open ? shelfId : undefined}
                aria-description={asleepWords(tree.snoozed.length)}
                className={cx(
                  "flex min-w-0 flex-1 cursor-pointer select-none items-center self-stretch rounded-row text-left text-eyebrow uppercase text-faint hover:text-ink",
                  FOCUS_RING,
                )}
                onClick={() => setShelf(open ? "folded" : "open")}
              >
                <span
                  aria-hidden="true"
                  className="flex w-5 flex-none justify-center"
                >
                  <Icon name={open ? "chevron_d" : "chevron_r"} size={CARET} />
                </span>
                <span className="[overflow-wrap:anywhere]">{SHELF}</span>
                {tree.snoozed.length === 0 ? null : (
                  <span
                    data-shelf-count=""
                    aria-hidden="true"
                    className="ml-2 tabular-nums"
                  >
                    {tree.snoozed.length}
                  </span>
                )}
              </button>
              <span className={cx("flex flex-none", REACHED)}>
                <ShelfMenu yards={tree.backyards} act={live.act} />
              </span>
            </div>
            {open ? rowsOf(SHELF, asleep, null, shelfId) : null}
          </div>
        )}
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
      {asking?.kind === "snooze" ? (
        <SnoozeDialog
          tendy={asking.row.id}
          name={asking.row.name}
          act={live.act}
          onClose={() => setAsking(null)}
        />
      ) : null}
      {asking?.kind === "refuse" ? (
        <RefusingMove
          head={asking.head}
          asked={asking.asked}
          act={live.act}
          onClose={() => setAsking(null)}
        />
      ) : null}
      {asking?.kind === "move" || asking?.kind === "wake" ? (
        <WordsDialog
          asked={askedWords(asking)}
          onSend={answered}
          onCancel={() => setAsking(null)}
        />
      ) : null}
    </>
  );
}

export const DrawnGardens = drawn(Gardens, ({ props }) => (
  <Reading find={(live) => gardenTreeOf(live.data, live.now)} missing={NO_HOME}>
    {(tree, live) => <Tree name={props.name} tree={tree} live={live} />}
  </Reading>
));
