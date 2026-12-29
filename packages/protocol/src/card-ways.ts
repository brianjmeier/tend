import { isSignIn, type Call } from "./ask";
import { isProjectQuestion } from "./project-question";

export type CardWays = {
  readonly words: "linked" | "plain" | "commands";
  readonly clearing: {
    readonly says: string;
    readonly title: string;
    readonly body: string;
  } | null;
  readonly clearsWithOthers: boolean;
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
