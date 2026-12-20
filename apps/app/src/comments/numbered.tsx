import { createContext } from "react";

import type {
  CommentAbout,
  TendyId,
  Thread,
} from "../../../../packages/protocol/src/index";
import { cx, Icon } from "../kit/icons";
import type { Draft } from "./book";
import type { Commented } from "./context";

export const ResolvedShownContext = createContext(false);

export const NumbersContext = createContext<ReadonlyMap<string, number>>(
  new Map(),
);

export const numbersOf = (
  drafts: readonly Draft[],
  threads: readonly Thread[],
): ReadonlyMap<string, number> =>
  new Map(rowsOf(drafts, threads, []).map((row) => [row.key, row.number]));

export type State = "draft" | "sent" | "resolved";

export type Row = {
  readonly key: string;
  readonly number: number;
  readonly state: State;
  readonly tendy: TendyId;
  readonly about: CommentAbout;
  readonly body: string;
  readonly replies: number;
  readonly open: (() => void) | null;
};

export const rowsOf = (
  drafts: readonly Draft[],
  threads: readonly Thread[],
  entries: readonly Commented[],
): readonly Row[] => {
  const ordered = [...threads].sort(
    (one, other) => Date.parse(one.at) - Date.parse(other.at),
  );
  const sent = ordered.map((thread, at): Row => {
    const entry = entries.find((one) =>
      one.threads.some((held) => held.id === thread.id),
    );
    return {
      key: thread.id,
      number: at + 1,
      state: thread.resolved === null ? "sent" : "resolved",
      tendy: thread.tendy,
      about: thread.about,
      body: thread.body,
      replies: thread.replies.length,
      open: entry === undefined ? null : () => entry.open(thread.id),
    };
  });
  const kept = drafts.map((draft, at): Row => ({
    key: draft.id,
    number: ordered.length + at + 1,
    state: "draft",
    tendy: draft.tendy,
    about: draft.about,
    body: draft.body,
    replies: 0,
    open: null,
  }));
  return [...kept, ...sent];
};

const NUMBER_LOOK: Readonly<Record<State, string>> = {
  draft: "bg-paper text-accent ring-1 ring-accent",
  sent: "bg-accent text-accent-foreground",
  resolved: "bg-paper text-muted ring-1 ring-line",
};

export function NumberChip({
  number,
  state,
}: {
  readonly number: number;
  readonly state: State;
}) {
  return (
    <span
      data-number=""
      aria-hidden="true"
      className={cx(
        "flex size-5 flex-none items-center justify-center rounded-full rounded-bl-[2px] font-mono text-fact",
        NUMBER_LOOK[state],
      )}
    >
      {state === "resolved" ? <Icon name="check" size={11} /> : number}
    </span>
  );
}
