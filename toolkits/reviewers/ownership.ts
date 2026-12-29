import type { Tend } from "tend";

type Watch = {
  readonly id: string;
  readonly automatic: boolean;
  readonly paused: boolean;
};

export const byReviewPriority = (a: Watch, b: Watch): number =>
  Number(a.paused) - Number(b.paused) ||
  Number(b.automatic) - Number(a.automatic) ||
  (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export const WATCH = "reviewers.watch";
export const AUTO_REVIEW = "reviewers.autoReviewFor";

export const ownerOf = async (tend: Tend, project: string) => {
  const watches = await tend.projectWatches(project, WATCH, AUTO_REVIEW);
  return (
    watches
      .map(({ garden, matches }) => ({
        id: garden,
        automatic: matches,
        paused: false,
      }))
      .sort(byReviewPriority)[0] ?? null
  );
};
