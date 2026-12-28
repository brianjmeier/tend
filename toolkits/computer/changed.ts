import { sleep } from "tend";
import type { Told } from "./driver";
import { macOf, panelOver, type Doing } from "./mac";
import {
  changedRows,
  isCutByTime,
  mayBeOld,
  rowsTouched,
  type Window,
} from "./seen";
import { NO_ROWS_BEFORE, OLD_AFTER, plain, quoted, whyNoRows } from "./words";

// For the reading after an action and its list of windows together.
const READ_MS = 2_000;

/** What is held against an earlier reading. */
const AGAINST = {
  include_screenshot: false,
  tree_format: "both",
  timeout_ms: READ_MS,
} as const;

const SETTLES_MS = 40;

// An app takes this long to open a window. The driver does not wait for it after a menu.
const OPENS_MS = 400;

// An app whose window takes this long to read is not read twice.
const SLOW_MS = 200;

const MOST_ROWS = 40;

const MOST_WINDOWS = 5;

const LONGEST_ROW = 300;

const TOO_SLOW =
  "This window takes long to read, so what changed in it was not read. Look again, and judge by that, before you go on.";

const NOT_READ =
  "What changed in this window was not read. Look, and judge by that, before you go on.";

const UNCHANGED =
  "No row of your latest look has changed after this yet. Look again before you repeat it.";

/** What an action changed in its window, so that a look is often not needed. */
export type Changed = {
  /** Null when there is nothing to tell. */
  readonly words: string | null;
  /** Whether a change was seen. That none was is no proof, least of all in a window without rows. */
  readonly isSeen: boolean;
  /** The rows that changed, when nothing but rows did. */
  readonly rows: ReadonlySet<string>;
};
const unseen = (words: string | null): Changed => ({
  words,
  isSeen: false,
  rows: new Set(),
});

/** Names the windows an action opened, which shows them to the Tendy. */
const namesOpened = (
  { tend, who }: Doing,
  app: string,
  opened: readonly Window[],
): readonly string[] => {
  const named = opened.slice(0, MOST_WINDOWS);
  macOf(tend).showed(who.tendy, named);
  return [
    ...named.map(
      (one) =>
        `${app} also has window ${one.window} open: ${quoted(one.title)}`,
    ),
    ...(opened.length > MOST_WINDOWS
      ? [
          `${opened.length - MOST_WINDOWS} more windows opened. List them with computer.windows.`,
        ]
      : []),
  ];
};

/** What a menu did in a window that has no look to hold it against: only the windows it opened. */
const openedAlone = async (doing: Doing, target: Window): Promise<Changed> => {
  const mac = macOf(doing.tend);
  let opened = await mac.openedBy(doing, target);
  if (opened.length === 0) {
    await sleep(doing.tend.world.clock, OPENS_MS, doing.signal);
    opened = await mac.openedBy(doing, target);
  }
  return unseen(
    [...namesOpened(doing, target.app, opened), NOT_READ].join("\n"),
  );
};

const changedBy = async (
  doing: Doing,
  target: Window,
  /** Told whether the window is being read now, and does not wait behind another call. */
  reads: (now: boolean) => void,
): Promise<Changed> => {
  const { tend, who } = doing;
  const { window, app } = target;
  const mac = macOf(tend);
  const seen = mac.seen(who.tendy, window);
  if (seen === null) return openedAlone(doing, target);
  if (seen.reading === null) return unseen(null);
  if (mac.isSlow(window)) return unseen(TOO_SLOW);
  const read = (since: string): Promise<Told> =>
    mac
      .after(doing, target, { ...AGAINST, since }, () => reads(true))
      .finally(() => reads(false));
  const { clock } = tend.world;
  const began = clock.now();
  let now = await read(seen.reading);
  if (
    now.kind === "told" &&
    now.facts.since_status === "no_change" &&
    clock.now() - began < SLOW_MS
  ) {
    await new Promise<void>((resolve) => {
      clock.setTimeout(resolve, SETTLES_MS);
    });
    now = await read(
      typeof now.facts.snapshot_id === "string"
        ? now.facts.snapshot_id
        : seen.reading,
    );
  }
  if (now.kind === "refused")
    return unseen(
      "This window could not be read afterwards, and may have closed. List the windows again.",
    );
  // It ended at another row than the one before, so the rows after that would seem gone.
  if (isCutByTime(now.facts)) return unseen(TOO_SLOW);
  const { snapshot_id: reading } = now.facts;
  const status = now.facts.since_status;
  const why = whyNoRows(now.facts);
  // The next reading is held against one that had rows.
  if (why === null)
    mac.readAfter(who.tendy, seen, {
      reading: typeof reading === "string" ? reading : null,
    });
  const opened = await mac.openedBy(doing, target);
  // Rows of a page that only came now are no change of this action's.
  const rows =
    status === "diff" && !seen.isMissingRows && why === null
      ? changedRows(now.facts)
      : [];
  const isOld = mayBeOld(now.facts);
  const words = [
    ...(why === null ? [] : [why]),
    ...(seen.isMissingRows ? [NO_ROWS_BEFORE] : []),
    ...(isOld ? [OLD_AFTER] : []),
    ...(rows.length === 0
      ? status === "no_change" && !isOld && !seen.isMissingRows && why === null
        ? [UNCHANGED]
        : []
      : [
          "What changed in the window's rows (+ new, ~ changed, - gone):",
          ...rows.slice(0, MOST_ROWS).map((row) => plain(row, LONGEST_ROW)),
          ...(rows.length > MOST_ROWS
            ? [`${rows.length - MOST_ROWS} more rows changed. Look again.`]
            : []),
        ]),
    ...namesOpened(doing, app, opened),
  ];
  return {
    words: words.length === 0 ? null : words.join("\n"),
    isSeen: rows.length > 0 || opened.length > 0,
    rows:
      rows.length > 0 && opened.length === 0
        ? rowsTouched(now.facts)
        : new Set(),
  };
};

/** Whether each of these rows changed once more with nothing done since, as those of a clock do. */
export const changeByThemselves = async (
  doing: Doing,
  target: Window,
  rows: ReadonlySet<string>,
): Promise<boolean> => {
  const mac = macOf(doing.tend);
  const since = mac.seen(doing.who.tendy, target.window)?.reading ?? null;
  if (rows.size === 0 || since === null || mac.isSlow(target.window))
    return false;
  const { clock } = doing.tend.world;
  const late = new AbortController();
  const timer = clock.setTimeout(() => late.abort(), READ_MS);
  const now = await mac
    .after(
      { ...doing, signal: AbortSignal.any([doing.signal, late.signal]) },
      target,
      { ...AGAINST, since },
      () => {},
    )
    .catch(() => null)
    .finally(() => clock.clearTimeout(timer));
  if (now?.kind !== "told" || isCutByTime(now.facts)) return false;
  const again = rowsTouched(now.facts);
  return [...rows].every((one) => again.has(one));
};

/** The same, or that nothing was read when it takes too long. The action was sent, so nothing that ends the reading makes it undone. */
export const changedInTime = async (
  doing: Doing,
  target: Window,
): Promise<Changed> => {
  const { clock } = doing.tend.world;
  const late = new AbortController();
  let isReading = false;
  const read = (): Promise<Changed> =>
    changedBy(
      {
        ...doing,
        signal: AbortSignal.any([doing.signal, late.signal]),
      },
      target,
      (now) => {
        isReading = now;
      },
    );
  return new Promise((resolve) => {
    const timer = clock.setTimeout(() => {
      resolve(unseen(isReading ? TOO_SLOW : NOT_READ));
      late.abort();
    }, READ_MS);
    void read()
      .catch((error: unknown) => unseen(panelOver(error)))
      .then((changed) => {
        clock.clearTimeout(timer);
        resolve(changed);
      });
  });
};
