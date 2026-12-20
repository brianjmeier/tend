import { useEffect, useRef, useState } from "react";

import {
  answersOf,
  waitOf,
  type Call,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { askLineOf } from "../../../../packages/view/src/asks";
import { Suggestion, SUGGESTION_MS } from "../kit/suggestion";
import type { AskNote, AskNotifier, WindowFocus } from "./alerts";

export const NOTE_LINE_AT_MOST = 1_000;

type AskRow = {
  readonly key: string;
  readonly tendy: TendyId;
  readonly name: string;
  readonly ask: Call;
};

const noticeKeyOf = (ask: Call): string =>
  `${ask.id} ${ask.changes.filter((change) => change.options === "changed").length}`;

type AskNotice =
  | { readonly kind: "one"; readonly key: string; readonly row: AskRow }
  | {
      readonly kind: "many";
      readonly key: string;
      readonly rows: readonly AskRow[];
    };

const waits = (row: AskRow): boolean => waitOf(row.ask).kind === "blocks";

const cut = (line: string): string =>
  [...line].length > NOTE_LINE_AT_MOST
    ? `${[...line].slice(0, NOTE_LINE_AT_MOST - 1).join("")}…`
    : line;

export const pastTimeNoteOf = (name: string, ask: Call): AskNote => ({
  title: name,
  body: `Past its time, still waiting: ${cut(askLineOf(ask))}`,
});

const noteBody = (ask: Call, line: string): string => {
  if (ask.wants.kind === "look") return `Look: ${line}`;
  return waitOf(ask).kind === "blocks" ? `Waiting: ${line}` : line;
};

export const askNoteOf = (name: string, ask: Call): AskNote => ({
  title: name,
  body: noteBody(ask, cut(askLineOf(ask))),
});

const noticeOf = (rows: readonly AskRow[]): AskNotice => {
  const [only] = rows;
  if (rows.length === 1 && only !== undefined)
    return { kind: "one", key: only.key, row: only };
  return { kind: "many", key: rows.map((row) => row.key).join("\n"), rows };
};

const rowsOf = (notice: AskNotice): readonly AskRow[] =>
  notice.kind === "one" ? [notice.row] : notice.rows;

const noticeKeys = (notice: AskNotice): readonly string[] =>
  rowsOf(notice).map((row) => row.key);

const standingWith = (
  current: readonly AskNotice[],
  rows: readonly AskRow[],
  fresh: readonly AskRow[],
  inView: ReadonlySet<TendyId>,
): readonly AskNotice[] => {
  const standing = new Set(current.flatMap(noticeKeys));
  const kept = rows.filter(
    (row) => standing.has(row.key) && !inView.has(row.tendy),
  );
  if (fresh.length === 0 && kept.length === standing.size) return current;
  const merged = [...kept, ...fresh];
  return merged.length === 0 ? [] : [noticeOf(merged)];
};

export type AskNoticesProps = {
  readonly asks: readonly Call[];
  readonly quiet: (ask: Call) => boolean;
  readonly connected: boolean;
  readonly nameOf: (tendy: TendyId) => string;
  readonly inView: ReadonlySet<TendyId>;
  readonly notifier: AskNotifier;
  readonly focus: WindowFocus;
  readonly still: boolean;
  readonly onOpenTendy: (tendy: TendyId) => void;
  readonly onOpenAll: () => void;
};

export function AskNotices({
  asks,
  quiet,
  connected,
  nameOf,
  inView,
  notifier,
  focus,
  still,
  onOpenTendy,
  onOpenAll,
}: AskNoticesProps) {
  const [notices, setNotices] = useState<readonly AskNotice[]>([]);
  const known = useRef(new Set<string>());
  const pastTime = useRef(new Set<string>());
  const pastTimeTaken = useRef(false);
  const primed = useRef(false);
  const latest = useRef({ quiet, nameOf, inView, notifier, focus });
  latest.current = { quiet, nameOf, inView, notifier, focus };

  const viewing = [...inView].sort().join(" ");
  const hushed = asks
    .filter(quiet)
    .map((ask) => ask.id)
    .join(" ");

  const drop = (keys: readonly string[]) =>
    setNotices((current) =>
      current.filter(
        (notice) => !noticeKeys(notice).some((key) => keys.includes(key)),
      ),
    );

  useEffect(() => {
    if (!connected) {
      primed.current = false;
      return;
    }
    const now = latest.current;
    const all = asks.map((ask): AskRow => ({
      key: noticeKeyOf(ask),
      tendy: ask.from,
      name: now.nameOf(ask.from),
      ask,
    }));
    const rows = all.filter((row) => !now.quiet(row.ask));
    const unknown = rows.filter((row) => !known.current.has(row.key));
    all.forEach((row) => known.current.add(row.key));
    const late = asks.filter(
      (one) =>
        answersOf(one.wants)?.overdue === true && !pastTime.current.has(one.id),
    );
    late.forEach((one) => pastTime.current.add(one.id));
    if (pastTimeTaken.current)
      late
        .filter((one) => !now.quiet(one))
        .forEach(
          (one) =>
            void now.notifier
              .notify(pastTimeNoteOf(now.nameOf(one.from), one))
              .catch(() => {}),
        );
    pastTimeTaken.current = true;
    if (!primed.current) {
      primed.current = true;
      return;
    }
    const fresh = unknown.filter((row) => !now.inView.has(row.tendy));
    setNotices((current) => standingWith(current, rows, fresh, now.inView));
    if (fresh.length === 0 || now.focus.focused()) return;
    fresh.forEach(
      (row) =>
        void now.notifier.notify(askNoteOf(row.name, row.ask)).catch(() => {}),
    );
  }, [asks, connected, viewing, hushed]);

  return (
    <div
      data-ask-notices=""
      className="pointer-events-none mr-3 flex max-h-full min-h-0 max-w-[min(480px,calc(100%-24px))] flex-col items-end gap-2 self-end"
    >
      {notices.map((notice) => {
        const open = () => {
          if (notice.kind === "one") onOpenTendy(notice.row.tendy);
          else onOpenAll();
          drop(noticeKeys(notice));
        };
        const waiting = rowsOf(notice).some(waits);
        return (
          <div
            key={notice.key}
            data-ask-notice=""
            className="pointer-events-auto flex min-h-0 max-w-full flex-col"
          >
            <Suggestion
              ms={waiting ? null : SUGGESTION_MS}
              dismissLabel="Dismiss"
              still={still}
              action={{ label: "Open", icon: "arrow_ur", onPress: open }}
              onDismiss={() => drop(noticeKeys(notice))}
              head={
                <>
                  {notice.kind === "one" ? (
                    <span className="mr-2 font-medium">{notice.row.name}</span>
                  ) : (
                    <span className="mr-2">{`${notice.rows.length} new questions`}</span>
                  )}
                  {waiting ? (
                    <span className="inline-flex h-[18px] items-center rounded-chip px-[6px] align-middle text-fact text-waits-text">
                      waiting
                    </span>
                  ) : null}
                </>
              }
            >
              {notice.kind === "one" ? askLineOf(notice.row.ask) : null}
            </Suggestion>
          </div>
        );
      })}
    </div>
  );
}
