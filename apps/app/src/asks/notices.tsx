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
import { cx } from "../kit/icons";
import { WAITS } from "../kit/waits";

export const NOTE_LINE_AT_MOST = 1_000;

type AskRow = {
  readonly key: string;
  readonly tendy: TendyId;
  readonly name: string;
  readonly ask: Call;
};

const noticeKeyOf = (ask: Call): string =>
  `${ask.id} ${ask.changes.filter((change) => change.options === "changed").length}`;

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

export type AskNoticesProps = {
  readonly asks: readonly Call[];
  readonly quiet: (ask: Call) => boolean;
  readonly connected: boolean;
  readonly nameOf: (tendy: TendyId) => string;
  readonly inView: ReadonlySet<TendyId>;
  readonly inSettings: readonly TendyId[];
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
  inSettings,
  notifier,
  focus,
  still,
  onOpenTendy,
  onOpenAll,
}: AskNoticesProps) {
  const [notices, setNotices] = useState<readonly AskRow[]>([]);
  const [focused, setFocused] = useState<string | null>(null);
  const exiting = useRef<ReadonlySet<string>>(new Set());
  const known = useRef(new Set<string>());
  const pastTime = useRef(new Set<string>());
  const pastTimeTaken = useRef(false);
  const primed = useRef(false);
  const latest = useRef({ quiet, nameOf, inView, inSettings, notifier, focus });
  latest.current = { quiet, nameOf, inView, inSettings, notifier, focus };

  const viewing = [...inView].sort().join(" ");
  const settings = inSettings.join(" ");
  const hushed = asks
    .filter(quiet)
    .map((ask) => ask.id)
    .join(" ");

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
    // Reconcile existing actions even on reconnect, without announcing backlog.
    const fresh = primed.current
      ? unknown.filter((row) => !now.inView.has(row.tendy))
      : [];
    primed.current = true;
    // An open Settings chat already draws its questions. Keep system
    // notifications independent of the in-window notice.
    const covered = (row: AskRow) => now.inSettings.includes(row.tendy);
    const arrivals = fresh.filter((row) => !covered(row));
    // An expired notice can still be visible while it fades out.
    const expired = exiting.current;
    setNotices((current) => {
      if (!current.length && !arrivals.length) return current;
      const standing = new Set(current.map((row) => row.key));
      const kept = rows.filter(
        (row) =>
          standing.has(row.key) &&
          !now.inView.has(row.tendy) &&
          !covered(row) &&
          !expired.has(row.key),
      );
      return [...kept, ...arrivals];
    });
    if (fresh.length === 0 || now.focus.focused()) return;
    fresh.forEach(
      (row) =>
        void now.notifier.notify(askNoteOf(row.name, row.ask)).catch(() => {}),
    );
  }, [asks, connected, viewing, settings, hushed]);

  // Keep an individual action pointed at the same agent while it has focus.
  const held = notices.find((row) => row.key === focused);
  const visible = held ? [held] : notices;
  const only = visible.length === 1 ? visible[0] : undefined;
  const waiting = visible.some(waits);
  const keys = new Set(visible.map((row) => row.key));
  const drop = () => {
    setFocused(null);
    setNotices((current) => current.filter((row) => !keys.has(row.key)));
  };
  const open = () => {
    if (only) onOpenTendy(only.tendy);
    else onOpenAll();
    drop();
  };
  return (
    <div
      data-ask-notices=""
      className="pointer-events-none mr-3 flex max-h-full min-h-0 max-w-[min(480px,calc(100%-24px))] flex-col items-end gap-2 self-end"
    >
      {visible.length === 0 ? null : (
        <div
          key={only?.key ?? "group"}
          data-ask-notice=""
          className="pointer-events-auto flex min-h-0 max-w-full flex-col"
          onFocus={() => setFocused(only?.key ?? null)}
          onBlur={(event) => {
            if (
              !(event.relatedTarget instanceof Node) ||
              !event.currentTarget.contains(event.relatedTarget)
            )
              setFocused(null);
          }}
        >
          <Suggestion
            timerKey={JSON.stringify([...keys].sort())}
            ms={waiting ? null : SUGGESTION_MS}
            dismissLabel="Dismiss"
            still={still}
            action={{ label: "Open", icon: "arrow_ur", onPress: open }}
            onDismiss={drop}
            onLeaving={() => {
              exiting.current = keys;
            }}
            head={
              <>
                {only ? (
                  <span className="mr-2 font-medium">{only.name}</span>
                ) : (
                  <span className="mr-2">{visible.length} new questions</span>
                )}
                {waiting ? (
                  <span
                    className={cx(
                      "inline-flex h-[18px] items-center rounded-chip px-[6px] align-middle text-fact",
                      WAITS.marked,
                    )}
                  >
                    waiting
                  </span>
                ) : null}
                {held && notices.length > 1 ? (
                  <span className="ml-2 text-meta text-muted">
                    {notices.length - 1} more pending
                  </span>
                ) : null}
              </>
            }
          >
            {only ? askLineOf(only.ask) : null}
          </Suggestion>
        </div>
      )}
    </div>
  );
}
