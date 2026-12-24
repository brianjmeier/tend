import { useEffect, useMemo, type RefObject } from "react";

import { wordsOf, wordsPattern } from "../../../../packages/protocol/src/index";
import { NO_WORDS, type Finding, type Hit } from "./finding";
import { entryHolding } from "./scroll";

const FOUND = "tend-found";
const FOUND_HERE = "tend-found-here";

const ENTRY = "[data-entry-key], [data-above-entry]";

export const entryOf = (
  log: HTMLElement,
  own: Hit["tendy"],
  hit: Hit,
): HTMLElement | null =>
  hit.tendy === own
    ? entryHolding(log, hit.row)
    : log.querySelector<HTMLElement>(
        `[data-above="${hit.tendy}"] [data-above-entry="${hit.row}"]`,
      );

const keyOf = (hit: Hit): string => `${hit.tendy} ${hit.row}`;

const keyIn = (entry: HTMLElement, own: Hit["tendy"]): string => {
  const above = entry.closest<HTMLElement>("[data-above]")?.dataset.above;
  return `${above ?? own} ${entry.dataset.entryKey ?? entry.dataset.aboveEntry}`;
};

const textIn = (entry: HTMLElement): readonly Text[] => {
  const walker = entry.ownerDocument.createTreeWalker(entry, 4);
  const found: Text[] = [];
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode())
    if (node.parentElement?.closest("[data-turn-time]") === null)
      found.push(node as Text);
  return found;
};

const nearIn = (
  entry: HTMLElement,
  near: ReadonlySet<string>,
): readonly Range[] =>
  textIn(entry).flatMap((text) =>
    wordsOf(text.data)
      .filter((one) => near.has(one.word))
      .map(({ from, to }) => {
        const range = entry.ownerDocument.createRange();
        range.setStart(text, from);
        range.setEnd(text, to);
        return range;
      }),
  );

/** Words can run across elements, as in "the **bold** word", so they are looked for in the entry's text as one. */
const exactIn = (entry: HTMLElement, words: string): readonly Range[] => {
  const pattern = wordsPattern(words);
  if (pattern === null) return [];
  const texts = textIn(entry);
  let index = 0;
  let from = 0;
  // Matches come in order, so the walk through the text nodes never turns back.
  const place = (at: number, set: (text: Text, offset: number) => void) => {
    while (at > from + texts[index]!.data.length) {
      from += texts[index]!.data.length;
      index += 1;
    }
    set(texts[index]!, at - from);
  };
  return [
    ...texts
      .map((text) => text.data)
      .join("")
      .matchAll(pattern),
  ].map((match) => {
    const range = entry.ownerDocument.createRange();
    place(match.index + 1, (text, past) => range.setStart(text, past - 1));
    place(match.index + match[0].length, (text, past) =>
      range.setEnd(text, past),
    );
    return range;
  });
};

export type Wanted = Pick<Finding, "words" | "near">;

export const rangesIn = (
  entry: HTMLElement,
  { words, near }: Wanted,
): readonly Range[] =>
  near.length > 0 ? nearIn(entry, new Set(near)) : exactIn(entry, words);

type Undo = () => void;

/** One highlight of a name serves the page, so panes that find at once share it. */
const painted = (
  name: string,
  priority: number,
  ranges: readonly Range[],
): Undo | null => {
  if (typeof Highlight === "undefined" || ranges.length === 0) return null;
  const highlight = CSS.highlights.get(name) ?? new Highlight();
  highlight.priority = priority;
  CSS.highlights.set(name, highlight);
  ranges.forEach((range) => highlight.add(range));
  return () => ranges.forEach((range) => highlight.delete(range));
};

const outlined = (entry: HTMLElement): Undo => {
  entry.dataset.foundHere = "";
  return () => delete entry.dataset.foundHere;
};

type Mark = (entry: HTMLElement) => Undo | null;

const entriesTouched = (
  records: readonly MutationRecord[],
): ReadonlySet<HTMLElement> => {
  const touched = new Set<HTMLElement>();
  for (const { target, addedNodes } of records) {
    const at = target instanceof Element ? target : target.parentElement;
    const inside = at?.closest<HTMLElement>(ENTRY);
    if (inside) touched.add(inside);
    for (const node of addedNodes) {
      if (!(node instanceof HTMLElement)) continue;
      if (node.matches(ENTRY)) touched.add(node);
      node
        .querySelectorAll<HTMLElement>(ENTRY)
        .forEach((entry) => touched.add(entry));
    }
  }
  return touched;
};

/** Rows open, close and load while words are found, so each entry is marked again when it changes. */
const useMarks = (
  scroller: RefObject<HTMLElement | null>,
  mark: Mark | null,
): void =>
  useEffect(() => {
    const log = scroller.current;
    if (log === null || mark === null) return;
    const undone = new Map<HTMLElement, Undo>();
    const remark = (entry: HTMLElement): void => {
      undone.get(entry)?.();
      undone.delete(entry);
      const undo = entry.isConnected ? mark(entry) : null;
      if (undo !== null) undone.set(entry, undo);
    };
    log.querySelectorAll<HTMLElement>(ENTRY).forEach(remark);
    const watching = new MutationObserver((records) => {
      for (const entry of [...undone.keys()])
        if (!entry.isConnected) remark(entry);
      entriesTouched(records).forEach(remark);
    });
    watching.observe(log, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    return () => {
      watching.disconnect();
      undone.forEach((undo) => undo());
    };
  }, [scroller, mark]);

export const useFoundMarks = (
  scroller: RefObject<HTMLElement | null>,
  finding: Finding | null,
): void => {
  const { tendy, words, near, hits, hit } = finding ?? {
    tendy: null,
    words: "",
    near: NO_WORDS,
    hits: null,
    hit: null,
  };
  const all = useMemo((): Mark | null => {
    if (tendy === null || hits === null) return null;
    const found = new Set(hits.map(keyOf));
    return (entry) =>
      found.has(keyIn(entry, tendy))
        ? painted(FOUND, 0, rangesIn(entry, { words, near }))
        : null;
  }, [tendy, words, near, hits]);
  const here = useMemo((): Mark | null => {
    if (tendy === null || hit === null) return null;
    return (entry) =>
      keyIn(entry, tendy) === keyOf(hit)
        ? (painted(FOUND_HERE, 1, rangesIn(entry, { words, near })) ??
          outlined(entry))
        : null;
  }, [tendy, words, near, hit]);
  useMarks(scroller, all);
  useMarks(scroller, here);
};
