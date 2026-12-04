ID: AFTER-239
Status: done
Landed: 0e9a69f2bf
Type: feature
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# A Tendy can tell whether its own listener works

**Why**

A pull request sat green for two hours on 2 Dec: its Fixer's own
listener waited for CI to read "success" and Tend says "green".
Nothing shows a Tendy what its listener did, the tool's words name
neither the values to compare against nor the shape of an answer
inside a listener, and a first look one interval away looks the same
as a broken one.

**What**

`tendy.listeners` says for each listener when it last looked, what
that answered, its last error and when the next look is due. A
listener that throws three looks running tells its Tendy once.
`tendy.listen` says when the first look comes and what a call
answers inside a listener. `pr.view` and its neighbours name the
words they answer with.

**How**

From what the daemon already keeps of a written listener's looks.
Lane `brian/listener-honest`.

**How it is proved**

Tests on the daemon's listeners and the tools' answers; the role
and tool text tests.

- 2 Dec, 19:40 (FD-R475): a builder started.
- 2 Dec, 20:19 (FD-R481): landed on main through 0e9a69f2bf, with the sentence on how a call answers kept after a weak-model trial (0 of 6 without it, 6 of 6 with it).
- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: 0e9a69f2bf.
