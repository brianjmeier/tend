import { Popover } from "@base-ui/react/popover";
import {
  createContext,
  Fragment,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import type {
  FoundWord,
  RowTone,
  TendyId,
  WordsFound,
} from "../../../../packages/protocol/src/index";
import { cx, Icon } from "../kit/icons";
import { FOCUS_RING } from "../kit/primitives";
import { useTimers, type Timers } from "../kit/timers";
import { escapeRegex } from "../../../../packages/protocol/src/model-match";
import { withTendyChips, type TendyRefs } from "./tendy-refs";
import { openedWord } from "./opened-words";
import { WordPanel, type WordAccess } from "./word-card";
import { CAUTION_MARK, WAITS } from "../kit/waits";

export const GATHER_MS = 16;

export const AGAIN_MS = 60_000;

export type FindWords = (
  texts: readonly string[],
) => Promise<WordsFound | null>;

export type Heard = ReadonlyMap<string, FoundWord>;

export type LiveWords = {
  readonly heard: () => Heard;
  readonly listen: (told: () => void) => () => void;
  readonly see: (text: string) => () => void;
  readonly refresh: (said: string) => void;
  readonly stop: () => void;
};

export const liveWordsOf = (find: FindWords, timers: Timers): LiveWords => {
  const shown = new Map<string, number>();
  const unasked = new Set<string>();
  const listening = new Set<() => void>();
  let heard: Heard = new Map();
  let gathering: unknown = null;
  let again: unknown = null;
  let live = true;
  const updated = new Map<string, number>();
  let sequence = 0;
  const ask = async (texts: readonly string[]): Promise<void> => {
    const turn = ++sequence;
    const read = await find(texts);
    if (!live || read === null) return;
    let kept: Map<string, FoundWord> | undefined;
    const current = (said: string) => {
      if ((updated.get(said) ?? 0) > turn) return false;
      updated.set(said, turn);
      return true;
    };
    // Even an unchanged answer must take precedence over older replies.
    for (const said of read.plain) {
      if (!current(said) || !heard.has(said)) continue;
      kept ??= new Map(heard);
      kept.delete(said);
    }
    for (const one of read.found) {
      if (!current(one.said)) continue;
      const was = (kept ?? heard).get(one.said);
      if (
        was?.chip.words === one.chip.words &&
        was.chip.tone === one.chip.tone &&
        was.card === one.card &&
        was.url === one.url
      )
        continue;
      kept ??= new Map(heard);
      kept.set(one.said, one);
    }
    if (!kept) return;
    heard = kept;
    for (const told of listening) told();
  };
  const gather = (): void => {
    gathering = null;
    const texts = [...unasked];
    unasked.clear();
    if (texts.length > 0) void ask(texts);
  };
  const askAgain = (): void => {
    if (shown.size === 0) return void (again = null);
    again = timers.setTimeout(askAgain, AGAIN_MS);
    void ask([...shown.keys()]);
  };
  const unsee = (text: string): void => {
    const left = (shown.get(text) ?? 1) - 1;
    if (left > 0) return void shown.set(text, left);
    shown.delete(text);
    unasked.delete(text);
  };
  return {
    heard: () => heard,
    listen: (told) => {
      listening.add(told);
      return () => void listening.delete(told);
    },
    see: (text) => {
      const seen = shown.get(text) ?? 0;
      shown.set(text, seen + 1);
      if (seen === 0) unasked.add(text);
      if (seen === 0 && gathering === null)
        gathering = timers.setTimeout(gather, GATHER_MS);
      if (again === null) again = timers.setTimeout(askAgain, AGAIN_MS);
      return () => unsee(text);
    },
    refresh: (said) => {
      if (live) void ask([said]);
    },
    stop: () => {
      live = false;
      timers.clearTimeout(gathering);
      timers.clearTimeout(again);
    },
  };
};

export type Piece =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "word"; readonly found: FoundWord };

const BEFORE = "(?<![\\p{L}\\p{N}_#/@=.-])";

const AFTER = "(?![\\p{L}\\p{N}_/@%=-]|\\.[\\p{L}\\p{N}_])";

export const piecesOf = (text: string, heard: Heard): readonly Piece[] => {
  const saids = [...heard.keys()]
    .filter((said) => text.includes(said))
    .sort((one, other) => other.length - one.length);
  if (saids.length === 0) return [{ kind: "text", text }];
  const pieces: Piece[] = [];
  let last = 0;
  for (const match of text.matchAll(
    new RegExp(
      `${BEFORE}(?:${saids.map(escapeRegex).join("|")})${AFTER}`,
      "gu",
    ),
  )) {
    if (match.index > last)
      pieces.push({ kind: "text", text: text.slice(last, match.index) });
    pieces.push({ kind: "word", found: heard.get(match[0])! });
    last = match.index + match[0].length;
  }
  if (last < text.length) pieces.push({ kind: "text", text: text.slice(last) });
  return pieces;
};

type Card = {
  readonly draw: (card: string) => ReactNode;
  readonly access: WordAccess | null;
};

type Source = Card & { readonly words: LiveWords | null };

const LiveWordsContext = createContext<Source | null>(null);

export function LiveWordsIn({
  find,
  draw,
  access,
  children,
}: Card & { readonly find: FindWords | null; readonly children: ReactNode }) {
  const timers = useTimers();
  const [reader, setReader] = useState<{
    find: FindWords;
    words: LiveWords;
  } | null>(null);
  useEffect(() => {
    if (find === null) return setReader(null);
    const words = liveWordsOf(find, timers);
    setReader({ find, words });
    return words.stop;
  }, [find, timers]);
  const words = reader?.find === find ? reader.words : null;
  const drawn = useMemo(() => ({ words, draw, access }), [words, draw, access]);
  return (
    <LiveWordsContext.Provider value={drawn}>
      {children}
    </LiveWordsContext.Provider>
  );
}

const DOT: Readonly<Record<RowTone, string>> = {
  plain: "rounded-full bg-faint",
  ok: "rounded-full bg-green",
  warn: CAUTION_MARK,
  waits: `rounded-full ${WAITS.dot}`,
};

function WordChip({
  found,
  source,
  linked,
}: {
  readonly found: FoundWord;
  readonly source: Source;
  readonly linked: boolean;
}) {
  const status = found.chip.words;
  const known = status !== "";
  const access = source.access;
  const warm = () => {
    if (access?.garden)
      openedWord(access.ask, access.garden, found.said).warm();
  };
  return (
    <Popover.Root>
      <Popover.Trigger
        data-live-word={found.said}
        aria-label={
          linked
            ? `Preview ${found.said}${known ? `, ${status}` : ""}`
            : undefined
        }
        onClick={(event) => event.stopPropagation()}
        onPointerDown={(event) => event.stopPropagation()}
        onPointerEnter={warm}
        onFocus={warm}
        className={cx(
          "relative inline-block max-w-full cursor-pointer rounded-chip border-0 align-baseline text-[max(0.9em,var(--text-meta))] leading-[1.4] font-sans text-ink text-left [overflow-wrap:anywhere] hover:underline",
          linked && "ml-1",
          known || linked
            ? "bg-hover py-px pl-[6px] pr-[7px]"
            : "bg-transparent p-0 text-accent-text underline underline-offset-2",
          FOCUS_RING,
        )}
      >
        {known && (
          <span
            aria-hidden="true"
            className={cx(
              "mr-[5px] inline-block size-[7px] align-[1px]",
              DOT[found.chip.tone],
            )}
          />
        )}
        {linked ? (
          !known && <Icon name="eye" size={13} />
        ) : (
          <span className="font-mono">{found.said}</span>
        )}
        {known && (
          <span className={cx(!linked && "ml-[5px]", "text-muted")}>
            {status}
          </span>
        )}
        <span
          data-hit=""
          aria-hidden="true"
          className="absolute inset-x-0 top-1/2 hidden h-11 -translate-y-1/2 touch:block"
        />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          side="bottom"
          align="start"
          sideOffset={4}
          collisionPadding={8}
          className="z-[var(--z-menu)]"
        >
          <Popover.Popup
            aria-label={found.said}
            className="pops-in max-h-[var(--available-height)] w-[460px] max-w-[calc(100vw-16px)] overflow-y-auto overscroll-contain rounded-palette floating outline-none"
            onClick={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
          >
            <LiveWordsContext.Provider value={null}>
              <WordPanel
                found={found}
                access={source.access}
                draw={source.draw}
                onRefresh={() => source.words?.refresh(found.said)}
              />
            </LiveWordsContext.Provider>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

const useHeard = (words: LiveWords, text: string): Heard => {
  useEffect(() => words.see(text), [words, text]);
  return useSyncExternalStore(words.listen, words.heard);
};

const NOTHING_HEARD: Heard = new Map();

const hearsNothing = (): (() => void) => () => {};

/** Draws the caller again in the same pass as the words that turn into chips. */
export const useRedrawnByWords = (): void => {
  const words = useContext(LiveWordsContext)?.words;
  useSyncExternalStore(
    words?.listen ?? hearsNothing,
    words?.heard ?? (() => NOTHING_HEARD),
  );
};

function LinkChip({
  source,
  words,
  href,
}: {
  readonly source: Source;
  readonly words: LiveWords;
  readonly href: string;
}) {
  const heard = useHeard(words, href);
  const found =
    heard.get(href) ??
    [...heard.values()].find((item) => href.startsWith(item.said + "/"));
  return found === undefined ? null : (
    <WordChip key={found.said} found={found} source={source} linked={true} />
  );
}

const previewOf = (href: string): string | null => {
  try {
    const url = new URL(href);
    if (
      (url.protocol !== "https:" && url.protocol !== "http:") ||
      url.username ||
      url.password
    )
      return null;
    return url.origin + url.pathname.replace(/\/$/, "");
  } catch {
    return null;
  }
};

export function LiveLink({
  href,
  children,
}: {
  readonly href: string;
  readonly children: ReactNode;
}) {
  const source = useContext(LiveWordsContext);
  const preview = useMemo(() => previewOf(href), [href]);
  return (
    <>
      {children}
      {source?.words && preview !== null ? (
        <LinkChip source={source} words={source.words} href={preview} />
      ) : null}
    </>
  );
}

type Line = {
  readonly text: string;
  readonly keyPrefix: string;
  readonly tendies: TendyRefs;
};

function HeardText({
  source,
  words,
  text,
  keyPrefix,
  tendies,
}: Line & { readonly source: Source; readonly words: LiveWords }) {
  const heard = useHeard(words, text);
  const pieces = useMemo(() => piecesOf(text, heard), [text, heard]);
  return pieces.map((piece, at) =>
    piece.kind === "text" ? (
      <Fragment key={`${keyPrefix}-l${at}`}>
        {withTendyChips(piece.text, `${keyPrefix}-l${at}`, tendies)}
      </Fragment>
    ) : (
      <WordChip
        key={`${keyPrefix}-l${at}-${piece.found.said}`}
        found={piece.found}
        source={source}
        linked={false}
      />
    ),
  );
}

function WordsOf({
  garden,
  ask,
  draw,
  children,
}: {
  readonly garden: TendyId;
  readonly ask: WordAccess["ask"];
  readonly draw: Card["draw"];
  readonly children: ReactNode;
}) {
  const access = useMemo(() => ({ garden, ask }), [garden, ask]);
  const find = useMemo<FindWords>(
    () => (texts) => ask({ kind: "findWords", garden, texts }),
    [ask, garden],
  );
  return (
    <LiveWordsIn find={find} access={access} draw={draw}>
      {children}
    </LiveWordsIn>
  );
}

export function InWordsOf({
  garden,
  children,
}: {
  readonly garden: TendyId;
  readonly children: ReactNode;
}) {
  const source = useContext(LiveWordsContext);
  if (!source?.access || source.access.garden === garden) return children;
  return (
    <WordsOf garden={garden} ask={source.access.ask} draw={source.draw}>
      {children}
    </WordsOf>
  );
}

export function NoLiveWords({ children }: { readonly children: ReactNode }) {
  return (
    <LiveWordsContext.Provider value={null}>
      {children}
    </LiveWordsContext.Provider>
  );
}

export function LiveText(line: Line) {
  const source = useContext(LiveWordsContext);
  if (!source?.words)
    return withTendyChips(line.text, line.keyPrefix, line.tendies);
  return <HeardText source={source} words={source.words} {...line} />;
}
