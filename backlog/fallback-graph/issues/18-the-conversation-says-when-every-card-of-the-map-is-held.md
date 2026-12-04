ID: FG-18
Status: needs-triage
Type: feature
Created: 2026-12-03
Project: fallback-graph
Spec: [Fallbacks are two kinds of map](../spec.md)

# The conversation says when every card of the map is held

**Why**: With every account of a map held, the conversation said only "Waiting for an agent: free again … at 00:10". Nothing said that the whole map was held, by which limit on which account, so the person could not tell a held map from a broken fallback.

**What**: The wait says that every card of the map is held and names the one that frees first.

**How**: It needs the reason for a hold sent to the window and the phone.

**How it is proved**: A map of two held accounts: the conversation names both and the time the first frees.

- 3 Dec, 23:02 (FD-R554): filed from the build of AFTER-289. Not begun.
