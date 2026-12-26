import {
  useContext,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";

import { Archived } from "../../../../../../packages/kit/src/parts/archived/archived";
import type { TendyId } from "../../../../../../packages/protocol/src/index";
import {
  archiveView,
  type ArchivedRowView,
  type Found,
} from "../../../../../../packages/view/src/archive";
import { ArchiveSearchKept } from "../../../shell/archive-search";
import type { Data } from "../../../../../../packages/view/src/index";
import { Banner } from "../../../kit/banner";
import { Confirm } from "../../../kit/confirm";
import { cx, Icon } from "../../../kit/icons";
import { PressMenu } from "../../../kit/menu";
import { SearchBox } from "../../../kit/search-box";
import {
  EmptyState,
  FOCUS_RING,
  Press,
  pressClass,
} from "../../../kit/primitives";
import { useLive } from "../../live";
import { usePresses } from "../../presses";
import { drawn, PageHead } from "../drawing";
import { useArchive, type HeldArchive } from "./use-archive";

const NO_ROWS: readonly ArchivedRowView[] = [];

type Confirming =
  | { readonly kind: "delete"; readonly row: ArchivedRowView }
  | { readonly kind: "clear"; readonly count: number };

const foreverOne = (row: ArchivedRowView): string =>
  `This deletes the archived Tendy's record and its conversation for good. ${row.stays} This cannot be undone.`;

const foreverAll = (count: number): string =>
  `This deletes ${count === 1 ? "the archived Tendy's record and its conversation" : `the ${count} archived Tendies' records and their conversations`} for good. Work that was never pushed can no longer be restored: it stays only in the clone Tend kept it in. Commits an earlier version of Tend pushed stay on the remote. This cannot be undone.`;

const nearest = (element: HTMLElement | null): void =>
  element?.scrollIntoView?.({ block: "nearest" });

function MoreArchive({
  busy,
  onClear,
}: {
  readonly busy: boolean;
  readonly onClear: () => void;
}) {
  if (busy) {
    return (
      <button
        type="button"
        aria-label="More archive actions"
        disabled
        className={pressClass("quiet")}
      >
        <Icon name="dots" size={14} />
        More
      </button>
    );
  }
  return (
    <PressMenu
      kind="quiet"
      label="More archive actions"
      menuLabel="More archive actions"
      word="More"
      glyph={<Icon name="dots" size={14} />}
      width={180}
      items={[
        {
          kind: "danger",
          label: "Clear all",
          icon: "trash",
          onSelect: onClear,
        },
      ]}
    />
  );
}

function Unfound({
  found,
  onClear,
}: {
  readonly found: Found;
  readonly onClear: () => void;
}) {
  if (found.kind === "rows") return null;
  if (found.kind === "nothingArchived")
    return <EmptyState icon="archive">Nothing archived</EmptyState>;
  return (
    <div className="flex flex-col items-center gap-3 pb-10 wrap-anywhere [&>[data-empty-state]]:max-w-full [&>[data-empty-state]]:pb-0">
      <EmptyState icon="search">{found.words}</EmptyState>
      <Press kind="quiet" icon="x" onClick={onClear}>
        Clear search
      </Press>
    </div>
  );
}

function ArchivePage({
  title,
  archive,
  data,
  now,
  onRead,
}: {
  readonly title: string;
  readonly archive: HeldArchive;
  readonly data: Data;
  readonly now: number;
  readonly onRead: (tendy: TendyId, name: string) => void;
}) {
  const { surface } = archive;
  const kept = useContext(ArchiveSearchKept);
  const [query, setQuery] = useState(() => kept.read().query);
  const [selectedId, setSelectedId] = useState<TendyId | null>(
    () => kept.read().selected,
  );
  const [confirm, setConfirm] = useState<Confirming | null>(null);
  const page = useRef<HTMLDivElement>(null);
  useEffect(
    () => kept.keep({ query, selected: selectedId }),
    [kept, query, selectedId],
  );
  const view =
    surface.phase === "ready"
      ? archiveView(surface.lines, data, now, query)
      : null;
  const rows = view === null ? NO_ROWS : view.rows;
  const busy = surface.phase === "ready" ? surface.busy : null;
  const selected = rows.find((row) => row.id === selectedId) ?? rows[0];
  const restore = (row: ArchivedRowView) => {
    if (row.restore.kind === "offered") archive.restore(row.id, row.name);
  };
  const clearSearch = () => {
    setQuery("");
    page.current
      ?.querySelector<HTMLInputElement>('input[type="search"]')
      ?.focus();
  };
  const onKey = (event: KeyboardEvent<HTMLElement>, inSearch: boolean) => {
    if (
      selected === undefined ||
      event.nativeEvent.isComposing ||
      event.keyCode === 229 ||
      (!inSearch && event.target !== event.currentTarget)
    )
      return;
    if (event.key === "Enter") {
      event.preventDefault();
      onRead(selected.id, selected.name);
      return;
    }
    if (busy !== null) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const at = rows.indexOf(selected);
      const next =
        rows[
          Math.min(
            rows.length - 1,
            Math.max(0, at + (event.key === "ArrowDown" ? 1 : -1)),
          )
        ];
      if (next !== undefined) setSelectedId(next.id);
      return;
    }
    if (!inSearch && event.key === "Backspace" && event.metaKey) {
      event.preventDefault();
      setConfirm({ kind: "delete", row: selected });
    }
  };
  return (
    <div ref={page} className="flex min-h-0 flex-col">
      <PageHead title={title} sub={view === null ? "" : view.sub}>
        <SearchBox
          label="Search the archive"
          placeholder="Search"
          width="w-[180px]"
          value={query}
          onChange={setQuery}
          onKeyDown={(event) => onKey(event, true)}
        />
        {surface.phase === "ready" && surface.lines.length > 0 ? (
          <MoreArchive
            busy={busy !== null}
            onClear={() =>
              setConfirm({ kind: "clear", count: surface.lines.length })
            }
          />
        ) : null}
      </PageHead>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {surface.phase === "failed" ? (
          <Banner
            press={{ label: "Retry", icon: "retry", onPress: archive.read }}
          >
            {surface.why}
          </Banner>
        ) : null}
        {surface.phase === "ready" && surface.refusal !== null ? (
          <Banner
            press={{ label: "Dismiss", icon: "x", onPress: archive.dismiss }}
          >
            {surface.refusal}
          </Banner>
        ) : null}
        {surface.phase === "ready" && surface.cleared !== null ? (
          <div
            role="status"
            data-archive-cleared=""
            className="px-3 py-2 text-meta text-muted"
          >
            <p className="m-0">{surface.cleared.summary}</p>
            {surface.cleared.refused.map((refusal, index) => (
              <p
                key={index}
                className="m-0 text-ink"
              >{`${refusal.name}: ${refusal.why}`}</p>
            ))}
          </div>
        ) : null}
        {view === null
          ? null
          : view.away.map((words) => (
              <p
                key={words}
                data-archive-away=""
                aria-live="polite"
                className="m-0 px-3 py-2 text-meta text-muted"
              >
                {words}
              </p>
            ))}
        {view === null ? null : (
          <Unfound found={view.found} onClear={clearSearch} />
        )}
        {rows.length === 0 ? null : (
          <div
            role="listbox"
            aria-label="Archived"
            tabIndex={0}
            className="@container/archive outline-none"
            onKeyDown={(event) => onKey(event, false)}
          >
            {rows.map((row) => {
              const isSelected = row.id === selected?.id;
              return (
                <div
                  key={row.id}
                  ref={selectedId !== null && isSelected ? nearest : undefined}
                  role="option"
                  aria-selected={isSelected}
                  data-archive-row={row.id}
                  onClick={() => setSelectedId(row.id)}
                  className={cx(
                    "group flex min-h-[54px] flex-wrap items-center gap-3 rounded-press border-b border-line py-2 pl-3 pr-2 hover:bg-hover",
                    isSelected ? "bg-hover" : "",
                    FOCUS_RING,
                  )}
                >
                  <span className="text-muted">
                    <Icon name="sprout" size={13} />
                  </span>
                  <span className="min-w-[min(10rem,100%)] flex-1 break-words text-row-title font-medium text-ink">
                    {row.name}
                    {row.why === null ? null : (
                      <span
                        data-archive-why=""
                        className="block break-words text-meta font-normal text-muted"
                      >
                        {row.why}
                      </span>
                    )}
                    <span
                      data-archive-meta=""
                      className="block break-words text-meta font-normal text-faint"
                    >
                      {row.meta}
                    </span>
                    {row.restore.kind === "notKept" ? (
                      <span
                        data-archive-not-kept=""
                        className="block break-words text-meta font-normal text-faint"
                      >
                        {row.restore.words}
                      </span>
                    ) : null}
                  </span>
                  <span
                    data-archive-actions=""
                    data-shown={isSelected ? "" : undefined}
                    className={cx(
                      "ml-auto flex flex-wrap items-center gap-1",
                      isSelected
                        ? "opacity-100"
                        : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 @max-[560px]/archive:hidden",
                    )}
                  >
                    <button
                      type="button"
                      className={pressClass("quiet")}
                      onClick={() => onRead(row.id, row.name)}
                    >
                      <Icon name="read" size={14} />
                      Read
                    </button>
                    {row.restore.kind === "offered" ? (
                      <button
                        type="button"
                        className={pressClass("quiet")}
                        disabled={busy !== null}
                        onClick={() => restore(row)}
                      >
                        <Icon name="restore" size={14} />
                        {busy?.kind === "restoring" && busy.tendy === row.id
                          ? "Restoring…"
                          : "Restore"}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className={pressClass("danger")}
                      disabled={busy !== null}
                      onClick={() => setConfirm({ kind: "delete", row })}
                    >
                      <Icon name="trash" size={14} />
                      {busy?.kind === "deleting" && busy.tendy === row.id
                        ? "Deleting…"
                        : "Delete"}
                    </button>
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
      {confirm === null ? null : (
        <Confirm
          title={
            confirm.kind === "delete"
              ? confirm.row.name
              : "Delete everything in the archive"
          }
          verb={
            confirm.kind === "delete"
              ? "Delete forever"
              : `Delete ${confirm.count} forever`
          }
          icon="trash"
          press="danger"
          onConfirm={() => {
            setConfirm(null);
            if (confirm.kind === "delete") archive.forget(confirm.row.id);
            else archive.clear();
          }}
          onCancel={() => setConfirm(null)}
        >
          {confirm.kind === "delete"
            ? foreverOne(confirm.row)
            : foreverAll(confirm.count)}
        </Confirm>
      )}
    </div>
  );
}

function Shown({ title }: { readonly title: string }) {
  const live = useLive();
  const presses = usePresses();
  const read = (tendy: TendyId, name: string) =>
    void presses.send({ kind: "readEnded", tendy, name });
  return (
    <ArchivePage
      title={title}
      archive={useArchive(presses.ask, live.data, read)}
      data={live.data}
      now={live.now}
      onRead={read}
    />
  );
}

export const DrawnArchived = drawn(Archived, ({ props }) => (
  <Shown title={props.title} />
));
