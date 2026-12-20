import { createContext, useContext } from "react";

import type { TendyId } from "../../../../packages/protocol/src/index";
import { NEW_TENDY, type Choice } from "../../../../packages/view/src/index";
import { Icon, cx } from "../kit/icons";
import { navRowClass } from "../kit/primitives";
import { KeyHint } from "./key-hint";

export type DraftPlace = {
  readonly parent: TendyId;
  readonly options: readonly Choice<TendyId>[];
  readonly change: (id: TendyId) => void;
};

type DraftLink = {
  readonly title: string;
  readonly busy: boolean;
  readonly visible: boolean;
};

export const GardenDraft = createContext<{
  readonly open: () => void;
  readonly draft: DraftLink | null;
} | null>(null);

export function NewGarden() {
  const start = useContext(GardenDraft);
  if (start === null) return null;
  const { draft } = start;
  const title = draft === null ? NEW_TENDY : draft.title;
  return (
    <button
      type="button"
      aria-label={draft === null ? title : `Resume ${title}`}
      aria-current={draft?.visible ? "page" : undefined}
      className={cx(
        navRowClass("window"),
        "mb-1 min-h-10 px-2 text-accent-text hover:bg-hover",
        draft?.visible && "bg-selected",
      )}
      onClick={start.open}
    >
      <Icon name={draft === null ? "plus" : "sprout"} size={16} />
      <span className="min-w-0 flex-1 truncate font-medium">{title}</span>
      {draft === null ? null : (
        <span className="text-meta text-muted">
          {draft.busy ? "Starting…" : "Draft"}
        </span>
      )}
      <KeyHint command="start" mods="⌘" />
    </button>
  );
}
