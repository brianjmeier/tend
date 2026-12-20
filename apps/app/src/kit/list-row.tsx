import type { TendyId } from "../../../../packages/protocol/src/index";
import type {
  LineTone,
  ListItem,
  PressedOn,
} from "../../../../packages/view/src/index";
import { cx, Icon } from "./icons";
import { AlsoPress, ROW_END, RowPress } from "./press-card";
import { labelledPress } from "./primitives";
import { LiveText } from "../transcript/live-words";
import { useWords } from "../transcript/markdown";
import { NO_TENDY_REFS } from "../transcript/tendy-refs";

export const FACT = "font-mono text-fact text-muted";

export const TONE: Readonly<Record<LineTone, string>> = {
  plain: "text-muted",
  ok: "text-green",
  warn: "text-amber",
  waits: "text-waits-text",
};

export const OPENS = labelledPress("ghost").replace("text-muted", "text-ink");

const WEB = /^https?:\/\//;

export const webOf = (item: ListItem): string | null =>
  (item.opens === null || !!item.reference) &&
  item.address !== null &&
  WEB.test(item.address)
    ? item.address
    : null;

function Reference({ item }: { readonly item: ListItem }) {
  return item.reference === null ? null : (
    <span className={FACT}>
      <LiveText
        garden={null}
        text={item.reference}
        keyPrefix="reference"
        tendies={NO_TENDY_REFS}
      />
    </span>
  );
}

export function WebPress({
  web,
  look,
  title,
}: {
  readonly web: string;
  readonly look: string;
  readonly title: string;
}) {
  const open = useWords().open;
  return (
    <button type="button" className={cx(OPENS, look)} onClick={() => open(web)}>
      <Icon name="external" size={14} />
      <bdi>{title}</bdi>
    </button>
  );
}

function WebTitle({
  item,
  web,
}: {
  readonly item: ListItem;
  readonly web: string;
}) {
  return (
    <>
      <Reference item={item} />
      <WebPress web={web} look="-ml-2 font-semibold" title={item.title} />
    </>
  );
}

export function Named({
  item,
  onOpen,
}: {
  readonly item: ListItem;
  readonly onOpen: (tendy: TendyId) => void;
}) {
  const opens = item.opens;
  const web = webOf(item);
  if (opens === null && web !== null) return <WebTitle item={item} web={web} />;
  if (opens === null)
    return (
      <>
        <Reference item={item} />
        <span className="min-w-0 font-medium text-ink [overflow-wrap:anywhere]">
          {item.title}
        </span>
      </>
    );
  const title = (
    <button
      type="button"
      className={cx(OPENS, "-ml-2 font-semibold")}
      onClick={() => onOpen(opens)}
    >
      <Icon name="sprout" size={14} />
      <bdi>{item.title}</bdi>
    </button>
  );
  if (web === null || !item.reference) return title;
  return (
    <div className="flex min-w-0 flex-1 items-start justify-between gap-1">
      {title}
      <WebPress
        web={web}
        look="-mr-2 shrink-0 font-mono text-meta text-muted"
        title={item.reference}
      />
    </div>
  );
}

export function ListRow({
  item,
  on,
  onOpen,
}: {
  readonly item: ListItem;
  readonly on: PressedOn;
  readonly onOpen: (tendy: TendyId) => void;
}) {
  const end =
    item.end === "" ? null : (
      <span className="text-meta text-muted [overflow-wrap:anywhere]">
        {item.end}
      </span>
    );
  return (
    <div
      data-list-row={item.id}
      className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-line py-[7px] text-ui"
    >
      <Named item={item} onOpen={onOpen} />
      {item.word === null ? null : (
        <span
          className={cx(
            "min-w-0 text-meta [overflow-wrap:anywhere]",
            TONE[item.tone],
          )}
        >
          {item.word}
        </span>
      )}
      {item.address === null || webOf(item) !== null ? null : (
        <span className={cx(FACT, "min-w-0 [overflow-wrap:anywhere]")}>
          {item.address}
        </span>
      )}
      {item.press === null ? (
        <span className={ROW_END}>
          {end}
          {item.also === null ? null : <AlsoPress press={item.also} on={on} />}
        </span>
      ) : (
        <RowPress
          press={item.press}
          also={item.also}
          on={on}
          asks={item.asks}
          before={end}
        />
      )}
    </div>
  );
}
