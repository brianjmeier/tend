import { ALL_LANES } from "../second-pass"
import { FIXERS_LEAD } from "../lease-targets"
import { leadSkill } from "../lead"
import { BOTH_SIDES_ACTIONS, FIXERS_LEAD_ACTIONS, FIXERS_ONLY_ACTIONS, REVIEWERS_LEAD_ACTIONS, REVIEWERS_ONLY_ACTIONS, type PrSide } from "../side"


export const UNSPLIT: PrSide = {
  name: "fixers",
  title: "Pull Requests",
  owns: () => true,
  lanes: ALL_LANES,
  switchName: "fixing",
  actions: [...BOTH_SIDES_ACTIONS, ...FIXERS_ONLY_ACTIONS, ...REVIEWERS_ONLY_ACTIONS],
  read: "owns-the-read",
  lead: { ...FIXERS_LEAD, seat: null, reads: [], skill: leadSkill, actions: [...new Set([...FIXERS_LEAD_ACTIONS, ...REVIEWERS_LEAD_ACTIONS])] },
}
