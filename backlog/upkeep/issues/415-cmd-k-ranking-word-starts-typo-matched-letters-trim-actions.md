# UPK-415 — Cmd K ranking: word-start matching with one-typo fallback, matched letters shown, other sections trimmed when sessions match, '>' for actions

ID: UPK-415
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-559 (report 303). Cmd K's search was a plain substring check with flat bonuses (`packages/renderer/src/shell/search-match.ts`): "del" found "model", word starts did not rank above mid-word hits, a typo found nothing, a row did not show why it matched, and every section filled 12 rows even when the session wanted had already matched. Brian approved items 3, 4 and 5 of "Cmd K: ideas from t3code" (reference: t3code @4c68fdca, `packages/shared/src/paletteSearch.ts`).

## What

- Each query word gets a match class against the title, then the subtitle and keywords: exact whole title, whole word, word start (after any non-letter/digit, or a camelCase hump), mid-word (only for words of 4+ letters), one typo (edit distance 1 against the whole word at a word start, only when nothing better matched and the word has 4+ letters). A title match beats a metadata match in the same class. The row ranks by its weakest word, then the old tie-breaks; sections rank by their best row.
- The scorer returns matched ranges in the original title (through accents and @). Kit's `PaletteRow` takes `labelParts` and draws matched parts bold. A row matched only by its subtitle or keywords appends "matched in subtitle" / "matched in keywords" to its sub line.
- When any session or authored row matches a typed query, Actions and Stations show at most 3 rows. A query starting with `>` searches only Verbs and Actions with the rest.
- R-548's exact-identity narrowing and Needs you are unchanged. The CK-04 verbs test lists verbs through `>` now, because a lone "e" no longer matches mid-word.

Tests: `packages/renderer/src/shell/search-match.test.ts`, `palette-index.test.ts` ("ranking and trimming (R-559)").

Size: install.

## Comments

- Landed in the commit that adds this ticket.
