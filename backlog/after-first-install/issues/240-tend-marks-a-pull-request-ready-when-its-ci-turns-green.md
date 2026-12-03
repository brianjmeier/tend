ID: AFTER-240
Status: in-review
Status was: doing
Type: feature
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# Tend marks a pull request ready when its CI turns green

**Why**

Nothing wakes a Fixer when CI turns green on its draft, so each
Fixer writes its own polling listener, and on 2 Dec one of them was
wrong for two hours. A step that an if can decide should not wait on
an agent's hand-written code.

**What**

His yes, 2 Dec, to the lead's lean: `pr.ready` asked while CI still runs is
kept instead of refused, and Tend's own look marks the pull request
ready when CI is green at that head, telling its Fixer once. A red
CI is a debt as today; a moved head drops the wish. Asking for
review after it could follow by the same rule.

**How**

In the pull request toolkit's own watch and merge rules. Lane
`brian/ready-wish`; independent review before landing, since Tend
acts on his pull requests by itself.

**How it is proved**

To be written with the build.

- 2 Dec, 19:40 (FD-R475): proposed to him with the lean.
- 2 Dec, 19:39 (FD-R477): "yes"; a builder started.
- 2 Dec, 20:04 (FD-R483): independent review found three blocking things (a silent drop on his Draft press, a letter lost across a stop, a ready kept where nothing looks). Fix round sent; not landed.
- 2 Dec, 21:34 (FD-R485, FD-R495): three review rounds and a restructure (the kept ready lives on the holding, and the person keeps none); the landing suite is green on 20ef68d22a. Not pushed: held by his pause.
