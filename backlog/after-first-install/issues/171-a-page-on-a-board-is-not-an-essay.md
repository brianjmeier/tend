ID: AFTER-171
Status: doing
Type: bug
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# A page on a board is not an essay

**Why**: 1 Dec (FD-R337), installed 0.1.25. His words: "That amount of prose should be ilegal on tend". A Builder's page: numbered sections and lists of forty and more sentences.

**What**: Code refuses a page that shows more than 200 words at once, holds more than 1,200 with its folds, or has a paragraph or list item over 40. The refusal gives the count against the bound and says what a board is for: a picture, a table, one short line per item, and reference behind a fold with a summary. A fold opens and closes with one press, by keyboard too (FD-R340: today a fold on a page cannot be opened at all), reads like Tend and takes comments on what is inside it. A page already kept stays drawn until it is next drawn.

**How**: Branch `brian/board-pages`, with AFTER-170. The count is made where a page is accepted, for html, markdown and scripted pages alike. The numbers are named constants and his to change. The tool's words are tried on a weak model with a task that invites an essay: it must end in an accepted page within two tries.
