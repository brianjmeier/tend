import { useMemo, type ReactNode } from "react";

import type { TendyId } from "../../../../packages/protocol/src/index";
import type { Acts } from "../../../../packages/view/src/index";
import { cx, Icon } from "../kit/icons";
import { FOCUS_RING } from "../kit/primitives";

export type TendyRef = { readonly id: TendyId; readonly name: string };

export type TendyRefs = {
  readonly pattern: RegExp | null;
  readonly find: (word: string) => TendyRef | null;
  readonly open: (tendy: TendyId) => void;
};

export const NO_TENDY_REFS: TendyRefs = {
  pattern: null,
  find: () => null,
  open: () => {},
};

export const openGarden = (act: Acts, tendy: TendyId) =>
  act({ kind: "open", subject: { kind: "tendy", tendy } });

export const escaped = (word: string): string =>
  word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const BEFORE = "(?<![\\p{L}\\p{N}_-])";

const AFTER = "(?![\\p{L}\\p{N}_-])";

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
  const words = [...byWord.keys()].sort(
    (one, other) => other.length - one.length,
  );
  const pattern =
    words.length === 0
      ? null
      : new RegExp(
          `(\\S)?(${BEFORE}(?:${words.map(escaped).join("|")})${AFTER})(\\S{1,3}(?=\\s|$)|\\S)?`,
          "gu",
        );
  return {
    pattern,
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
  if (refs.pattern === null) return [text];
  const nodes: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(refs.pattern)) {
    const [whole, head = "", name = "", tail = ""] = match;
    const tendy = refs.find(name);
    if (tendy !== null) {
      if (match.index > last) nodes.push(text.slice(last, match.index));
      const key = `${keyPrefix}-t${match.index}`;
      nodes.push(
        head === "" && tail === "" ? (
          <TendyChip
            key={key}
            tendy={tendy}
            open={refs.open}
            stands="in words"
          />
        ) : (
          <span key={key} className="whitespace-nowrap">
            {head}
            <TendyChip tendy={tendy} open={refs.open} stands="in words" />
            {tail}
          </span>
        ),
      );
      last = match.index + whole.length;
    }
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
};
