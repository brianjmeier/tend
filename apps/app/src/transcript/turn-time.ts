import { createContext, useContext } from "react";

import type {
  Row,
  TranscriptRow,
} from "../../../../packages/protocol/src/index";

export type ViewerClock = {
  readonly timeZone: string;
  readonly locale: string;
};

const agentSide = (kind: TranscriptRow["kind"] | null): boolean =>
  kind === "agent" ||
  kind === "tool" ||
  kind === "thinking" ||
  kind === "switched";

const opensAfter = (
  kind: TranscriptRow["kind"],
  previous: TranscriptRow["kind"] | null,
): boolean =>
  kind === "person" ||
  kind === "answer" ||
  kind === "mail" ||
  (agentSide(kind) && !agentSide(previous));

const isAnswerLetter = (row: TranscriptRow): boolean =>
  row.kind === "mail" && row.about.kind === "answer";

export const turnTimesOf = (
  rows: readonly Row[],
): ReadonlyMap<number, string> =>
  new Map(
    rows.flatMap((one, index) =>
      !isAnswerLetter(one.row) &&
      opensAfter(one.row.kind, rows[index - 1]?.row.kind ?? null)
        ? [[one.n, one.at] as const]
        : [],
    ),
  );

type Shape = "day" | "time" | "date";

const SHAPES: Readonly<Record<Shape, Intl.DateTimeFormatOptions>> = {
  day: { year: "numeric", month: "2-digit", day: "2-digit" },
  time: { hour: "numeric", minute: "2-digit" },
  date: { month: "short", day: "numeric" },
};

const formats = new Map<string, Intl.DateTimeFormat>();

const formatOf = (
  locale: string,
  timeZone: string,
  shape: Shape,
): Intl.DateTimeFormat => {
  const key = `${locale}|${timeZone}|${shape}`;
  const kept =
    formats.get(key) ??
    new Intl.DateTimeFormat(locale, { timeZone, ...SHAPES[shape] });
  formats.set(key, kept);
  return kept;
};

const dayOf = (instant: number, timeZone: string): string =>
  formatOf("en-CA", timeZone, "day").format(instant);

export const atWords = (at: string, now: number, clock: ViewerClock): string =>
  instantWords(Date.parse(at), now, clock);

export const instantWords = (
  instant: number,
  now: number,
  clock: ViewerClock,
): string => {
  const { timeZone, locale } = clock;
  const time = formatOf(locale, timeZone, "time").format(instant);
  if (dayOf(instant, timeZone) === dayOf(now, timeZone)) return time;
  return `${formatOf(locale, timeZone, "date").format(instant)} ${time}`;
};

export type Seen = { readonly now: number; readonly viewer: ViewerClock };

export const SeenContext = createContext<Seen | null>(null);

export const useSeen = (): Seen => {
  const seen = useContext(SeenContext);
  if (seen === null)
    throw new Error(
      "The transcript hands its viewer's clock in above its rows.",
    );
  return seen;
};
