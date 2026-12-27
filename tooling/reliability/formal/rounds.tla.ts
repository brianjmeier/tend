// A, B and C can each start at visible round 0 or 1. GitHub's view may
// regress. A human can confirm instead of receiving the direct response.
// This model starts after the attempt itself has been matched.
import {
  recordPost,
  settled,
  receiptAt,
  type Settlements,
} from "../../../toolkits/reviewers/receipts";

let saved: Settlements = {
  posted: null,
  earlierPosts: [],
  confirmedAttempt: null,
};
let a = -1;
let b = -1;
let c = -1;
let markedA = false;
let markedB = false;
let markedC = false;

function finish(head: string, round: number, human: boolean) {
  if (!settled(saved, head, round))
    saved = recordPost(
      saved,
      {
        head,
        round,
        by: head === "B" ? "person" : "reviewer",
        verdict: round === 0 ? "approve" : "changes",
        handedTo: head === "C" && !human ? "t-local" : null,
      },
      human ? head + round : null,
    );
  // The reference remembers a maximum independently of the real guard.
  if ((head === "A" ? a : head === "B" ? b : c) >= round) return;
  if (head === "A") {
    a = round;
    markedA = human;
  } else if (head === "B") {
    b = round;
    markedB = human;
  } else {
    c = round;
    markedC = human;
  }
}

export const postA = () => {
  finish("A", 0, false);
};
export const markA = () => {
  finish("A", 0, true);
};
export const postB = () => {
  finish("B", 0, false);
};
export const markB = () => {
  finish("B", 0, true);
};
export const laterA = () => {
  finish("A", 1, false);
};
export const laterB = () => {
  finish("B", 1, false);
};
export const markLaterA = () => {
  finish("A", 1, true);
};
export const markLaterB = () => {
  finish("B", 1, true);
};

export const postC = () => {
  finish("C", 0, false);
};
export const markC = () => {
  finish("C", 0, true);
};
export const laterC = () => {
  finish("C", 1, false);
};
export const markLaterC = () => {
  finish("C", 1, true);
};

function correct(head: string, high: number, marked: boolean) {
  const actual = receiptAt(saved, head);
  if (high < 0 && actual !== undefined) return false;
  if (
    high >= 0 &&
    (!actual ||
      actual.posted.head !== head ||
      actual.posted.round !== high ||
      actual.posted.verdict !== (high === 1 ? "changes" : "approve") ||
      actual.posted.by !== (head === "B" ? "person" : "reviewer") ||
      actual.posted.handedTo !== (!marked && head === "C" ? "t-local" : null))
  )
    return false;
  const first = high >= 0;
  const later = high === 1;
  return (
    settled(saved, head, 0) === first &&
    settled(saved, head, 1) === later &&
    !settled(saved, head, 2) &&
    (actual?.confirmedAttempt ?? null) === (marked ? head + high : null)
  );
}

export const retained = () =>
  saved.earlierPosts.length <= 2 &&
  correct("A", a, markedA) &&
  correct("B", b, markedB) &&
  correct("C", c, markedC);
