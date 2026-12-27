import type { Posted } from "./board";

export type PostedAt = Posted & {
  readonly round: number;
  readonly handedTo: string | null;
};

export type Receipt = {
  readonly posted: PostedAt;
  readonly confirmedAttempt: string | null;
};

export type Settlements = {
  readonly posted: PostedAt | null;
  readonly earlierPosts: readonly Receipt[];
  readonly confirmedAttempt: string | null;
};

// A pull can return to a previously reviewed commit while GitHub still
// omits our review. Keep the last settled round per head until closure.
// The latest post stays in its original slot for older records and briefs.
export const receiptAt = (
  was: Settlements,
  head: string,
): Receipt | undefined =>
  was.posted?.head === head
    ? { posted: was.posted, confirmedAttempt: was.confirmedAttempt }
    : was.earlierPosts.find((one) => one.posted.head === head);

export const settled = (was: Settlements, head: string, round: number) =>
  (receiptAt(was, head)?.posted.round ?? -1) >= round;

export const recordPost = (
  was: Settlements,
  posted: PostedAt,
  confirmedAttempt: string | null,
) => {
  const earlierPosts = was.earlierPosts.filter(
    (one) => one.posted.head !== posted.head,
  );
  if (was.posted && was.posted.head !== posted.head)
    earlierPosts.push({
      posted: was.posted,
      confirmedAttempt: was.confirmedAttempt,
    });
  return { posted, confirmedAttempt, earlierPosts };
};
