import { useRef, useState, type CSSProperties } from "react";

import { TONES } from "../../../../../../packages/kit/src/parts/badge/badge";
import { Columns } from "../../../../../../packages/kit/src/parts/columns/columns";
import { GardenColumns } from "../../../../../../packages/kit/src/parts/gardencolumns/gardencolumns";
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
import { searchScorer } from "../../../../../../packages/view/src/search-match";
import { GlyphPress } from "../../../kit/glyph-press";
import { cx } from "../../../kit/icons";
import { SearchBox } from "../../../kit/search-box";
import { FACT, Named, TONE, webOf, WebPress } from "../../../kit/list-row";
import { CardPresses, NewPress, PressRow } from "../../../kit/press-card";
import { useOffered } from "../../../kit/offered";
import { openGarden } from "../../../transcript/tendy-refs";
import {
  regionIn,
  tendyIn,
  Unread,
  useLive,
  whoIn,
  type Live,
} from "../../live";
import { writtenTitles } from "../../writing";
import { PressButton, PressShapeContext } from "../../../kit/press-button";
import { useCanvasSeat } from "../../selection";
import { BadgeChip } from "../badge/badge";
import { CardFace } from "../card/card";
import { Lane, Lanes } from "../column/lane";
import { drawn, LAID_OUT, Nothing } from "../drawing";
import { RowsHead } from "../listed/listed";
import { GardenPresses } from "./garden-presses";
import { MeterBar } from "../meter/meter";
import { grownOf, Grows } from "../plot/plot";
import { Linked } from "../../../transcript/markdown";

const WEB = /^https?:\/\//;

const NOTHING_LISTED = "Nothing is listed here yet.";

const TAG_TONE: Readonly<Record<RowTone, (typeof TONES)[number]>> = {
  plain: "plain",
  ok: "good",
  warn: "warn",
  waits: "waits",
};

/** What a row is on this board: a thing of its own, or the garden it opens. */
export type RowsAre = "rows" | "gardens";

type Opening = {
  readonly are: RowsAre;
  readonly on: PressedOn;
  readonly live: Live;
};

const opens =
  ({ act, data }: Live, name: string) =>
  (tendy: TendyId): void =>
    void (tendyIn(data, tendy) === null
      ? act({ kind: "readEnded", tendy, name })
      : openGarden(act, tendy));

type InGarden = InColumn &
  Omit<Opening, "are"> & { readonly tendy: TendyId | null };

function Said({
  item,
  on,
  column,
}: { readonly item: ListItem; readonly on: PressedOn } & InColumn) {
  const { pressBoards } = useOffered();
  const web =
    item.address !== null &&
    WEB.test(item.address) &&
    URL.canParse(item.address)
      ? item.address
      : null;
  const word = item.word === column ? null : item.word;
  if (
    word === null &&
    web === null &&
    item.end === "" &&
    (!pressBoards || (item.press === null && item.also === null))
  )
    return null;
  return (
    <div className="relative z-[1] flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 self-stretch">
      {item.end === "" ? null : (
        <p
          className={cx(
            FACT,
            "m-0 min-w-0 basis-full [overflow-wrap:anywhere]",
          )}
        >
          {item.end}
        </p>
      )}
      {word === null ? null : (
        <p
          className={cx(
            "m-0 min-w-0 text-meta [overflow-wrap:anywhere]",
            TONE[item.tone],
          )}
        >
          <Linked text={word} />
        </p>
      )}
      {web === null ? null : (
        <WebPress
          web={web}
          look="-ml-2 text-meta"
          title={item.reference ?? new URL(web).host}
        />
      )}
      {!pressBoards ? null : item.press !== null && item.asks === null ? (
        <PressRow
          presses={item.also === null ? [item.press] : [item.press, item.also]}
          on={on}
        />
      ) : (
        <CardPresses
          press={item.press}
          also={item.also}
          on={on}
          asks={item.asks}
        />
      )}
    </div>
  );
}

/** A garden that is not on the roster: one that ended, or one that starts later. */
function AtRest({
  item,
  tendy,
  on,
  live,
  column,
}: { readonly item: ListItem } & InGarden) {
  const { readArchive } = useOffered();
  const name =
    "m-0 min-w-0 self-stretch text-left text-ui font-semibold text-ink [overflow-wrap:anywhere]";
  return (
    <CardFace stop={false}>
      {tendy === null || !readArchive ? (
        <p className={name}>{item.title}</p>
      ) : (
        <button
          type="button"
          className={cx(
            name,
            "cursor-pointer rounded-press border-0 bg-transparent p-0 hover:text-accent-text focus-visible:outline-2 focus-visible:outline-focus touch:min-h-11",
          )}
          onClick={() => opens(live, item.title)(tendy)}
        >
          {item.title}
        </button>
      )}
      <PressShapeContext.Provider value="glyph">
        <Said item={item} on={on} column={column} />
      </PressShapeContext.Provider>
    </CardFace>
  );
}

function GardenCard({
  item,
  tendy,
  on,
  live,
  column,
}: { readonly item: ListItem } & InGarden) {
  const grown = tendy === null ? null : grownOf(live, tendy);
  return (
    <div data-card={item.id} className="min-w-0">
      {grown === null ? (
        <AtRest item={item} tendy={tendy} on={on} live={live} column={column} />
      ) : (
        <Grows
          grown={grown}
          live={live}
          ties={<Said item={item} on={on} column={column} />}
          as="card"
          column={column}
        />
      )}
    </div>
  );
}

type InColumn = { readonly column: string | null };

function Card({
  item,
  are,
  on,
  live,
  column,
}: { readonly item: ListItem } & Opening & InColumn) {
  if (are === "gardens")
    return (
      <GardenCard
        item={item}
        tendy={item.opens}
        on={on}
        live={live}
        column={column}
      />
    );
  return (
    <div data-card={item.id} className="min-w-0">
      <CardFace stop={false}>
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 self-stretch text-ui">
          <Named item={item} onOpen={opens(live, item.title)} />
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

/** A row among gardens that is only its press, and makes one. */
const makesOne = (item: ListItem): boolean =>
  item.opens === null && item.press?.label === item.title;

function GardenTools({
  title,
  view,
  query,
  change,
}: {
  readonly title: string;
  readonly view: ListView;
  readonly query: string;
  readonly change: (query: string) => void;
}) {
  const presses = useOffered().pressBoards;
  const search = useRef<HTMLDivElement>(null);
  return (
    <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2 @max-[540px]/columns:order-last @max-[540px]/columns:basis-full">
      <div
        ref={search}
        className="relative flex w-48 max-w-full items-center @max-[540px]/columns:flex-1 @max-[540px]/columns:basis-36"
      >
        <SearchBox
          label={`Search ${title}`}
          placeholder="Search"
          width="min-w-0 w-full pr-8 touch:pr-12 touch:[&_input]:text-touch"
          value={query}
          onChange={change}
          onKeyDown={(event) => {
            if (
              event.key !== "Escape" ||
              event.nativeEvent.isComposing ||
              !query
            )
              return;
            event.preventDefault();
            event.stopPropagation();
            change("");
          }}
        />
        {query !== "" ? (
          <div className="absolute right-0 flex">
            <GlyphPress
              glyph="x"
              words="Clear search"
              keys="Esc"
              look="square"
              current={false}
              disabled={false}
              onPress={() => {
                change("");
                search.current?.querySelector("input")?.focus();
              }}
            />
          </div>
        ) : null}
      </div>
      {presses
        ? view.items
            .filter(makesOne)
            .map(({ id, press }) =>
              press === null ? null : (
                <NewPress key={id} press={press} on={view.on} />
              ),
            )
        : null}
    </div>
  );
}

const matchingGardens = (
  items: readonly ListItem[],
  query: string,
  live: Live,
) => {
  const score = searchScorer(query);
  return items.filter((item) => {
    if (makesOne(item)) return false;
    if (query === "") return true;
    const name =
      item.opens === null ? null : whoIn(live.data, item.opens)?.name;
    return (
      score(item.title, item.end, [
        item.reference ?? "",
        item.word ?? "",
        name ?? "",
        ...(name && item.opens
          ? writtenTitles(live.data, item.opens).map((one) => one.title)
          : []),
      ]) !== null
    );
  });
};

function Group({
  group,
  items,
  are,
  on,
  live,
}: {
  readonly group: RowGroup;
  readonly items: readonly ListItem[];
} & Opening) {
  const [opened, setOpened] = useState(false);
  const count = items.length;
  if (group.waits && count === 0) return null;
  const shown = opened ? items : items.slice(0, WIDE_FOLD);
  const cardAt = (item: ListItem, at: number) => {
    const card = (
      <Card
        key={item.id}
        item={item}
        are={are}
        on={on}
        live={live}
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
  live,
  are,
}: {
  readonly title: string;
  readonly view: ListView;
  readonly live: Live;
  readonly are: RowsAre;
}) {
  const onCanvas = useCanvasSeat() !== null;
  const { pressBoards } = useOffered();
  const [query, setQuery] = useState("");
  if (!view.here) return null;
  const opening: Opening = { are, on: view.on, live };
  const gardens = are === "gardens";
  const items = gardens
    ? matchingGardens(view.items, query.trim(), live)
    : view.items;
  const itemsOf = (name: string) => items.filter((item) => item.group === name);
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
  const board = (
    <section
      aria-label={title}
      data-wants={onCanvas ? "" : undefined}
      style={
        onCanvas
          ? ({ "--wants": columnsWidth(columns.length) } as CSSProperties)
          : undefined
      }
      className={cx(
        "@container/columns flex flex-col gap-2.5 self-stretch",
        SPANS[onCanvas ? "canvas" : "page"],
      )}
    >
      <RowsHead title={title} view={view}>
        {gardens ? (
          <GardenTools
            title={title}
            view={view}
            query={query}
            change={setQuery}
          />
        ) : null}
      </RowsHead>
      {gardens &&
      !pressBoards &&
      view.items.some((item) => item.press !== null || item.also !== null) ? (
        <p className="m-0 text-meta text-muted">
          Create cards and read full details on the computer.
        </p>
      ) : null}
      {view.items.length === 0 ? (
        <p className="m-0 text-meta text-muted">{NOTHING_LISTED}</p>
      ) : gardens && query.trim() !== "" && items.length === 0 ? (
        <p role="status" className="m-0 text-meta text-muted">
          No matches
        </p>
      ) : null}
      {view.groups.length === 0 && items.length > 0 ? (
        <div className={LAID_OUT.cards}>
          {items.map((item) => (
            <Card key={item.id} item={item} {...opening} column={null} />
          ))}
        </div>
      ) : null}
      {waiting.map(groupOf)}
      {columns.length === 0 ? null : <Lanes>{columns.map(groupOf)}</Lanes>}
    </section>
  );
  return gardens ? (
    <GardenPresses
      key={JSON.stringify(view.on)}
      act={live.act}
      items={view.items}
    >
      {board}
    </GardenPresses>
  ) : (
    board
  );
}

function Shown({
  shown,
  live,
  are,
}: {
  readonly shown: BoardRegion;
  readonly live: Live;
  readonly are: RowsAre;
}) {
  const view = shown.view;
  if (view === null || view.shape !== "list")
    return <Unread missing={{ words: shown.trouble ?? NOTHING_LISTED }} />;
  return (
    <ColumnsOf
      title={shown.region.title ?? shown.region.id}
      view={view.view}
      live={live}
      are={are}
    />
  );
}

function InRegion({
  region,
  are,
}: {
  readonly region: string;
  readonly are: RowsAre;
}) {
  const offered = useOffered();
  const live = useLive();
  const shown = regionIn(live, region, offered);
  return shown === null ? null : <Shown shown={shown} live={live} are={are} />;
}

export const DrawnColumns = drawn(Columns, ({ props }) => (
  <InRegion region={props.region} are="rows" />
));

export const DrawnGardenColumns = drawn(GardenColumns, ({ props }) => (
  <InRegion region={props.region} are="gardens" />
));
