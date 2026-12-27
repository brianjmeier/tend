import { createContext, useContext, useRef } from "react";

import { ModalLayer, ModalPanel } from "../kit/modal-layer";
import type {
  Download,
  GiveReceipt,
  TendyId,
} from "../../../../packages/protocol/src/index";
import { FileRow, type FileStanding } from "../kit/file-row";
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
  if (bytes < 1024 * 1024) return `${Number((bytes / 1024).toFixed(1))} KB`;
  if (bytes < 1024 * 1024 * 1024)
    return `${Number((bytes / (1024 * 1024)).toFixed(1))} MB`;
  return `${Number((bytes / (1024 * 1024 * 1024)).toFixed(2))} GB`;
};

const folderNameOf = (path: string): string => nameOf(folderOf(path));

const stateWords = (record: Download): string => {
  if (record.kind === "done")
    return `${sizeWords(record.bytes)} · in Downloads/Tend/${folderNameOf(record.path)}`;
  if (record.kind === "failed") return `Failed: ${record.cause}`;
  return `${sizeWords(record.doneBytes)} of ${sizeWords(record.bytes)}`;
};

const standingOf = (record: Download): FileStanding => {
  if (record.kind === "failed") return { kind: "failed", aloud: true };
  if (record.kind === "done") return { kind: "here" };
  const share =
    record.bytes === 0 ? 1 : Math.min(1, record.doneBytes / record.bytes);
  return {
    kind: "going",
    part: Math.round(share * 100),
    doing: `Downloading ${record.name}`,
  };
};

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

const CARD = "my-1 rounded-card border border-line bg-surface px-3 py-2";

export function FileCard({
  record,
  view,
}: {
  readonly record: Download;
  readonly view: DownloadsView;
}) {
  return (
    <div data-download={record.kind} className={CARD}>
      <FileRow
        name={record.name}
        label={record.label}
        picture={false}
        facts={stateWords(record)}
        why={null}
        standing={standingOf(record)}
        on="card"
      />
      <Presses record={record} view={view} />
    </div>
  );
}

export function GivenFileCard({ receipt }: { readonly receipt: GiveReceipt }) {
  const view = useDownloads();
  const record = view?.records.filter((one) => one.give === receipt.id).at(-1);
  if (view === null || record === undefined)
    return (
      <div data-download="unknown" className={CARD}>
        <FileRow
          name={receipt.name}
          label={null}
          picture={false}
          facts={sizeWords(receipt.bytes)}
          why={null}
          standing={{ kind: "here" }}
          on="card"
        />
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
        className="max-h-[70vh] w-[min(420px,calc(100vw-32px))] overflow-auto rounded-palette p-4 floating"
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
