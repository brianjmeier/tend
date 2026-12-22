import { createContext, useContext, useRef } from "react";

import { ModalLayer, ModalPanel } from "../kit/modal-layer";
import type {
  Download,
  GiveReceipt,
  TendyId,
} from "../../../../packages/protocol/src/index";
import { cx, Icon } from "../kit/icons";
import {
  ALWAYS_RETURNS_FOCUS,
  useOverlayFocus,
} from "../kit/use-overlay-focus";
import { Press } from "../kit/primitives";
import type { Notice } from "../kit/refusal";
import { folderOf, nameOf } from "../../../../packages/world/src/index";

export {
  DOWNLOADS_BUSY_POLL_MS,
  useDownloadsFeed,
  type DownloadsFeed,
} from "./use-downloads-feed";

export type Revealed =
  | { readonly kind: "shown" }
  | { readonly kind: "told"; readonly notice: Notice };

export type Reveal = (path: string) => Promise<Revealed>;

export const revealInBrowser: Reveal = async (path) => {
  return {
    kind: "told",
    notice: { words: `${nameOf(path)} is in ${folderOf(path)}.`, tone: "info" },
  };
};

export type DownloadsView = {
  readonly records: readonly Download[];
  readonly open: (record: Download) => void;
  readonly again: (record: Download) => void;
  readonly retry: (record: Download) => void;
};

export const DownloadsShelf = createContext<DownloadsView | null>(null);

export const useDownloads = (): DownloadsView | null =>
  useContext(DownloadsShelf);

export const downloadsOf = (
  view: DownloadsView | null,
  tendy: TendyId,
): readonly Download[] =>
  view === null ? [] : view.records.filter((record) => record.tendy === tendy);

export const sizeWords = (bytes: number): string => {
  if (bytes < 1024) return `${String(bytes)} bytes`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024)
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
};

const folderNameOf = (path: string): string => nameOf(folderOf(path));

const stateWords = (record: Download): string => {
  if (record.kind === "done")
    return `${sizeWords(record.bytes)} · in Downloads/Tend/${folderNameOf(record.path)}`;
  if (record.kind === "failed") return `Failed: ${record.cause}`;
  return `${sizeWords(record.doneBytes)} of ${sizeWords(record.bytes)}`;
};

const shareOf = (
  record: Extract<Download, { readonly kind: "downloading" }>,
): number =>
  record.bytes === 0 ? 1 : Math.min(1, record.doneBytes / record.bytes);

function Progress({
  record,
}: {
  readonly record: Extract<Download, { readonly kind: "downloading" }>;
}) {
  const percent = Math.round(shareOf(record) * 100);
  return (
    <div
      role="progressbar"
      aria-label={`Downloading ${record.name}`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-valuetext={stateWords(record)}
      className="mt-1 h-1 w-full overflow-hidden rounded-full bg-line"
    >
      <div
        className="h-full bg-accent"
        style={{ width: `${String(percent)}%` }}
      />
    </div>
  );
}

function Presses({
  record,
  view,
}: {
  readonly record: Download;
  readonly view: DownloadsView;
}) {
  if (record.kind === "downloading") return null;
  if (record.kind === "failed")
    return (
      <div className="mt-1.5 flex flex-wrap gap-1">
        <Press kind="quiet" icon="retry" onClick={() => view.retry(record)}>
          Retry
        </Press>
      </div>
    );
  return (
    <div className="mt-1.5 flex flex-wrap gap-1">
      <Press kind="quiet" icon="folder" onClick={() => view.open(record)}>
        Open
      </Press>
      <Press kind="quiet" icon="download" onClick={() => view.again(record)}>
        Download again
      </Press>
    </div>
  );
}

function Heading({
  name,
  label,
}: {
  readonly name: string;
  readonly label: string | null;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <Icon name="file" size={14} />
      <span className="min-w-0 max-w-full shrink-0 truncate font-medium text-ink">
        {name}
      </span>
      {label === null ? null : (
        <span className="min-w-0 truncate text-meta text-muted">{label}</span>
      )}
    </div>
  );
}

export function FileCard({
  record,
  view,
}: {
  readonly record: Download;
  readonly view: DownloadsView;
}) {
  return (
    <div
      data-download={record.kind}
      className="my-1 rounded-card border border-line bg-surface px-3 py-2"
    >
      <Heading name={record.name} label={record.label} />
      <p
        className={cx(
          "mb-0 mt-0.5 font-mono text-fact [overflow-wrap:anywhere]",
          record.kind === "failed" ? "text-red" : "text-faint",
        )}
      >
        {stateWords(record)}
      </p>
      {record.kind === "downloading" ? <Progress record={record} /> : null}
      <Presses record={record} view={view} />
    </div>
  );
}

export function GivenFileCard({ receipt }: { readonly receipt: GiveReceipt }) {
  const view = useDownloads();
  const record = view?.records.filter((one) => one.give === receipt.id).at(-1);
  if (view === null || record === undefined)
    return (
      <div
        data-download="unknown"
        className="my-1 rounded-card border border-line bg-surface px-3 py-2"
      >
        <Heading name={receipt.name} label={null} />
        <p className="mb-0 mt-0.5 font-mono text-fact text-faint">
          {sizeWords(receipt.bytes)}
        </p>
      </div>
    );
  return <FileCard record={record} view={view} />;
}

export function DownloadsDialog({
  tendy,
  name,
  view,
  onClose,
}: {
  readonly tendy: TendyId;
  readonly name: string;
  readonly view: DownloadsView;
  readonly onClose: () => void;
}) {
  const root = useRef<HTMLDivElement | null>(null);
  const trap = useOverlayFocus(root, "button", ALWAYS_RETURNS_FOCUS);
  const records = downloadsOf(view, tendy);
  const title = `Downloads from ${name}`;
  return (
    <ModalLayer
      over="window"
      dismiss={onClose}
      ref={root}
      className="fixed inset-0 z-[var(--z-dialog)] grid place-items-center bg-scrim"
      onClick={onClose}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onClose();
          return;
        }
        trap(event);
      }}
    >
      <ModalPanel
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="max-h-[70vh] w-[min(420px,calc(100vw-32px))] overflow-auto rounded-palette bg-surface p-4 shadow-pop"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="min-w-0 truncate text-pane-title font-semibold text-ink">
            {title}
          </div>
          <Press kind="ghost" icon="x" onClick={onClose}>
            Close
          </Press>
        </div>
        {records.length === 0 ? (
          <p className="mb-0 text-ui text-muted">
            {name} has given you no files.
          </p>
        ) : (
          <div className="flex flex-col">
            {records.map((record) => (
              <FileCard key={record.id} record={record} view={view} />
            ))}
          </div>
        )}
      </ModalPanel>
    </ModalLayer>
  );
}
