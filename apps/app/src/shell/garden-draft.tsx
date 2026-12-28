import { createContext, useContext } from "react";

import type { TendyId } from "../../../../packages/protocol/src/index";
import { NEW_TENDY, type Choice } from "../../../../packages/view/src/index";
import { GlyphMark, glyphPressClass } from "../kit/glyph-press";
import { Icon, cx, type IconName } from "../kit/icons";
import { NAV_GLYPH, navRowClass } from "../kit/primitives";
import { Tip } from "../kit/tip";
import { KeyHint } from "./key-hint";
import { Suggestion } from "../kit/suggestion";

export type DraftPlace = {
  readonly parent: TendyId;
  readonly options: readonly Choice<TendyId>[];
  readonly change: (id: TendyId) => void;
};

type DraftLink = {
  readonly title: string;
  readonly busy: boolean;
  readonly visible: boolean;
  readonly failed: boolean;
};

export const GardenDraft = createContext<{
  readonly open: () => void;
  readonly draft: DraftLink | null;
} | null>(null);

export function FailedStart({
  title,
  reason,
  still,
  onResume,
  onDismiss,
}: {
  readonly title: string;
  readonly reason: string;
  readonly still: boolean;
  readonly onResume: () => void;
  readonly onDismiss: () => void;
}) {
  return (
    <div className="pointer-events-auto flex min-h-0 max-w-[min(480px,calc(100%-24px))] flex-col">
      <Suggestion
        head={`${title} couldn’t start`}
        ms={null}
        still={still}
        action={{ label: "Resume", icon: "arrow_ur", onPress: onResume }}
        dismissLabel="Dismiss"
        onDismiss={onDismiss}
      >
        {reason}
      </Suggestion>
    </div>
  );
}

type DraftFace = {
  readonly glyph: IconName;
  readonly words: string;
  readonly state: { readonly words: string; readonly failed: boolean } | null;
};

const faceOf = (draft: DraftLink | null): DraftFace =>
  draft === null
    ? { glyph: "plus", words: NEW_TENDY, state: null }
    : {
        glyph: "sprout",
        words: `Resume ${draft.title}`,
        state: {
          words: draft.busy
            ? "Starting…"
            : draft.failed
              ? "Start failed"
              : "Draft",
          failed: draft.failed,
        },
      };

export function NewGarden() {
  const start = useContext(GardenDraft);
  if (start === null) return null;
  const { draft } = start;
  const face = faceOf(draft);
  return (
    <button
      type="button"
      aria-label={face.words}
      aria-description={face.state?.failed ? face.state.words : undefined}
      aria-current={draft?.visible ? "page" : undefined}
      className={cx(
        navRowClass("window"),
        "mb-1 min-h-10 px-2 text-accent-text hover:bg-hover",
        draft?.visible && "bg-selected",
      )}
      onClick={start.open}
    >
      <Icon name={face.glyph} size={16} />
      <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">
        {draft === null ? NEW_TENDY : draft.title}
      </span>
      {face.state === null ? null : (
        <span
          className={cx(
            "text-meta",
            face.state.failed ? "text-red" : "text-muted",
          )}
        >
          {face.state.words}
        </span>
      )}
      <KeyHint command="start" mods="⌘" />
    </button>
  );
}

export function NewGardenPress() {
  const start = useContext(GardenDraft);
  if (start === null || start.draft?.visible) return null;
  const face = faceOf(start.draft);
  const words = face.state?.failed
    ? `${face.words}: ${face.state.words}`
    : face.words;
  return (
    <Tip detail={null} text={words} keys={null}>
      <button
        type="button"
        aria-label={words}
        className={glyphPressClass("square")}
        onClick={start.open}
      >
        <GlyphMark tone={face.state?.failed ? "trouble" : null}>
          <Icon name={face.glyph} size={NAV_GLYPH} />
        </GlyphMark>
      </button>
    </Tip>
  );
}
