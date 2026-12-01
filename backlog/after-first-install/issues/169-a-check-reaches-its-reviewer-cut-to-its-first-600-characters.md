ID: AFTER-169
Status: doing
Type: bug
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# A check reaches its reviewer cut to its first 600 characters

**Why**: 1 Dec (FD-R334), installed 0.1.25. His words: "I'm turning safety off until you fix it, is unusable". A Builder four levels under Home had every call that went to review refused, with reasons such as "Only "/h…" of the Read call's file path was visible" and "the preview ends before the command's fence closes".

**What**: A reviewer always sees the whole call it judges. A check puts the call first and whole, then why the rules left it open, then the evidence, bounded by code with each cut said in words. A call too long to show is refused by code with those words; no model is asked to judge what it cannot see.

**How**: Branch `brian/safety-old-rules`, part E. A check is mail (`toolkits/safety-rules/review.ts`), mail over 16 KiB is delivered as a file's path and its first 600 characters (`apps/daemon/src/mail/index.ts`, `wordsFor`), and the reviewer is told to call no other tool. A check carries the brief and the person's lines of every Tendy up to Home, so deep in a garden it is always over the bound. Tests: a check four levels under Home with long briefs carries the call's whole input; a call with a 40 KiB input is refused by code. The weak-model trial of the reviewer's words runs once more on a check built this way.
