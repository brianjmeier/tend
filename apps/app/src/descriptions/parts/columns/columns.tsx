import { useState, type CSSProperties } from "react";

import { TONES } from "../../../../../../packages/kit/src/parts/badge/badge";
import { Columns } from "../../../../../../packages/kit/src/parts/columns/columns";
import type {
  RowGroup,
  RowTone,
  TendyId,
} from "../../../../../../packages/protocol/src/index";
import type {
  BoardRegion,
  ListItem,
  ListView,
  PressedOn,
} from "../../../../../../packages/view/src/index";
import { cx } from "../../../kit/icons";
import { FACT, Named, TONE, webOf } from "../../../kit/list-row";
import { CardPresses } from "../../../kit/press-card";
import { useOffered } from "../../../kit/offered";
import { openGarden } from "../../../transcript/tendy-refs";
import { regionIn, Unread, useLive, type Live } from "../../live";
import { PressButton } from "../../../kit/press-button";
import { useOnPhone } from "../../../screen/on-screen";
import { useCanvasSeat } from "../../selection";
import { BadgeChip } from "../badge/badge";
import { CardFace } from "../card/card";
import { Lane, Lanes } from "../column/lane";
import { drawn, LAID_OUT, Nothing } from "../drawing";
import { RowsHead } from "../listed/listed";
import { MeterBar } from "../meter/meter";
import { Linked } from "../../../transcript/markdown";

const NOTHING_LISTED = "Nothing is listed here yet.";

const TAG_TONE: Readonly<Record<RowTone, (typeof TONES)[number]>> = {
  plain: "plain",
  ok: "good",
  warn: "warn",
  waits: "waits",
};

type Opening = {
  readonly on: PressedOn;
  readonly onOpen: (tendy: TendyId) => void;
};

type InColumn = { readonly column: string | null };

function Card({
  item,
  on,
  onOpen,
  column,
}: { readonly item: ListItem } & Opening & InColumn) {
  return (
    <div data-card={item.id} className="min-w-0">
      <CardFace stop={false}>
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 self-stretch text-ui">
          <Named item={item} onOpen={onOpen} />
        </div>
        {item.word === null || item.word === column ? null : (
          <p
            className={cx(
              "m-0 min-w-0 text-meta [overflow-wrap:anywhere]",
              TONE[item.tone],
            )}
          >
            <Linked text={item.word} />
          </p>
        )}
        {item.address === null || webOf(item) !== null ? null : (
          <p className={cx(FACT, "m-0 min-w-0 [overflow-wrap:anywhere]")}>
            <Linked text={item.address} />
          </p>
        )}
        {item.tags.length === 0 ? null : (
          <div className="flex min-w-0 flex-wrap gap-1.5">
            {item.tags.map((tag) => (
              <BadgeChip
                key={`${tag.tone}:${tag.word}`}
                words={tag.word}
                tone={TAG_TONE[tag.tone]}
              />
            ))}
          </div>
        )}
        {item.progress === null ? null : (
          <MeterBar
            words={item.progress.words}
            done={item.progress.done}
            of={item.progress.of}
          />
        )}
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 self-stretch empty:hidden">
          {item.end === "" ? null : (
            <p className="m-0 min-w-0 text-meta text-muted [overflow-wrap:anywhere]">
              <Linked text={item.end} />
            </p>
          )}
          <CardPresses
            press={item.press}
            also={item.also}
            on={on}
            asks={item.asks}
          />
        </div>
      </CardFace>
    </div>
  );
}

const WIDE_FOLD = 12;

const STACKED_FOLD = 5;

const STACKED = "@max-[420px]/columns:hidden phone:hidden";

const ONLY_STACKED = "hidden @max-[420px]/columns:flex phone:flex";

const WIDE_ONLY = "flex @max-[420px]/columns:hidden phone:hidden";

function FoldPress({
  when,
  held,
  onOpen,
}: {
  readonly when: "wide" | "stacked";
  readonly held: number;
  readonly onOpen: () => void;
}) {
  if (held <= 0) return null;
  return (
    <div
      data-fold-when={when}
      className={when === "wide" ? WIDE_ONLY : ONLY_STACKED}
    >
      <PressButton
        look="ghost"
        glyph="chevron_d"
        word={`${held} more`}
        onPress={onOpen}
      />
    </div>
  );
}

const finished = (items: readonly ListItem[]): boolean =>
  items.length > 0 && items.every((item) => item.tone === "ok");

function Group({
  group,
  items,
  on,
  onOpen,
}: {
  readonly group: RowGroup;
  readonly items: readonly ListItem[];
} & Opening) {
  const [opened, setOpened] = useState(false);
  const [unfolded, setUnfolded] = useState(false);
  const onPhone = useOnPhone();
  const count = items.length;
  if (group.waits && count === 0) return null;
  const shown = opened ? items : items.slice(0, WIDE_FOLD);
  const cardAt = (item: ListItem, at: number) => {
    const card = (
      <Card
        key={item.id}
        item={item}
        on={on}
        onOpen={onOpen}
        column={group.name}
      />
    );
    if (opened || at < STACKED_FOLD) return card;
    return (
      <div
        key={item.id}
        data-past-stacked-fold=""
        className={cx("min-w-0", STACKED)}
      >
        {card}
      </div>
    );
  };
  const open = () => setOpened(true);
  return (
    <Lane
      name={group.name}
      count={count}
      waits={group.waits}
      laid={group.waits ? "spread" : "column"}
      folds={
        onPhone && finished(items)
          ? { open: unfolded, turn: () => setUnfolded(!unfolded) }
          : null
      }
      below={
        opened ? null : (
          <>
            <FoldPress when="wide" held={count - WIDE_FOLD} onOpen={open} />
            <FoldPress
              when="stacked"
              held={count - STACKED_FOLD}
              onOpen={open}
            />
          </>
        )
      }
    >
      {count === 0 ? <Nothing /> : shown.map(cardAt)}
    </Lane>
  );
}

const COLUMN_GAP = "0.625rem";

export const columnsWidth = (count: number): string =>
  `calc(${count} * var(--container-column) + ${count - 1} * ${COLUMN_GAP})`;

const SPANS = {
  canvas: "min-w-(--wants) phone:min-w-0 phone:max-w-full",
  page: "min-w-0 max-w-full",
} as const;

export function ColumnsOf({
  title,
  view,
  act,
}: {
  readonly title: string;
  readonly view: ListView;
  readonly act: Live["act"];
}) {
  const onCanvas = useCanvasSeat() !== null;
  if (!view.here) return null;
  const opening: Opening = {
    on: view.on,
    onOpen: (tendy) => void openGarden(act, tendy),
  };
  const itemsOf = (name: string) =>
    view.items.filter((item) => item.group === name);
  const groupOf = (group: RowGroup) => (
    <Group
      key={group.name}
      group={group}
      items={itemsOf(group.name)}
      {...opening}
    />
  );
  const waiting = view.groups.filter(
    (group) => group.waits && itemsOf(group.name).length > 0,
  );
  const columns =
    view.items.length === 0 ? [] : view.groups.filter((group) => !group.waits);
  return (
    <section
      aria-label={title}
      data-wants={onCanvas ? "" : undefined}
      style={
        onCanvas
          ? ({ "--wants": columnsWidth(columns.length) } as CSSProperties)
          : undefined
      }
      className={`@container/columns ${SPANS[onCanvas ? "canvas" : "page"]} flex flex-col gap-2.5 self-stretch`}
    >
      <RowsHead title={title} view={view} count={null} />
      {view.items.length === 0 ? (
        <p className="m-0 text-meta text-muted">{NOTHING_LISTED}</p>
      ) : null}
      {view.groups.length === 0 && view.items.length > 0 ? (
        <div className={LAID_OUT.cards}>
          {view.items.map((item) => (
            <Card key={item.id} item={item} {...opening} column={null} />
          ))}
        </div>
      ) : null}
      {waiting.map(groupOf)}
      {columns.length === 0 ? null : <Lanes>{columns.map(groupOf)}</Lanes>}
    </section>
  );
}

function Shown({
  shown,
  live,
}: {
  readonly shown: BoardRegion;
  readonly live: Live;
}) {
  const view = shown.view;
  if (view === null || view.shape !== "list")
    return <Unread missing={{ words: shown.trouble ?? NOTHING_LISTED }} />;
  return (
    <ColumnsOf
      title={shown.region.title ?? shown.region.id}
      view={view.view}
      act={live.act}
    />
  );
}

export const DrawnColumns = drawn(Columns, ({ props }) => {
  const offered = useOffered();
  const live = useLive();
  const shown = regionIn(live, props.region, offered);
  return shown === null ? null : <Shown shown={shown} live={live} />;
});
