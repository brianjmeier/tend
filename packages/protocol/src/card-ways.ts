import { isSignIn, type Call } from "./ask";
import { isProjectQuestion } from "./project-question";

/** What may be done with a card, by what it asks about. */
export type CardWays = {
  /** Its words with their links, as they are, or as lines whose commands and addresses stand out and do nothing. */
  readonly words: "linked" | "plain" | "commands";
  /** What the person is told before it is cleared, where agents go on because of that. */
  readonly clearing: {
    readonly says: string;
    readonly title: string;
    readonly body: string;
  } | null;
  readonly clearsWithOthers: boolean;
  /** Whether its words are kept, on phones too, once it is answered or cleared. */
  readonly keepsWords: boolean;
};

const ORDINARY: CardWays = {
  words: "linked",
  clearing: null,
  clearsWithOthers: true,
  keepsWords: true,
};

const ABOUT_A_PROJECT: CardWays = {
  words: "commands",
  clearing: {
    says: "Clear: agents that wait go on without these settings",
    title: "Go on without these settings?",
    body: "Agents that wait start without them now. Tend asks again another time.",
  },
  clearsWithOthers: false,
  keepsWords: false,
};

export const cardWays = (ask: Call): CardWays => {
  if (isProjectQuestion(ask)) return ABOUT_A_PROJECT;
  return isSignIn(ask) ? { ...ORDINARY, words: "plain" } : ORDINARY;
};
