ID: OWN-21
Status: wontfix
Status was: needs-triage
Type: feature
Created: 2026-12-09
Project: own-toolkits
Spec: [Your own toolkits](../spec.md)

# Tend brings your folder's toolkits up to its SDK, and you hear about it

**Why**: 9 Dec, after `pr.held` became `pr.tended` and a side session hand-fixed step-back in the person's folder: "we should have a process for tend to update toolkits to new versions. Doing this outside tend and without me even knowing if i need to is bad ux". The same day `defineToolkit` began to require `words` (`d7c4f2b63e`); the folder's four toolkits, brought up to `df38e18292` that morning, lacked it, so any build from main after it refuses all four at load, and nothing tells him. Asked whether to fix delivery now: "go for it".

**What exists**

- The folder's README names, for each toolkit, the Tend commit it was copied from and last brought up to (`df38e18292`). Nothing reads it.
- At load, the SDK refuses a toolkit in words that name the field (`words must name each kind of word…`). The refusal reaches the daemon's log, not the person.
- `SDK_INTERFACE` (PLUG-02) counts runtime exports only; a new required field leaves it as it is (AFTER-189), so the number cannot say a folder is stale, and a person's own toolkits make no claim.
- A build knows the commit it was made from (Upkeep needs 0.1.48 for that).
- Upkeep's report, `upkeep.report`, already carries trouble from any Tendy to the keeper.

**What goes**

- Hand-fixing the folder from a side session the person never hears about.
- The copy-and-bring-up lines in the README, once a record in the folder holds the same facts for code to read.

**What is added**, lean, open to his ruling:

1. **A record of where each toolkit came from.** One file in the folder: for each toolkit, the path in the Tend repository it was copied from and the commit it was last brought up to. The README's lines move into it.
2. **Refused at load is Needs you.** A toolkit of the person's folder that the SDK refuses becomes one item on Home's Needs you: which toolkit, the refusal's words, and one press, "Bring it up".
3. **Behind is said, not pushed.** When the build is newer than a toolkit's recorded commit and its source path changed in between, Home's board says so in one line with the same press. Nothing is done until he presses.
4. **Bringing it up is a Tendy's job, visibly.** The press starts a Builder in the folder: a three-way merge with the recorded commit as base, Tend's source at the build's commit as theirs and the folder as his, keeping his changes; the toolkit's own tests from the Tend repository run against the result; the record's commit moves. It hands back a diff he reads before it is committed to his folder.

**How it is proved**: On a scratch daemon with a scratch folder: a toolkit missing a required field shows on Needs you with the SDK's words; one whose source moved shows as behind; the press brings a copy with a local change of its own up to the new source, keeps the change, runs its tests, and moves the record. Not proved by tests: the merge on his real folder.

**Open, his to rule**: whether "behind" (3) shows at all, or only "refused" (2); where the Builder runs when the folder is on more than one machine; whether a plugin (`plugins.lock`) is brought up the same way.

**Ref**: `packages/tend/src/toolkit.ts` (the load refusal), `packages/tend/src/version.ts`, `backlog/toolkit-plugins/issues/02-an-ordered-sdk-interface-number.md`, `ai-sharing/brian-setup/tend-gardens/README.md`. Memory: Toolkit upgrades belong in Tend.

## Comments

- 2026-12-09: the folder's own `.tend/sdk` was already SDK 30 and required `words`, so his Tend was refusing all four toolkits at load and nobody saw it. Brought up by hand in ai-sharing `4e87f8cacb`; the folder now type-checks against its SDK.
- 2026-12-09: ruled: a toolkit that is only behind shows, "with a smaller msg, dont oversell it". On the Builder: "what Builder?". On plugins: "plugins and toolkits should be the same, didn't we unify alreadY?" Not yet: PLUG-11 (toolkits and plugins are one thing) is a spec still to write. What exists already does most of this ticket: a plugin's line in `plugins.lock` records where its files came from, which revision and their hash (PLUG-05), and PLUG-07's update fetches the source, shows what changed, and replaces the files on his press, never overwriting a copy changed by hand ("Keep the edit, stop updating that one", FD-R35). So the record in (1) is a lock line and the Builder in (4) goes: an update is code, and an agent is needed only for a copy he changed by hand that the SDK now refuses. Lean: fold this ticket into PLUG-11, with his folder's copies of Tend's toolkits taking lock lines.
- 2026-12-09: folded into PLUG-11, as Brian ruled ("Yes, fold it"): the section "Your folder keeps up with Tend" in [flows-spec.md](../../toolkit-plugins/flows-spec.md) carries this ticket's rulings, without its own record file or a Builder. Its tickets follow from that spec.
