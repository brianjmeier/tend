# UPK-207 — A station's request line reads in plain words, not its own name and an internal kind

ID: UPK-207
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-84 (report 18), last filing. The Pull Requests header read "3 Pull Requests babysitting requests waiting for you". `stuckGroupWords` (`packages/renderer/src/shell/request-rows.ts`) built every incoming group as `${count} ${author} ${kind} requests waiting for you`. On a station's own page the author is the station itself and the kind is a label only the station understands, so the line repeated the page's name next to plumbing and did not say what was wanted.

## What

- Incoming requests read as what they want: an answer. The station's own requests drop the author ("3 waiting for an answer"). Another station's or session's requests name the sender ("2 from Backlog waiting for an answer"). The person's own requests read "1 you sent, still waiting". Incoming groups are keyed by sender alone, because the kind no longer shows. Tend still never reads a kind's meaning.
- Outgoing requests stay "2 waiting on Pantry for a database".
- Pressing the line already lists the waiting requests, each with its input and Refuse. With nothing stuck the line is absent. `StationPage.test.tsx` covers both, and its expected words now follow the new wording.
- R-84's other filings were already fixed on main. `bun run check-station-rules` passes, and `tooling/visual/src/prs-fixtures.test.tsx` renders PRs rows from both the design-adoption and the m3prs fixtures.
- Gate flake found while landing: `tooling/verification/ui-audit/isolation.test.ts` sometimes read `launch.json` half-written ("JSON Parse error: Unexpected EOF"). `serve.ts` now writes each evidence file to `.partial` and renames it into place. `packages/renderer/src/shell/tab-id.test.ts` scans the whole repo and timed out at the 5s default when the machine was loaded, so it now has a 30s budget.

Tests: `packages/renderer/src/shell/request-rows.test.ts` checks that the station's own requests leave out its name and kind, that another sender is named, and that zero stuck gives no words. `StationPage.test.tsx` checks that pressing the line lists the requests.

## Comments

- Landed in the commit whose trailer reads `R-84 · UPK-207`.
