ID: AFTER-177
Status: done
Type: feature
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# A Tendy explains a thing to the person in one drawn shape

**Why**: 1 Dec (FD-R350). He asked a Fixer what a pull request does, "visually", and got an html file and an essay in chat. The old app had this solved by a skill, the decision page, which he pointed at: "check the previous board/page skill we had on tend mode". It fixed the order of an explanation he could decide from and made each claim say how it was checked. Tend lost it with the old app, and a skill to load is not how Tend teaches a Tendy (30 Nov: a self-documented tool before a skill).

**What**: One shape in the kit that a Tendy fills with fields and Tend draws, in this order, a field left out when it has nothing: the finding as one sentence; the person's own questions, each answered in a line; context in at most three sentences; what it does for a user, as rows; before and after; what is still open, as rows; each risk with who meets it, what happens and whether it would be seen; what is untested; the decisions that are the person's, each with a recommendation and why. Each claim carries one of three marks: read in code, tested, assumed. Limits by code, so it cannot become an essay. The Tendy then points the person at it and says in chat only what it needs from them.

**How**: After the parts lane (AFTER-172) lands, on its Table and Graph. The kit has a `decision` part already: the lane first maps what it does and extends it or says why not. From the old zoom pages: one overview and details one press away, linked and never copied; that part waits for links between boards. Tried as agent texts are tried: reader rounds and a weak-model trial on "what does this change do, and what do you need from me".

**1 Dec, in review**: built on brian/explain-shape. An Explain is a kit part a Tendy writes in board.note beside Tables and Graphs: nine fields in order, each claim marked read in code, tested or assumed, refused past its limits field by field. The board, files.give and board.note say alike that chat then says only what is needed. Decisions read as words (a live ask would draw twice). Details one press away waits for links between boards.

**1 Dec, done**: on main at e71ef7c8a8, the whole suite green, reviewed by an agent that did not build it. Details one press away wait for links between boards.
