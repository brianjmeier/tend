ID: AFTER-301
Status: needs-triage
Type: bug
Created: 2026-12-04
Project: upkeep
Spec: [After the first install](../spec.md)

# A Gardener's listener can read a pull request and keep its board true

**Why**: The person asked three Gardeners to put a flow "in listeners" and to keep the board updated by a listener. One of them tried exactly that and was refused twice inside the listener: reading a pull request ("gardener does not pick pr.view") and writing its board ("a garden's description is written and read by its own Tendy, in its own call"). Only the train could be read. It told him: "Tend won't let my own watchers read PRs or redraw the board." So all three wrote timers that mail the Gardener a checklist, which costs a turn at every tick: every 5, 45 and 60 minutes, with nothing changed most times, and one mailed the same long text twice in eight minutes. A board that is to be live from listeners cannot be.

**What**: A listener a Gardener writes can read what it needs to see a change (a pull request's state, the train) and can keep a part of its own board true, so the Gardener is woken only when something it must decide has changed.

**How**: Two things, each to be looked at before building: which reads a Gardener picks (it reads pull requests with the shell today, so the read is not withheld, only moved out of Tend), and whether a listener's write to its own Tendy's board is that Tendy's hand. The lean: a board part bound to a listener's value, so no call writes the board at all.

**How it is proved**: A Gardener's listener reads a pull request on the fake GitHub and a board part shows its state; the state changes and the board follows with no turn of the Gardener; a tick with nothing changed mails nobody.

- 4 Dec, 11:59 (FD-R569): filed from the reading of three Gardeners' conversations on the devbox (AFTER-300). Not begun.
