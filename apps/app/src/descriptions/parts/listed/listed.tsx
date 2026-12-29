import { useState, type PropsWithChildren, type ReactNode } from "react";

import { Listed } from "../../../../../../packages/kit/src/parts/listed/listed";
import type {
  BoardRegion,
  ListItem,
  ListView,
  PressedOn,
  RowsRead,
} from "../../../../../../packages/view/src/index";
import { FormPress } from "../../../kit/press-card";
import { ListRow } from "../../../kit/list-row";
import { useOffered } from "../../../kit/offered";
import { cx, Icon } from "../../../kit/icons";
import { pressClass } from "../../../kit/primitives";
import { usePresses } from "../../presses";
import { useWindowPorts } from "../../window";
import { regionIn, Unread, useLive, type Live } from "../../live";
import { Resources } from "../../region-kinds/resources";
import { drawn } from "../drawing";
import { againWords, ageWords } from "./age";

const WORDS = {
  unread: "Nothing has arrived here yet.",
  again: "Again",
  from: (name: string) => `from ${name}`,
} as const;

const PARTS = " · ";

export const fromWords = (title: string, from: string): string | null => {
  const said = new Set(title.split(PARTS));
  const left = from
    .split(PARTS)
    .filter((part) => part !== "" && !said.has(part));
  return left.length === 0 ? null : left.join(PARTS);
};

type Saying =
  | { readonly kind: "idle" }
  | { readonly kind: "asking" }
  | { readonly kind: "said"; readonly words: string | null };

export type SourceFed = {
  readonly name: string;
  readonly on: PressedOn;
  readonly read: RowsRead;
};

export const fedBy = (view: ListView): SourceFed => ({
  name:
    view.from === ""
      ? view.read.source.name
      : (view.from.split(PARTS)[0] ?? view.from),
  on: view.on,
  read: view.read,
});

function AgainPress({ fed }: { readonly fed: SourceFed }) {
  const { ask } = usePresses();
  const { viewer } = useWindowPorts();
  const { now } = useLive();
  const [saying, setSaying] = useState<Saying>({ kind: "idle" });
  const press = async () => {
    setSaying({ kind: "asking" });
    const answer = await ask({
      kind: "readAgain",
      on: fed.on,
      source: fed.read.source,
    });
    setSaying({
      kind: "said",
      words: againWords(answer, fed.name, now, viewer),
    });
  };
  return (
    <>
      <button
        type="button"
        aria-busy={saying.kind === "asking" || undefined}
        disabled={saying.kind === "asking"}
        className={pressClass("ghost")}
        onClick={() => void press()}
      >
        <Icon name="retry" size={14} />
        {WORDS.again}
      </button>
      {saying.kind === "said" && saying.words !== null ? (
        <p
          data-again-said=""
          role="status"
          className="order-last m-0 basis-full text-meta text-muted [overflow-wrap:anywhere]"
        >
          {saying.words}
        </p>
      ) : null}
    </>
  );
}

function AgeLine({ read }: { readonly read: RowsRead }) {
  const { viewer } = useWindowPorts();
  const { now } = useLive();
  const words = ageWords(read, now, viewer);
  return words === null ? null : (
    <p
      data-rows-age=""
      className={
        read.failed === null
          ? "m-0 pb-1 text-meta text-muted [overflow-wrap:anywhere]"
          : "m-0 pb-1 text-meta text-amber [overflow-wrap:anywhere]"
      }
    >
      {words}
    </p>
  );
}

export function SourceHead({
  heading,
  from,
  fed,
  children,
}: PropsWithChildren<{
  readonly heading: ReactNode;
  readonly from: string | null;
  readonly fed: SourceFed;
}>) {
  const offered = useOffered();
  return (
    <>
      <div
        data-source-head=""
        className="flex min-h-7 min-w-0 flex-wrap items-center gap-x-2 pb-1"
      >
        <div className="flex min-w-0 items-baseline gap-2">{heading}</div>
        <span className="flex-1" />
        {from === null ? null : (
          <span className="min-w-0 text-meta text-muted [overflow-wrap:anywhere] phone:order-last phone:basis-full">
            {WORDS.from(from)}
          </span>
        )}
        {children}
        {offered.readAgain ? <AgainPress fed={fed} /> : null}
      </div>
      <AgeLine read={fed.read} />
    </>
  );
}

const TITLE = "m-0 text-pane-title font-semibold text-ink";

function TitledHead({
  title,
  look,
  view,
  count,
  children,
}: PropsWithChildren<{
  readonly title: string;
  readonly look: string;
  readonly view: ListView;
  readonly count: ReactNode;
}>) {
  return (
    <>
      <SourceHead
        heading={
          <>
            <h3 className={look}>{title}</h3>
            {count}
          </>
        }
        from={fromWords(title, view.from)}
        fed={fedBy(view)}
      >
        {children}
      </SourceHead>
      {view.unpressed === null ? null : (
        <p className="m-0 pb-2 text-meta text-amber [overflow-wrap:anywhere]">
          {view.unpressed}
        </p>
      )}
    </>
  );
}

export function RowsHead(
  props: PropsWithChildren<{
    readonly title: string;
    readonly view: ListView;
  }>,
) {
  return <TitledHead {...props} look={TITLE} count={null} />;
}

const loneFormOf = (view: ListView, title: string) => {
  const first = view.items[0];
  return first?.press?.open.length === 1 &&
    first.asks !== null &&
    first.also === null &&
    first.reference === null &&
    first.address === null &&
    first.opens === null &&
    first.word === null &&
    first.end === "" &&
    view.from === title &&
    view.groups.length === 0 &&
    view.items.every(
      (item, index) =>
        index === 0 || (item.press === null && item.also === null),
    )
    ? { id: first.id, title: first.title, press: first.press, asks: first.asks }
    : null;
};

function Rows({
  title,
  view,
  act,
}: {
  readonly title: string;
  readonly view: ListView;
  readonly act: Live["act"];
}) {
  if (!view.here) return null;
  const first = loneFormOf(view, title);
  const row = (item: ListItem) => (
    <ListRow
      key={item.id}
      item={item}
      on={view.on}
      onOpen={(tendy) =>
        act({ kind: "open", subject: { kind: "tendy", tendy } })
      }
    />
  );
  if (first !== null)
    return (
      <section
        aria-label={title}
        className="flex min-w-0 flex-1 basis-80 flex-col gap-2"
      >
        <FormPress
          key={first.id}
          label={first.title}
          press={first.press}
          on={view.on}
          asks={first.asks}
        />
        {view.read.failed || view.read.quiet ? (
          <RowsHead title={title} view={view} />
        ) : null}
        {view.items.slice(1).map(row)}
      </section>
    );
  const empty = view.items.length === 0;
  return (
    <section
      aria-label={title}
      className={cx(
        "flex min-w-0 flex-col self-stretch",
        empty && "border-t border-line pt-2.5",
      )}
    >
      <TitledHead
        title={title}
        look={empty ? "m-0 text-ui font-medium text-muted" : TITLE}
        view={view}
        count={
          <span className="rounded-full bg-control px-2 font-mono text-meta text-muted">
            {view.items.length}
          </span>
        }
      />
      {view.items.map(row)}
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
  if (view?.shape === "resources")
    return <Resources title={shown.region.title} view={view.view} />;
  if (view === null || view.shape !== "list")
    return <Unread missing={{ words: shown.trouble ?? WORDS.unread }} />;
  return (
    <Rows
      title={shown.region.title ?? shown.region.id}
      view={view.view}
      act={live.act}
    />
  );
}

export const DrawnListed = drawn(Listed, ({ props }) => {
  const offered = useOffered();
  const live = useLive();
  const shown = regionIn(live, props.region, offered);
  return shown === null ? null : <Shown shown={shown} live={live} />;
});
