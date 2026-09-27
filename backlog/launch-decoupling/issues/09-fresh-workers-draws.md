# LD-09 — A fresh install's Workers draws instead of failing on unset facts

ID: LD-09
Status: done
Type: bug
Priority: launch-critical
Created: 2026-09-23
Blocked by: none
Spec: [Launch decoupling](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Problem

The shipped Workers settings have no login or default repository. Its draw
included both keys with `undefined`, which the daemon correctly refuses as
non-JSON data. A fresh install therefore showed a failing Workers frame.

## Outcome

Workers omits optional facts until configured. The daemon's JSON refusal
remains strict; features that require login or a repository keep their own
specific refusals.

## Acceptance criteria

- [x] A Workers test paints a draw with unset login and repository through
      the daemon JSON validator without an exception.
- [x] A daemon hosting test boots the actual shipped Workers bundle with its
      shipped `settings.json` and observes the first empty-roster draw with
      no frame condition.
- [x] A clean local first-run capture shows the Workers page without a red
      frame. See [fresh-world evidence](../evidence/2026-09-23-first-run-and-replacement/ld-09-fresh-world.txt)
      and [the page](../evidence/2026-09-23-first-run-and-replacement/ld-09-fresh-workers-page.png).

## Comments

2026-09-25 — The current-main replacement of #299 lands this fix with
focused, context and example shard checks. The installed daily driver was
not modified. The wording of the old `is a undefined` refusal is a separate
copy-edit question; it does not change the JSON boundary or this acceptance.

2026-09-23 — Historical failing first-run evidence from the planning branch: [sidebar](../evidence/2026-09-23-headless-run/native-workers-failing-sidebar.png), [Workers page](../evidence/2026-09-23-headless-run/native-workers-failing-view.png), and [Settings](../evidence/2026-09-23-headless-run/settings-shipped-0-native-under-yours.png). The passing 2026-09-25 evidence above supersedes these failures.
