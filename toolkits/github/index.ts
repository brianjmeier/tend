import { defineToolkit, doneAll, refused, type Refusing } from "tend";

import {
  delayedRead,
  faultWords,
  isSignInFault,
  restingOf,
  type Fault,
} from "./client";
import { readPulls } from "./pulls";

const refusingOf = (fault: Fault): Refusing => {
  const until = restingOf(fault);
  if (until !== null) return { kind: "resting", until };
  return isSignInFault(fault) ? "invalid" : "unreachable";
};

export default defineToolkit({
  id: "github",
  name: "GitHub",
  jobs: [],
  needs:
    "Needs a GitHub sign-in that gh or git can use on the machine the garden runs on; carried beside pr.",
  settings: [],
  secrets: [],
  tools: {
    pulls: {
      says: "Every open pull request of a GitHub repository with its facts (head, base, mergeable, merge queue, auto-merge, CI, reviews): each item is read, with facts, or failed, with why. facts.ci is green, red or running, or null when GitHub shows no checks.",
      input: { owner: "string", repo: "string" },
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend, input) => {
        const pass = await readPulls(tend, input);
        if (pass.kind === "fault" && delayedRead(tend, pass.fault))
          return doneAll({ delayed: true, why: faultWords(pass.fault) });
        if (pass.kind === "fault")
          return refused(refusingOf(pass.fault), faultWords(pass.fault));
        return doneAll({ items: pass.value.items, spent: pass.value.spent });
      },
    },
  },
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});
