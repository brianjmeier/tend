ID: PULL-8
Status: done
Landed: 1f54644e5b
Type: feature
Created: 2026-12-24
Project: pull-requests
Reports: 113a2ed8b4ce9b95463f91853bf1db30509f8fa5a4b46769fae6bb280ad06aa7, 45a7473bbda69e1b18620a38f5896df323583a1efb4ff500fcfb2873635fc822, 0e0bb35601c02f70532c5d83f8bb8e1e855c25b93b1cdade72be72e9e0157250, 8db71c0e02abde5d24adc53540c2f524c401eb70bf50073eb3c862fc850908e9, 3dcb7b867667f22eec02484f4625d763f80b980ccc6da9561a7b750b0cd2761d

# A change agrees how it is proven, and whether it needs the person, before it is built

**Why**: Nothing says in advance how a change is proven or whether the
person must see it. Without a hold, Build and land marks a change ready once
its Reviewer approves, and it may merge with no yes from anyone. With a hold
on the person, it stays a draft, reviewers pass over drafts, and a yes meant
to come after their reviews never can. Only some roles can set or lift a
hold. The graph says "in review" both while Tend's Reviewer reads and while
people on GitHub hold the change, names changes by key, and does not say
which are drafts.

**What**:

- At the start, a change names its proof, such as tests, a before and after
  comparison, every role against every route, or a formal model. Its
  Reviewer judges whether that is enough and whether it passed on the head
  that lands.
- An agreed change lands without the person by default. It needs them for a deploy
  hazard, for what cannot be undone, and for a choice only they can make.
  Code spots the hazards it can, and a push that adds one reopens the
  agreement.
- Before Tend readies an agreed change, its proof, review and checks must
  pass at the current head. Where needed, the person says yes in draft.
  A new head owes new verification. A ready change that has not met its
  agreement returns to draft once per head and terms, including on the first
  look after an update. Rerunning checks alone still hold the merge, not
  the draft, once that head and those terms have passed.
- An agreement applies immediately, even before a Reviewer is assigned.
  Only Build and land in the garden that takes the work records the
  assignment. Until then, the change waits for review and the person can
  take over without leaving draft.
- Without an agreement, or after the person takes over, the change is
  manual. Only the person can mark it ready or merge it in Tend. Tend does
  not undo a bot's auto-merge on account of manual status. Explicit waits
  and older holds still stand. Only the person hands a change back.
- One card lists changes without an agreement when the repository is first
  read. The person can ask the Tendies on them to name their proof.
- The graph names a change by its title, and says who has it now, what it
  waits for and whether it is a draft.

**How to verify**:

- A change whose proof passed lands with no ask. One with a migration asks
  first, and never merges without the yes.
- A draft waiting only for the person's yes is marked ready after that yes.
- An approval alone never lets Tend ready or merge a manual change.
- A push that adds a migration to an agreed change asks the person.
