ID: AFTER-136
Status: done
Type: bug
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# An oversized page is refused with what to drop

**Why**: The page in FD-R294 grew from 72 KB to 345 KB in eight hours, most of it history and pasted reports. Tend refuses a page over its limit, but the refusal says "split the page into smaller ones", which invites the same growth across several pages.

**What**: The refusal says to keep on the page only what is true now and what still runs or waits, and that an answered question is kept with its ask and finished work with its result.

**How**: `apps/daemon/src/draws/index.ts`, with the tests and texts that quote the old words. Same lane as AFTER-135. No trial of the new sentence with a weak model was run.

**Landed**: 30 Nov (FD-R298), for the refusal of one page and of a Tendy's pages in total.
