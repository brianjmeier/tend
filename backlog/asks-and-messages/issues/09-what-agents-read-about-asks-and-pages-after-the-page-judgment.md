ID: ASK-09
Status: needs-triage
Status was: todo
Type: feature
Created: 2026-11-30
Project: asks-and-messages
Spec: [Asks and messages](../spec.md)

# What agents read about asks and pages, after the page judgment

**Why**: From FD-R294. He asked twice, five hours apart, "explain more about each side so I can know better to decide": the ask named its options but not what each one made true. The session also restated every answer in chat and on a page, wrote facts about his product it had not seen in code (he corrected five), and filled the page with hashes, paths and internal words.

**What**: Four sentences in the texts agents read, each tested the usual way (rounds and a trial with a weak model, never applied untested): each option's consequence says in one plain sentence what is true after that answer and not after the others, and the reasons go on the page named as the ask's argument; an answer is already on its card and is not restated in chat or on a page; a fact about the product that was read and not seen in code is put to the person as a question; no hash, path or internal word on a page unless the person acts on it.

**How**: The ask tool's own description (`toolkits/messages`) for the first; each role's `role` skill for the rest.
