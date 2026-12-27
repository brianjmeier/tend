import {
  at,
  decodeWith,
  saysWords,
  SEGMENT_BYTES,
  struct,
  transcriptRow,
  WHOLE_PARTS,
  wordsOf,
  wordsPattern,
  type At,
  type Cursor,
  type Cut,
  type PersonLine,
  type Row,
  type TranscriptPage,
  type TranscriptRow,
  type TurnEdge,
  type WholePart,
  type WholeSegment,
} from "../../../../packages/protocol/src/index";
import {
  FileError,
  folderOf,
  nameOf,
  nowAt,
  type Clock,
  type Files,
} from "../../../../packages/world/src/index";
import { serially } from "../scope/serial";
import type { Report } from "../scope/task";
import type { Releasable, Resting } from "./resting";
import { wordIndex, type Near } from "./word-index";
import { sentOf } from "./draft";

export type {
  Cursor,
  PersonLine,
  Row,
  TranscriptPage,
} from "../../../../packages/protocol/src/index";

export type TurnRow = TranscriptRow;

export const PAGE = 50;

export const WHOLES_BYTES = 256 * 1024 * 1024;

type Stored = { readonly at: At; readonly row: TurnRow };

const stored = struct<Stored>({ at, row: transcriptRow });

export const rowLine = (at: At, row: TurnRow): string =>
  `${JSON.stringify({ at, row })}\n`;

export type Whole = { readonly part: WholePart; readonly text: string };

export type Kept = { readonly row: TurnRow; readonly wholes: readonly Whole[] };

export type Found =
  | { readonly kind: "standing"; readonly row: Row }
  | { readonly kind: "cut" }
  | { readonly kind: "none" };

export type WholeRead =
  | { readonly kind: "read"; readonly segment: WholeSegment }
  | { readonly kind: "refused"; readonly why: string };

export type Transcript = Releasable & {
  append(rows: readonly TurnRow[]): Promise<readonly Row[]>;
  appendAt(at: At, rows: readonly TurnRow[]): Promise<readonly Row[]>;
  every(): Promise<readonly Row[]>;
  answersAndMarks(): Promise<readonly Row[]>;
  keep(rows: readonly Kept[]): Promise<readonly Row[]>;
  whole(n: number, part: WholePart, from: number): Promise<WholeRead>;
  dropWholes(): Promise<void>;
  page(at: Cursor | null): Promise<TranscriptPage>;
  mark(): Promise<number>;
  upTo(point: number, before: number): Promise<TranscriptPage>;
  saying(words: string, point: number | null): Promise<readonly number[]>;
  near(words: string, point: number | null): Promise<Near>;
  personLines(): Promise<readonly PersonLine[]>;
  sent(): Promise<readonly string[]>;
  standing(): Promise<readonly Row[]>;
  at(n: number): Promise<Found>;
  rows(): Promise<readonly TurnRow[]>;
  last(count: number): Promise<readonly TurnRow[]>;
};

type Span = { readonly from: number; readonly to: number };

const spanOf = (cursor: Cursor | null, numbers: readonly number[]): Span => {
  const total = numbers.length;
  if (cursor === null) return { from: Math.max(0, total - PAGE), to: total };
  if (cursor.kind === "before") {
    const below = numbers.findIndex((n) => n >= cursor.row);
    const to = below < 0 ? total : below;
    return { from: Math.max(0, to - PAGE), to };
  }
  const above = numbers.findIndex((n) => n > cursor.row);
  const from = above < 0 ? total : above;
  return { from, to: Math.min(from + PAGE, total) };
};

const MARKER = '"wentBack"';

const NOT_STANDING = (n: number): string =>
  `row ${n} no longer stands: the conversation went back to an earlier message before it`;

const parsed = (line: string): unknown => {
  try {
    return JSON.parse(line);
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
};

const cutOf = (row: TurnRow, part: WholePart): Cut | null => {
  if (part === "words" && row.kind === "thinking") return row.cut;
  if (part === "output" && row.kind === "tool") return row.cut;
  if (
    part === "summary" &&
    row.kind === "compacted" &&
    row.summary.kind === "said"
  )
    return row.summary.cut;
  if (part === "edits" && row.kind === "tool") return row.edits.cut;
  if (part === "code" && row.kind === "tool" && row.called.kind === "code")
    return row.called.cut;
  return null;
};

type Held = {
  readonly n: number;
  readonly part: WholePart;
  readonly bytes: number;
};

const startsCharacter = (bytes: Uint8Array, at: number): boolean =>
  at >= bytes.length || ((bytes[at] ?? 0) & 0xc0) !== 0x80;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

// Look one byte past the segment to tell EOF from a character crossing
// the boundary. A short read alone need not mean EOF.
const segmentBytes = async (
  files: Files,
  path: string,
  from: number,
): Promise<Uint8Array | null> => {
  if (!Number.isSafeInteger(from) || from < 0) return null;
  const limit = SEGMENT_BYTES + 1;
  const first = await files.readRange(path, from, limit);
  if (first.length === limit) return first;
  const size = await files.size(path);
  if (size === null) throw new FileError("missing", path, "no longer kept");
  if (from > size) return null;
  const length = Math.min(limit, size - from);
  if (first.length >= length) return first;
  const bytes = new Uint8Array(length);
  bytes.set(first);
  let read = first.length;
  while (read < length) {
    const chunk = await files.readRange(path, from + read, length - read);
    if (chunk.length === 0)
      throw new FileError("other", path, "unexpected end of whole text");
    bytes.set(chunk, read);
    read += chunk.length;
  }
  return bytes;
};

const segmentOf = (bytes: Uint8Array, from: number): WholeSegment | null => {
  if (bytes.length <= SEGMENT_BYTES)
    return { text: decoder.decode(bytes), next: null };
  // UTF-8 has at most three continuation bytes. Never back up to the same offset.
  for (let back = 0; back <= 3; back += 1) {
    const end = SEGMENT_BYTES - back;
    if (startsCharacter(bytes, end))
      return { text: decoder.decode(bytes.subarray(0, end)), next: from + end };
  }
  return null;
};

const linesOf = (bytes: Uint8Array): string[] =>
  decoder
    .decode(bytes)
    .split("\n")
    .filter((line) => line !== "");

export const STOPPED_NOTE: TurnRow = {
  kind: "note",
  words: "Stopped.",
  detail: null,
};

export const TAIL_BYTES = 64 * 1024;

const NEWLINE = 0x0a;

export type Edge = { readonly edge: TurnEdge; readonly at: At };

const BOUNDS = ['"kind":"turn"', '"kind":"startedOver"', '"kind":"wentBack"'];

export type Last =
  | { readonly kind: "edge"; readonly edge: Edge }
  | { readonly kind: "none" }
  | { readonly kind: "unmarked" };

const NONE: Last = { kind: "none" };

const seenIn = (line: string): Last | null => {
  if (!BOUNDS.some((bound) => line.includes(bound))) return null;
  const read = decodeWith(stored, parsed(line));
  if (read.kind !== "decoded") return null;
  const row = read.value.row;
  if (row.kind === "turn")
    return { kind: "edge", edge: { edge: row.edge, at: read.value.at } };
  return row.kind === "startedOver" || row.kind === "wentBack" ? NONE : null;
};

export const lastEdge = async (
  files: Files,
  path: string,
  chunk: number,
): Promise<Last> => {
  const size = await files.size(path);
  if (size === null || size === 0) return NONE;
  let end = size;
  let rest = new Uint8Array();
  while (end > 0) {
    const from = Math.max(0, end - chunk);
    const read = await files.readRange(path, from, end - from);
    const bytes = new Uint8Array(read.length + rest.length);
    bytes.set(read);
    bytes.set(rest, read.length);
    const first = from === 0 ? -1 : bytes.indexOf(NEWLINE);
    const whole = from === 0 || first >= 0;
    rest = whole ? bytes.slice(0, Math.max(first, 0)) : bytes;
    for (const line of whole
      ? linesOf(bytes.subarray(first + 1)).reverse()
      : []) {
      const seen = seenIn(line);
      if (seen !== null) return seen;
    }
    end = from;
  }
  return { kind: "unmarked" };
};

export const transcript = (
  files: Files,
  clock: Clock,
  path: string,
  wholesBytes: number,
  report?: Report,
  rest?: Resting,
): Transcript => {
  const wholes = `${folderOf(path)}/whole`;
  const wholeAt = (n: number, part: WholePart): string =>
    `${wholes}/${n}.${part}`;
  let lines: string[] = [];
  const decoded = new Map<number, Row>();
  const unreadable = new Map<number, At>();
  let held: Held[] | null = null;
  const cuts: Span[] = [];
  const replay: Row[] = [];
  let checked = 0;
  let standingNs: number[] | null = null;
  let loaded: Promise<void> | null = null;
  const write = serially();
  let length = 0;
  let separate = false;
  let uncertain = false;
  let uses = 0;
  const writable = () => {
    if (uncertain)
      throw new FileError(
        "other",
        path,
        "uncertain append, reopen before writing",
      );
  };

  const makeIndex = () =>
    wordIndex(
      clock,
      () => lines.length,
      (n) => rowAt(n).row,
    );

  let index = makeIndex();
  const show = (read: string[]): void => {
    lines = read;
    cuts.length = 0;
    replay.length = 0;
    checked = 0;
    decoded.clear();
    standingNs = null;
    index = makeIndex();
  };

  const load = (): Promise<void> => {
    loaded ??= files
      .read(path)
      .catch((error: unknown) => {
        if (error instanceof FileError && error.kind === "missing")
          return new Uint8Array();
        throw error;
      })
      .then(
        (bytes) => {
          // Replace the view together after a failed append. Until this read
          // succeeds, no new row number or search entry is published.
          length = bytes.length;
          separate = length > 0 && bytes[length - 1] !== NEWLINE;
          show(linesOf(bytes));
          lines.forEach((line, n) => {
            if (line.includes(MARKER)) cutBy(rowAt(n));
          });
        },
        (error: unknown) => {
          loaded = null;
          throw error;
        },
      );
    return loaded;
  };

  const unreadableAt = (n: number): At => {
    const at = unreadable.get(n) ?? nowAt(clock);
    unreadable.set(n, at);
    return at;
  };

  const rowAt = (n: number): Row => {
    const known = decoded.get(n);
    if (known !== undefined) return known;
    const read = decodeWith(stored, parsed(lines[n] ?? ""));
    const made: Row =
      read.kind === "decoded"
        ? { n, ...read.value }
        : {
            n,
            at: unreadableAt(n),
            row: {
              kind: "note",
              words: "This row could not be read.",
              detail: read.why,
            },
          };
    decoded.set(n, made);
    return made;
  };

  const cutBy = (row: Row): void => {
    if (row.row.kind !== "wentBack") return;
    cuts.push({ from: row.row.before, to: row.n });
    standingNs = null;
  };

  const stands = (n: number): boolean =>
    !cuts.some((cut) => cut.from <= n && n < cut.to);

  const stoodAt = (
    point: number,
    before = point,
    limit = lines.length,
  ): number[] => {
    const numbers: number[] = [];
    let end = Math.min(lines.length, Math.floor(point), Math.ceil(before));
    // Cuts are in marker order. Walk backwards so each cut can skip straight
    // to its start, even if a later cut already hid the marker itself.
    let i = cuts.length - 1;
    while (end > 0 && numbers.length < limit) {
      const cut = cuts[i];
      if (cut === undefined || cut.to < end) {
        end -= 1;
        numbers.push(end);
      } else {
        i -= 1;
        if (cut.to < point && cut.from < end) end = Math.ceil(cut.from);
      }
    }
    return numbers.reverse();
  };

  const numbersStanding = (): readonly number[] => {
    standingNs ??= stoodAt(lines.length);
    return standingNs;
  };

  const stoodThen = (point: number | null): readonly number[] =>
    point === null ? numbersStanding() : stoodAt(point);

  const heldOf = (name: string): readonly Held[] => {
    const [row, part] = nameOf(name).split(".");
    const n = Number(row);
    const known = WHOLE_PARTS.find((one) => one === part) ?? null;
    if (
      known === null ||
      !Number.isSafeInteger(n) ||
      n < 0 ||
      n >= lines.length
    )
      return [];
    const cut = cutOf(rowAt(n).row, known);
    return cut !== null && cut.kind === "cut" && cut.rest.kind === "kept"
      ? [{ n, part: known, bytes: cut.rest.bytes }]
      : [];
  };

  const heldNow = async (): Promise<Held[]> => {
    if (held !== null) return held;
    const names = await files.list(wholes).catch((error: unknown) => {
      if (error instanceof FileError && error.kind === "missing") return [];
      throw error;
    });
    held = names.flatMap(heldOf).sort((a, b) => a.n - b.n);
    return held;
  };

  const lettingGo = async (all: Held[], before: number): Promise<void> => {
    let total = all.reduce((sum, one) => sum + one.bytes, 0);
    while (total > wholesBytes && all.length > 0 && all[0]!.n < before) {
      const oldest = all.shift()!;
      await files.remove(wholeAt(oldest.n, oldest.part));
      total -= oldest.bytes;
    }
  };

  const persist = async (
    stamp: At,
    kept: readonly Kept[],
  ): Promise<readonly Row[]> => {
    if (kept.length === 0) return [];
    writable();
    await load();
    const rows = kept.map((one) => one.row);
    const added = rows.map((row) => rowLine(stamp, row));
    const first = lines.length;
    const made = rows.map((row, offset): Row => ({
      n: first + offset,
      at: stamp,
      row,
    }));
    // Preserve a torn line byte for byte. Write its delimiter in the same
    // append as the first new row.
    const bytes = encoder.encode((separate ? "\n" : "") + added.join(""));
    const all = kept.some((one) => one.wholes.length > 0)
      ? await heldNow()
      : null;
    const staged: Held[] = [];
    let appending = false;
    try {
      for (const [offset, one] of kept.entries()) {
        for (const whole of one.wholes) {
          const content = encoder.encode(whole.text);
          const n = first + offset;
          await files.writePrivate(wholeAt(n, whole.part), content);
          staged.push({ n, part: whole.part, bytes: content.length });
        }
      }
      appending = true;
      await files.appendPrivate(path, bytes);
    } catch (error) {
      // The owner serializes every write to this transcript. Only a
      // definitely unchanged length permits retry and removal of drafts.
      if (appending) {
        const size = await files.size(path).catch(() => undefined);
        uncertain = size === undefined || (size ?? 0) !== length;
      }
      if (uncertain) {
        loaded = null;
      } else {
        for (const draft of staged) {
          await files
            .remove(wholeAt(draft.n, draft.part))
            .catch((e: unknown) =>
              report?.("removing an uncommitted whole text", e),
            );
        }
      }
      throw error;
    }
    length += bytes.length;
    separate = false;
    for (const row of made) decoded.set(row.n, row);
    lines.push(...added.map((line) => line.slice(0, -1)));
    standingNs?.push(...made.map((row) => row.n));
    made.forEach(cutBy);
    if (all) {
      all.push(...staged);
      // Cleanup cannot turn a durable append into a refused one. Rebuild
      // from the files and retry the size limit at the next whole text.
      await lettingGo(all, first).catch((error: unknown) => {
        held = null;
        report?.("letting go of old whole texts", error);
      });
    }
    return made;
  };

  // Include numbering, whole texts and publication in the same writer turn.
  const keepAt = (stamp: At, kept: readonly Kept[]) =>
    write(() => persist(stamp, kept));

  const keep = (kept: readonly Kept[]): Promise<readonly Row[]> =>
    keepAt(nowAt(clock), kept);

  const append = (rows: readonly TurnRow[]): Promise<readonly Row[]> =>
    keep(rows.map((row) => ({ row, wholes: [] })));

  const appendAt = (
    at: At,
    rows: readonly TurnRow[],
  ): Promise<readonly Row[]> =>
    keepAt(
      at,
      rows.map((row) => ({ row, wholes: [] })),
    );

  const every = async (): Promise<readonly Row[]> => {
    await load();
    return lines.map((_, n) => rowAt(n));
  };

  const answersAndMarks = async (): Promise<readonly Row[]> => {
    await load();
    // Even rows hidden by going back count for replay. Scan new lines only.
    // Both "answer" and the older "answered" begin alike. JSON can spell
    // any letter with a Unicode escape, so always decode those lines too.
    for (; checked < lines.length; checked += 1) {
      const line = lines[checked]!;
      if (
        !line.includes('"answer') &&
        !line.includes(MARKER) &&
        !line.includes('"startedOver"') &&
        !line.includes("\\u")
      )
        continue;
      const one = rowAt(checked);
      const { row } = one;
      if (
        row.kind === "answer" ||
        row.kind === "wentBack" ||
        row.kind === "startedOver" ||
        (row.kind === "person" && row.how.kind === "answered")
      )
        replay.push(one);
    }
    return replay.slice();
  };

  const whole = async (
    n: number,
    part: WholePart,
    from: number,
  ): Promise<WholeRead> => {
    await load();
    if (n >= lines.length)
      return { kind: "refused", why: `this conversation has no row ${n}` };
    if (!stands(n)) return { kind: "refused", why: NOT_STANDING(n) };
    const cut = cutOf(rowAt(n).row, part);
    if (cut === null || cut.kind === "whole")
      return {
        kind: "refused",
        why: `row ${n} has no ${part} that was cut, so there is nothing more to read`,
      };
    if (cut.rest.kind === "lost")
      return {
        kind: "refused",
        why: `row ${n}'s ${part} was cut for good: ${cut.rest.why}`,
      };
    let bytes: Uint8Array | null;
    try {
      bytes = await segmentBytes(files, wholeAt(n, part), from);
    } catch (error) {
      if (!(error instanceof FileError && error.kind === "missing"))
        throw error;
      return {
        kind: "refused",
        why: `the whole of row ${n}'s ${part} is no longer kept: Tend lets the oldest go when a conversation holds more than it keeps of them, and all of them when it is started over`,
      };
    }
    if (bytes === null || !startsCharacter(bytes, 0))
      return {
        kind: "refused",
        why: `byte ${from} is not where a character of row ${n}'s ${part} starts`,
      };
    const segment = segmentOf(bytes, from);
    return segment === null
      ? { kind: "refused", why: `row ${n}'s ${part} contains invalid UTF-8` }
      : { kind: "read", segment };
  };

  const dropWholes = (): Promise<void> =>
    write(async () => {
      writable();
      await files.remove(wholes);
      held = [];
    });

  const page = async (cursor: Cursor | null): Promise<TranscriptPage> => {
    await load();
    const numbers = numbersStanding();
    const { from, to } = spanOf(cursor, numbers);
    const rows = numbers.slice(from, to).map(rowAt);
    const last = numbers[to - 1];
    return {
      rows,
      older:
        from > 0
          ? { kind: "before", row: numbers[from] ?? lines.length }
          : null,
      newer:
        to < numbers.length && last !== undefined
          ? { kind: "after", row: last }
          : null,
    };
  };

  const mark = async (): Promise<number> => {
    await load();
    return lines.length;
  };

  const upTo = async (
    point: number,
    before: number,
  ): Promise<TranscriptPage> => {
    await load();
    const numbers = stoodAt(point, before, PAGE + 1);
    const rows = numbers.slice(-PAGE).map(rowAt);
    const first = rows[0];
    return {
      rows,
      older:
        numbers.length > PAGE && first !== undefined
          ? { kind: "before", row: first.n }
          : null,
      newer: null,
    };
  };

  const saying = async (
    words: string,
    point: number | null,
  ): Promise<readonly number[]> => {
    const pattern = wordsPattern(words);
    if (pattern === null) return [];
    await load();
    return stoodThen(point).filter((n) => saysWords(rowAt(n).row, pattern));
  };

  const near = async (words: string, point: number | null): Promise<Near> => {
    await load();
    const wanted = wordsOf(words).map((one) => one.word);
    return index.near(wanted, () => stoodThen(point));
  };

  const standing = async (): Promise<readonly Row[]> => {
    await load();
    return numbersStanding().map(rowAt);
  };

  const personLines = async (): Promise<readonly PersonLine[]> => {
    const found: PersonLine[] = [];
    let answered: string | null = null;
    for (const { row, at: when } of await standing()) {
      if (row.kind === "agent" && row.words.trim() !== "") answered = row.words;
      if (row.kind === "person") {
        found.push({ line: row.words, answered, at: when, how: row.how });
        answered = null;
      }
      if (row.kind === "answer") {
        found.push(
          ...row.picks.map((pick) => ({
            line: pick.line,
            answered,
            at: when,
            how: pick.how,
          })),
        );
        answered = null;
      }
    }
    return found;
  };

  function* newestFirst(): Iterable<string> {
    const numbers = numbersStanding();
    for (let i = numbers.length - 1; i >= 0; i -= 1) {
      const { row } = rowAt(numbers[i]!);
      if (row.kind === "person") yield row.words;
      if (row.kind === "answer") {
        for (let j = row.picks.length - 1; j >= 0; j -= 1)
          yield row.picks[j]!.line;
      }
    }
  }

  const sent = async (): Promise<readonly string[]> => {
    await load();
    return sentOf(newestFirst());
  };

  const rows = async (): Promise<readonly TurnRow[]> =>
    (await standing()).map((one) => one.row);

  const last = async (count: number): Promise<readonly TurnRow[]> => {
    await load();
    return numbersStanding()
      .slice(-count)
      .map((n) => rowAt(n).row);
  };

  const at = async (n: number): Promise<Found> => {
    await load();
    if (!Number.isSafeInteger(n) || n < 0 || n >= lines.length)
      return { kind: "none" };
    return stands(n) ? { kind: "standing", row: rowAt(n) } : { kind: "cut" };
  };

  const release = (): void => {
    if (uses > 0 || uncertain) return;
    loaded = null;
    held = null;
    show([]);
  };

  const using =
    <Args extends readonly unknown[], T>(
      work: (...args: Args) => Promise<T>,
    ): ((...args: Args) => Promise<T>) =>
    async (...args) => {
      uses += 1;
      try {
        return await work(...args);
      } finally {
        uses -= 1;
        rest?.used(made);
      }
    };

  const made: Transcript = {
    release,
    append: using(append),
    appendAt: using(appendAt),
    every: using(every),
    answersAndMarks: using(answersAndMarks),
    keep: using(keep),
    whole: using(whole),
    dropWholes: using(dropWholes),
    page: using(page),
    mark: using(mark),
    upTo: using(upTo),
    saying: using(saying),
    near: using(near),
    personLines: using(personLines),
    sent: using(sent),
    standing: using(standing),
    at: using(at),
    rows: using(rows),
    last: using(last),
  };
  return made;
};
