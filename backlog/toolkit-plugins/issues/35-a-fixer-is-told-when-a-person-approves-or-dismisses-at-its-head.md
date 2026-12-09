ID: PLUG-35
Status: in-review
Type: feature
Created: 2026-12-09
Project: toolkit-plugins
Blocked by: none
Spec: [Toolkits, roles and flows](../flows-spec.md), "Units: one way in, one typed result out"

# A Fixer is told when a person approves or dismisses at its head

**Why**: Brian expected the Fixers to be told when a person approved on GitHub. They were not. The Fixer's `owed` listener tells only debts and endings (`roles/fixer/index.ts:158-199,271`), and an approval is not a debt: it moves the findings to follow-ups (`toolkits/pr/owes.ts:137-143`).

**What**: Every Fixer hears of approvals. When a person approves at the head, the holder is told once, with who approved and at which head. A dismissal, or a new head after an approval, is also told once. This holds for every Fixer, the flow's included.

**How**: Approvals go to `pr` and the Fixer, not the flow. `pr.owes` (`toolkits/pr/tools/reads.ts:72`) also answers the approvals at the head, and dismissals by people (`dismissedByPerson`, `toolkits/github/facts.ts:170`). The Fixer's `tellOwed` (`roles/fixer/index.ts:158-181`) tells them with `tellOnce` (`:145-156`), keyed by the reviewer and the head.

An approval counts only people with a say in the repository, never Tend's own login (`toolkits/pr/gates.ts:19-25`, `approvedByPerson` at `toolkits/pr/hands.ts:17`).

**How it is proved**: Plain bun tests on the fake garden (`tend/testing`), with the GitHub fixtures answering HTTP as `toolkits/pr/landing.test.ts` does. The clock comes from the garden's world. Each test takes under 2 s.

1. In the Fixer's tests: a person approves at the head. The holder gets one mail naming them and the head, and the next look sends none. A dismissal sends one, and so does a new head after an approval. An approval by Tend's own login sends none.

## Comments

- 2026-12-09: split from PLUG-33 so each slice lands on its own.
- 2026-12-09: built. `pr.owes` answers `opinions` (`toolkits/pr/hands.ts`): each standing approval from a person with a say, of which head, and each approval or change request a person dismissed, whose and by whom. The Fixer tells them with `tellOnce` under `fixer.opinions`, one mail per look. Differs from the ticket: an approval of an older head is keyed by reviewer and approved head, so it is told once when the head moves and not again on later pushes; a dismissal is told when it is the reviewer's latest opinion, at any head, since a dismissed change request of an older head still matters to the Fixer. The shared GitHub fixture approves at the head, so the Fixer's older tests now also expect that one approval mail.
