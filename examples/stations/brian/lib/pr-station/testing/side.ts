import { lanes } from "../lanes"
import { LEAD_NAME, LEAD_REF } from "../lead-ref"
import { BOTH_SIDES_ACTIONS, FIXERS_LEAD_ACTIONS, FIXERS_ONLY_ACTIONS, REVIEWERS_LEAD_ACTIONS, REVIEWERS_ONLY_ACTIONS, type PrSide } from "../side"

export const UNSPLIT: PrSide = {
  name: "fixers",
  title: "Pull Requests",
  owns: () => true,
  lanes,
  switchName: "fixing",
  actions: [...BOTH_SIDES_ACTIONS, ...FIXERS_ONLY_ACTIONS, ...REVIEWERS_ONLY_ACTIONS],
  read: "owns-the-read",
  lead: { ref: LEAD_REF, name: LEAD_NAME, actions: [...new Set([...FIXERS_LEAD_ACTIONS, ...REVIEWERS_LEAD_ACTIONS])] },
}
