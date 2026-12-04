ID: AFTER-300
Status: needs-triage
Type: feature
Created: 2026-12-04
Project: upkeep
Spec: [After the first install](../spec.md)

# A flow called onboard of the train replaces the prompt typed to each Tendy

**Why**: On 4 Dec the person typed nearly the same message by hand to the Gardeners of his project gardens on the devbox, one garden at a time: two got it twenty minutes apart with a few words changed, and a third did not get it at all, which he only found by asking the lead to check. A step repeated by hand for each Tendy is a flow, and a flow kept in a person's memory is missed.

**What**: A flow named "onboard of the train" that he starts on one Tendy or on several at once, by a press or by an agent's one tool call. Each chosen Tendy gets the same steps, and he reads which got them and which did not. The reviewer or reviewers the flow asks are configurable: one or several, picked, never typed, and changed without touching the flow.

**How**: A toolkit in the person's own folder, never core: his flows are his. The steps of the typed prompt become the flow's parts, handed by the loop, so no brief names who the work goes to next. The reviewers are a setting of that toolkit, one list for each garden with a list for all gardens behind it, shown as a picker. One tool starts it, the same for the page and for an agent. Open, his to say: the steps themselves (the lead did not read the prompt's text; reading his Tendies' conversations was refused by Safety, so only times, lengths and likeness were compared), what "the train" stands for in his work, and whether a reviewer is a person, a Tendy or either.

**How it is proved**: In the shed, the flow is started on Fern and Moss at once: both get the same steps and the page says so for each. The reviewers are changed from one to two in the setting; the next run asks both, and the flow's code did not change.

- 4 Dec, 11:47 (FD-R567): filed on his word, a ticket only. Not begun.
- 4 Dec, 11:53 (FD-R568): his addition to the prompt, sent to all three Gardeners word for word, gives the flow its last steps. It asks the configured reviewer or reviewers for a review. It does not wait for every approval: one approval by a person together with the review bot's pass is enough. When another reviewer asked for changes, the Tendy makes those changes, dismisses that review and merges. So three things are settings beside the reviewers, never written into the flow: how many approvals by a person are enough (one), which bot's pass counts, and that an answered request for changes may be dismissed. Dismissing a review and merging are done on his work's pull requests, so the lane gets an independent review before it lands. The earlier steps of the prompt are still not read.
