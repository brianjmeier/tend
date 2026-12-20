import type { SavedDraft } from "./quotes";

export type HistoryBrowse = {
  readonly history: readonly string[];
  readonly index: number;
  readonly held: SavedDraft;
};

export type Recalled = {
  readonly draft: SavedDraft;
  readonly browse: HistoryBrowse | null;
};

export const historyStep = (
  history: readonly string[],
  browse: HistoryBrowse | null,
  draft: SavedDraft,
  delta: 1 | -1,
): Recalled | null => {
  const current =
    browse !== null && browse.history[browse.index] === draft ? browse : null;
  if (current === null) {
    const newest = history.length - 1;
    return delta === -1 && newest >= 0
      ? {
          draft: history[newest]!,
          browse: { history, index: newest, held: draft },
        }
      : null;
  }
  const index = current.index + delta;
  if (index < 0) return null;
  if (index >= current.history.length)
    return { draft: current.held, browse: null };
  return { draft: current.history[index]!, browse: { ...current, index } };
};
