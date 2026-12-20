import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

import { ModalLayer, ModalPanel } from "./modal-layer";
import type {
  Call,
  Refused,
  Waits,
} from "../../../../packages/client/src/index";
import {
  folderPathOf,
  type FolderListing,
  type FolderLooked,
  type FoldersAsked,
  type Json,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import {
  folderAimOf,
  folderPickerView,
  NOTHING_CHOSEN,
  type FolderAnswer,
  type FolderGroup,
  type FolderRead,
  type FolderRow,
  type FolderTakes,
} from "../../../../packages/view/src/folder-picker";
import { cx, Icon } from "./icons";
import {
  Breakable,
  BREAKABLE_WORDS,
  UNDERLINE_FOCUS_RING,
  Kbd,
  Press,
} from "./primitives";
import { ALWAYS_RETURNS_FOCUS, useOverlayFocus } from "./use-overlay-focus";
import { asked, FAILED } from "../asked";
import { outcomeOf } from "../outcome";
import { GlyphPress } from "./glyph-press";

export type Browse = (at: string | null) => Promise<FolderAnswer>;

const folderAnswerOf = (
  at: string | null,
  called: FolderListing | Refused | Waits,
): FolderAnswer => {
  const outcome = outcomeOf(called);
  return outcome.kind === "answer"
    ? { kind: "read", listing: outcome.answer }
    : { kind: "refused", at, why: outcome.why };
};

export const foldersListed = (
  call: Call,
  on: FoldersAsked["on"],
  at: string | null,
): Promise<FolderAnswer> =>
  asked(
    () => call("folders.list", { on, at }),
    (called) => folderAnswerOf(at, called),
    (why): FolderAnswer => ({
      kind: "refused",
      at,
      why: `The folders ${at === null ? "here" : `in ${at}`} could not be listed: ${FAILED}: ${why}`,
    }),
  );

export type FolderLook =
  | { readonly kind: "looked"; readonly folder: FolderLooked }
  | { readonly kind: "refused"; readonly why: string };

const folderLookOf = (
  where: string,
  at: string,
  called: FolderLooked | Refused | Waits,
): FolderLook => {
  const outcome = outcomeOf(called);
  if (outcome.kind === "answer")
    return { kind: "looked", folder: outcome.answer };
  return {
    kind: "refused",
    why:
      outcome.kind === "refused" && outcome.cause === "unknown"
        ? `${where} runs an older Tend, so it cannot tell whether ${at} is a repository: update Tend there`
        : outcome.why,
  };
};

export const folderLookedOn = (
  call: Call,
  machine: string,
  where: string,
  at: string,
): Promise<FolderLook> =>
  asked(
    () => call("folders.look", { on: { kind: "machine", machine }, at }),
    (called) => folderLookOf(where, at, called),
    (why): FolderLook => ({
      kind: "refused",
      why: `${at} could not be read: ${FAILED}: ${why}`,
    }),
  );

export type FolderPlace =
  | { readonly kind: "none" }
  | { readonly kind: "on"; readonly where: string; readonly browse: Browse };

export const FOLDERS_NOWHERE: FolderPlace = { kind: "none" };

export const foldersOnMachine = (
  call: Call,
  machine: string,
  where: string,
): FoldersOn => ({
  kind: "on",
  where,
  browse: (at) => foldersListed(call, { kind: "machine", machine }, at),
});

export type FoldersOn = Extract<FolderPlace, { readonly kind: "on" }>;

export const foldersOfGarden = (
  call: Call,
  garden: TendyId,
  where: string,
): FoldersOn => ({
  kind: "on",
  where,
  browse: (at) => foldersListed(call, { kind: "garden", garden }, at),
});

const useFolderRead = (browse: Browse, at: string | null): FolderRead => {
  const [read, setRead] = useState<FolderRead>({ kind: "reading", at });
  const browsing = useRef(browse);
  browsing.current = browse;
  useEffect(() => {
    let live = true;
    setRead({ kind: "reading", at });
    void browsing.current(at).then((answer) => {
      if (live) setRead(answer);
    });
    return () => {
      live = false;
    };
  }, [at]);
  return read;
};

const ROW_ICON: Readonly<Record<FolderRow["kind"], "up" | "folder">> = {
  up: "up",
  known: "folder",
  folder: "folder",
};

const startOf = (value: Json): string | null =>
  typeof value === "string" ? folderPathOf(value) : null;

const isFilter = (typed: string): boolean =>
  typed !== "" && !typed.startsWith("/");

const cursorAt = (found: number, typed: string): number => {
  if (found >= 0) return found;
  return isFilter(typed) ? 0 : -1;
};

function GroupHeading({ group }: { readonly group: FolderGroup }) {
  if (group.kind === "known")
    return (
      <div
        aria-hidden="true"
        className="truncate px-3 pb-1 pt-[6px] text-eyebrow uppercase text-faint"
      >
        {group.label}
      </div>
    );
  return (
    <div
      aria-hidden="true"
      className={cx(
        "px-3 pb-1 pt-[6px] font-mono text-meta text-muted",
        BREAKABLE_WORDS,
      )}
    >
      <Breakable text={group.at} />
    </div>
  );
}

type PickerProps = {
  readonly title: string;
  readonly value: Json;
  readonly takes: FolderTakes;
  readonly place: Extract<FolderPlace, { kind: "on" }>;
  readonly onTake: (path: string) => void;
  readonly onClose: () => void;
};

export function FolderPicker({
  title,
  value,
  takes,
  place,
  onTake,
  onClose,
}: PickerProps) {
  const [shownAt, setShownAt] = useState<string | null>(() => startOf(value));
  const [typed, setTyped] = useState("");
  const [cursor, setCursor] = useState<string | null>(null);
  const root = useRef<HTMLDivElement | null>(null);
  const trap = useOverlayFocus(
    root,
    'input[type="search"]',
    ALWAYS_RETURNS_FOCUS,
  );
  const ids = useId();
  const read = useFolderRead(place.browse, folderAimOf(shownAt, typed).at);
  const view = folderPickerView({ read, typed, where: place.where, takes });
  const rows = view.groups.flatMap((group) => group.rows);
  const found = rows.findIndex((row) => row.key === cursor);
  const at = cursorAt(found, typed);
  const under = rows[at] ?? null;
  const go = (path: string | null): void => {
    setShownAt(path);
    setTyped("");
    setCursor(null);
  };
  const take = (): void => {
    if (view.take !== null) onTake(view.take.path);
  };
  const entered = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.metaKey || event.ctrlKey) return take();
    if (under !== null) return go(under.path);
    if (typed.startsWith("/")) go(folderPathOf(typed));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Tab") {
      event.stopPropagation();
      return trap(event);
    }
    const moves: Readonly<Record<string, number>> = {
      ArrowDown: at + 1,
      ArrowUp: Math.max(at, 0) - 1,
    };
    const to = moves[event.key];
    const moving = to !== undefined && rows.length > 0;
    const entering = event.key === "Enter" && !event.nativeEvent.isComposing;
    if (event.key !== "Escape" && !moving && !entering) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") return onClose();
    if (moving) return setCursor(rows[(to + rows.length) % rows.length]!.key);
    entered(event);
  };
  const optionId = (row: FolderRow): string => `${ids}-${row.key}`;
  return (
    <ModalLayer
      dismiss={onClose}
      className="fixed inset-0 z-[var(--z-dialog)] flex items-start justify-center bg-scrim pt-[120px]"
      onClick={(event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <ModalPanel
        ref={root}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="flex max-h-[min(520px,calc(100dvh-140px))] w-[440px] max-w-[calc(100vw-32px)] flex-col overflow-hidden rounded-palette bg-surface shadow-pop"
        onKeyDown={onKeyDown}
        data-folder-picker=""
      >
        <div className="flex h-9 flex-none items-center gap-2 border-b border-line pl-3 pr-1 text-meta font-semibold text-muted">
          <span className="min-w-0 flex-1 truncate">{title}</span>
          <GlyphPress
            glyph="x"
            words="Close"
            keys={null}
            look="square"
            current={false}
            disabled={false}
            onPress={onClose}
          />
        </div>
        <div
          className={cx(
            "flex h-10 flex-none items-center gap-2 border-b border-line px-3 text-muted touch:h-auto touch:min-h-11",
            UNDERLINE_FOCUS_RING,
          )}
        >
          <Icon name="search" size={14} />
          <input
            type="search"
            aria-label={view.hint}
            placeholder={view.hint}
            autoCorrect="off"
            autoCapitalize="off"
            autoComplete="off"
            spellCheck={false}
            aria-activedescendant={under === null ? undefined : optionId(under)}
            className="min-w-0 flex-1 appearance-none border-0 bg-transparent p-0 font-mono text-ui text-ink outline-none placeholder:font-sans placeholder:text-faint touch:min-h-11 [&::-webkit-search-cancel-button]:appearance-none"
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value);
              setCursor(null);
            }}
          />
        </div>
        <div
          role="listbox"
          aria-label={title}
          className="min-h-0 flex-1 overflow-y-auto p-[6px] outline-none"
        >
          {view.groups.map((group) => (
            <div key={group.label} role="group" aria-label={group.label}>
              <GroupHeading group={group} />
              {group.rows.map((row) => (
                <div
                  key={row.key}
                  role="option"
                  id={optionId(row)}
                  aria-selected={row === under}
                  title={row.path}
                  className={cx(
                    "flex min-h-8 cursor-pointer items-center gap-2 rounded-tab px-3 py-1 text-muted touch:min-h-11",
                    row === under
                      ? "bg-selected"
                      : "bg-transparent hover:bg-hover",
                  )}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => go(row.path)}
                >
                  <Icon name={ROW_ICON[row.kind]} size={13} />
                  <span
                    className={cx(
                      "min-w-0 flex-1 text-ui text-ink [overflow-wrap:anywhere]",
                      row.kind === "known" && "font-mono",
                    )}
                  >
                    {row.label}
                  </span>
                </div>
              ))}
            </div>
          ))}
          {view.words === null ? null : (
            <p
              role={view.tone === "refused" ? "alert" : "status"}
              className={cx(
                "m-0 break-words px-3 py-2 text-meta",
                view.tone === "refused" ? "text-red" : "text-muted",
              )}
            >
              {view.words}
            </p>
          )}
        </div>
        {view.take === null ? null : (
          <div className="flex flex-none items-center gap-2 border-t border-line px-3 py-2">
            <span className="min-w-0 flex-1" />
            <Kbd>⌘↵</Kbd>
            <span title={view.take.path} className="min-w-0">
              <Press kind="primary" icon="check" onClick={take}>
                <span className="max-w-[300px] truncate">
                  {view.take.label}
                </span>
              </Press>
            </span>
          </div>
        )}
      </ModalPanel>
    </ModalLayer>
  );
}

export function FolderField({
  label,
  value,
  takes,
  place,
  onChoose,
}: {
  readonly label: string;
  readonly value: Json;
  readonly takes: FolderTakes;
  readonly place: Extract<FolderPlace, { kind: "on" }>;
  readonly onChoose: (path: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const path = typeof value === "string" ? value : "";
  return (
    <span className="inline-flex min-w-0 max-w-full flex-wrap items-center gap-2">
      <span
        data-folder-shown=""
        className={cx(
          "min-w-0 text-meta",
          BREAKABLE_WORDS,
          path === "" ? "text-muted" : "font-mono text-ink",
        )}
      >
        {path === "" ? NOTHING_CHOSEN[takes] : <Breakable text={path} />}
      </span>
      <Press kind="quiet" icon="folder" onClick={() => setOpen(true)}>
        Browse
      </Press>
      {open ? (
        <FolderPicker
          title={label}
          value={value}
          takes={takes}
          place={place}
          onTake={(taken) => {
            setOpen(false);
            if (taken !== path) onChoose(taken);
          }}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </span>
  );
}
