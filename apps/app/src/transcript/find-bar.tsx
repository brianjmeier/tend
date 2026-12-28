import { useLayoutEffect, useRef, type KeyboardEvent } from "react";

import { GlyphPress } from "../kit/glyph-press";
import { SearchBox } from "../kit/search-box";
import {
  focusKept,
  RETURNS_WHEN_LOST,
  useOpener,
  useReturnsFocus,
} from "../kit/use-overlay-focus";
import type { Finding } from "./finding";

const NOT_LOADED = "This message could not be loaded.";

const saidOf = (finding: Finding, lost: boolean): string => {
  if (finding.why !== null) return finding.why;
  if (finding.hits === null) return "";
  if (finding.hits.length === 0) return "No matches";
  if (lost) return NOT_LOADED;
  return `${finding.at + 1} of ${finding.hits.length}`;
};

export function FindBar({
  finding,
  lost,
}: {
  readonly finding: Finding;
  readonly lost: boolean;
}) {
  const bar = useRef<HTMLDivElement | null>(null);
  useReturnsFocus(useOpener(), RETURNS_WHEN_LOST);
  useLayoutEffect(() => {
    const field = bar.current?.querySelector("input");
    focusKept(field);
    field?.select();
  }, [finding.asked]);
  const none = (finding.hits?.length ?? 0) === 0;
  const stepped = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (event.shiftKey) finding.newer();
    else finding.older();
  };
  return (
    <div
      ref={bar}
      role="search"
      aria-label="Find in this conversation"
      className="flex-none border-b border-line px-5 py-1.5 touch:px-4"
      data-find-bar=""
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
        event.preventDefault();
        finding.close();
      }}
    >
      <div className="mx-auto flex w-full max-w-[800px] items-center gap-1">
        <SearchBox
          label="Find in messages"
          placeholder="Find in messages"
          width="min-w-0 flex-1"
          value={finding.words}
          onChange={finding.say}
          onKeyDown={stepped}
        />
        <span
          role="status"
          className="min-w-0 px-1 text-meta text-muted tabular-nums [overflow-wrap:anywhere]"
        >
          {saidOf(finding, lost)}
          {finding.near.length > 0 && !lost ? (
            <span className="phone:sr-only"> similar</span>
          ) : null}
        </span>
        <GlyphPress
          mark={null}
          glyph="chevron_u"
          words="Older message"
          keys="↵"
          look="square"
          current={false}
          disabled={none}
          onPress={finding.older}
        />
        <GlyphPress
          mark={null}
          glyph="chevron_d"
          words="Newer message"
          keys="⇧↵"
          look="square"
          current={false}
          disabled={none}
          onPress={finding.newer}
        />
        <GlyphPress
          mark={null}
          glyph="x"
          words="Close find"
          keys="Esc"
          look="square"
          current={false}
          disabled={false}
          onPress={finding.close}
        />
      </div>
    </div>
  );
}
