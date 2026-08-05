# 15 — Templates: shells and workers

Status: resolved
Blocked by: 12, 14
Plan: §13 (template contexts), §2 (Template context), §9 (the deal)

First two of the five: the copy-first quick start and the
cards-and-views proof.

## What must be true

- **shells** — the smallest context: one command, one button, one
  plain shell session.
- **workers** — a session per assigned ticket, driven to done; proves
  cards + views end to end.
- Both ship as full source under the §9 deal: working example, living
  test, proof of a visual claim.
- Template copy — user-facing wording of any CTA/copy goes to Brian
  before landing.

## Answer

Resolved with the shipped Shells and Workers full-source contexts. Workers'
external commands now register through the public activation-owned
`tend.manage` lifecycle boundary; the copied runner drains output, reaps the
process tree, and tears down without a public `AbortSignal`. The installed SDK
contract and living copy tests cover that boundary without adding a tenth verb
or tool. Workers recognizes managed session ownership only from display names
whose stable prefix is a grammar-valid Linear identifier; unrelated manual or
moved sessions remain outside reconciliation even when their names contain the
same visible separator.
