import { createContext, useContext } from "react";

import type { TendyId } from "../../../../packages/protocol/src/index";
import { NEW_TENDY, type Choice } from "../../../../packages/view/src/index";
import { GlyphPress } from "../kit/glyph-press";
import { Icon, cx } from "../kit/icons";
import { navRowClass } from "../kit/primitives";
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

export function NewGarden() {
  const start = useContext(GardenDraft);
  if (start === null) return null;
  const { draft } = start;
  const title = draft === null ? NEW_TENDY : draft.title;
  return (
    <button
      type="button"
      aria-label={draft === null ? title : `Resume ${title}`}
      aria-description={draft?.failed ? "Start failed" : undefined}
      aria-current={draft?.visible ? "page" : undefined}
      className={cx(
        navRowClass("window"),
        "mb-1 min-h-10 px-2 text-accent-text hover:bg-hover",
        draft?.visible && "bg-selected",
      )}
      onClick={start.open}
    >
      <Icon name={draft === null ? "plus" : "sprout"} size={16} />
      <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">
        {title}
      </span>
      {draft === null ? null : (
        <span
          className={cx("text-meta", draft.failed ? "text-red" : "text-muted")}
        >
          {draft.busy ? "Starting…" : draft.failed ? "Start failed" : "Draft"}
        </span>
      )}
      <KeyHint command="start" mods="⌘" />
    </button>
  );
}

export function NewGardenPress() {
  const start = useContext(GardenDraft);
  if (start === null || start.draft?.visible) return null;
  const { draft } = start;
  return (
    <GlyphPress
      glyph={draft === null ? "plus" : "sprout"}
      words={draft === null ? NEW_TENDY : `Resume ${draft.title}`}
      keys={null}
      look="square"
      current={false}
      disabled={false}
      onPress={start.open}
    />
  );
}
