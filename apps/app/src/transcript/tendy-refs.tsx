import { useMemo, type ReactNode } from "react";

import type { TendyId } from "../../../../packages/protocol/src/index";
import type { Acts } from "../../../../packages/view/src/index";
import { cx, Icon } from "../kit/icons";
import { FOCUS_RING } from "../kit/primitives";

export type TendyRef = { readonly id: TendyId; readonly name: string };

type Hit = {
  readonly start: number;
  readonly head: string;
  readonly tendy: TendyRef;
  readonly end: number;
  readonly tail: string;
};

export type TendyRefs = {
  readonly matches: ((text: string) => Iterable<Hit>) | null;
  readonly find: (word: string) => TendyRef | null;
  readonly open: (tendy: TendyId) => void;
};

export const NO_TENDY_REFS: TendyRefs = {
  matches: null,
  find: () => null,
  open: () => {},
};

export const openGarden = (act: Acts, tendy: TendyId) =>
  act({ kind: "open", subject: { kind: "tendy", tendy } });

const WORD = /[\p{L}\p{N}_-]/u;
const BEFORE = `(?<!${WORD.source})`;
const MARK = new RegExp(`\\S${BEFORE}`, "u");

// Keep a short suffix together, but let a longer one wrap after its
// first character. Iterate by code point, even beside an unpaired surrogate.
const tailOf = (text: string, start: number): string | null => {
  // A malformed name must not end halfway through a surrogate pair.
  if (text.codePointAt(start - 1)! > 0xffff) return null;
  const tail: string[] = [];
  for (const char of text.slice(start)) {
    if (/\s/u.test(char)) break;
    if (tail.length === 0 && WORD.test(char)) return null;
    if (tail.length === 3) return tail[0]!;
    tail.push(char);
  }
  return tail.join("");
};

// A single alternation of every name and id gets expensive in WebKit and
// can outgrow the regexp limit. Index just the lengths for each initial,
// then look up whole words longest first.
const matcher = (
  byWord: ReadonlyMap<string, TendyRef>,
): TendyRefs["matches"] => {
  if (byWord.size === 0) return null;
  const lengths = new Map<number, number[]>();
  for (const word of byWord.keys()) {
    const first = word.codePointAt(0)!;
    const known = lengths.get(first);
    if (known === undefined) lengths.set(first, [word.length]);
    else if (!known.includes(word.length)) known.push(word.length);
  }
  for (const known of lengths.values()) known.sort((a, b) => b - a);

  const initials = [...lengths.keys()]
    .map((code) => `\\u{${code.toString(16)}}`)
    .join("");
  // A hit can start on an initial at a word boundary or on a mark before it.
  const starts = new RegExp(`${BEFORE}([${initials}])|${MARK.source}`, "gu");
  const match = (text: string, start: number) => {
    const first = text.codePointAt(start);
    if (first === undefined) return null;
    const known = lengths.get(first);
    if (known === undefined) return null;
    for (const length of known) {
      const end = start + length;
      if (end > text.length) continue;
      const tendy = byWord.get(text.slice(start, end));
      if (tendy === undefined) continue;
      const tail = tailOf(text, end);
      if (tail !== null) return { tendy, end: end + tail.length, tail };
    }
    return null;
  };
  return function* (text) {
    let last = 0;
    for (const candidate of text.matchAll(starts)) {
      const start = candidate.index;
      if (start < last) continue;
      const char = candidate[0];
      // Try a mark as a prefix before treating it as part of a name.
      const wrapped = MARK.test(char) ? match(text, start + char.length) : null;
      const hit =
        wrapped ?? (candidate[1] !== undefined ? match(text, start) : null);
      if (hit === null) continue;
      yield { start, head: wrapped === null ? "" : char, ...hit };
      last = hit.end;
    }
  };
};

export const tendyRefsOf = (
  tendies: readonly TendyRef[],
  act: Acts,
): TendyRefs => {
  const counted = new Map<string, number>();
  for (const tendy of tendies)
    counted.set(tendy.name, (counted.get(tendy.name) ?? 0) + 1);
  const byWord = new Map<string, TendyRef>();
  for (const tendy of tendies)
    if (counted.get(tendy.name) === 1 && tendy.name.trim() !== "")
      byWord.set(tendy.name, tendy);
  for (const tendy of tendies) byWord.set(tendy.id, tendy);
  return {
    matches: matcher(byWord),
    find: (word) => byWord.get(word) ?? null,
    open: (tendy) => void openGarden(act, tendy),
  };
};

const tendyRefsKey = (tendies: readonly TendyRef[]): string => {
  let key = "";
  for (let i = 0; i < tendies.length; i += 1) {
    const one = tendies[i]!;
    key += `${one.id}\u0000${one.name}\u0001`;
  }
  return key;
};

export const useTendyRefs = (
  tendies: readonly TendyRef[],
  act: Acts,
): TendyRefs => {
  const key = tendyRefsKey(tendies);
  return useMemo(() => tendyRefsOf(tendies, act), [key, act]);
};

export type ChipStands = "in words" | "as the press";

export function TendyChip({
  tendy,
  open,
  stands,
}: {
  readonly tendy: TendyRef;
  readonly open: (tendy: TendyId) => void;
  readonly stands: ChipStands;
}) {
  const act = `Open ${tendy.name}'s garden`;
  return (
    <button
      type="button"
      data-tendy-ref={tendy.id}
      title={act}
      aria-label={act}
      className={cx(
        "relative inline-block max-w-full cursor-pointer rounded-chip border-0 bg-accent-wash py-px pl-[5px] pr-[7px] align-baseline text-[0.9em] leading-[1.4] text-accent-text text-left [overflow-wrap:anywhere] hover:underline",
        FOCUS_RING,
      )}
      onClick={(event) => {
        event.stopPropagation();
        open(tendy.id);
      }}
    >
      <span className="mr-[4px] inline-block align-[-1px]">
        <Icon name="users" size={11} />
      </span>
      {tendy.name}
      {stands === "as the press" ? (
        <>
          <span className="ml-[4px] inline-block align-[-2px]">
            <Icon name="right" size={13} />
          </span>
          <span
            data-hit=""
            aria-hidden="true"
            className="absolute inset-x-0 top-1/2 hidden h-11 -translate-y-1/2 touch:block"
          />
        </>
      ) : null}
    </button>
  );
}

export const withTendyChips = (
  text: string,
  keyPrefix: string,
  refs: TendyRefs,
): ReactNode[] => {
  if (refs.matches === null) return [text];
  const nodes: ReactNode[] = [];
  let last = 0;
  for (const { start, head, tendy, tail, end } of refs.matches(text)) {
    if (start > last) nodes.push(text.slice(last, start));
    const key = `${keyPrefix}-t${start}`;
    nodes.push(
      head === "" && tail === "" ? (
        <TendyChip key={key} tendy={tendy} open={refs.open} stands="in words" />
      ) : (
        <span key={key} className="whitespace-nowrap">
          {head}
          <TendyChip tendy={tendy} open={refs.open} stands="in words" />
          {tail}
        </span>
      ),
    );
    last = end;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
};
