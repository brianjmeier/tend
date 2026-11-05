# UPK-354 — A Worker retries a temporary provider error for 10 minutes, then moves to another route for the same model, and every failure reaches its supervisor

ID: UPK-354
Status: done
Type: bug
Created: 2026-11-05
Project: upkeep

## Why

R-481 (report 202). In the THE-7140 build a 30-minute gateway outage answered 404 "No fallback model group". A sub-Worker's failed turn stopped for good: `failedResult` (`examples/stations/brian/lib/worker-diagnostics.ts`) called only 429 and 5xx retryable, and nothing in Workers retried. Workers resumed only when their supervisor mailed them, and the mail's recovery text called the request invalid. Worker c8e4e131's 04:52:52Z failure was never mailed at all: `restMessageOf` (`lib/supervisor-mail.ts`) hashed only stop, final message and rested-with, and a failed pi turn has no final text, so its second failure after a resume hashed the same as the first and was stamped silently. The build sat idle for 8 hours.

## What

- Temporary failures come from one table in `worker-diagnostics.ts`: 429, 5xx, network drops (ECONNRESET, ETIMEDOUT, fetch failed, socket hang up, overloaded) and a gateway's missing model-group route are retryable; 400, 401, 403, a spent budget and any other 404 are not.
- A sub-Worker resting on a retryable failure is held back from its supervisor (`lib/provider-retry.ts`, `retryProviderFailures` in `supervisor-mail.ts`). The station resumes the same session after 30 s, 1, 2, 4 minutes, then every 4. Any other rest ends the run. The run's state lives in the roster entry's `providerRetry`, so it survives a reload.
- After ten minutes the session moves to the next untried route in the new Workers setting `fallbacks` (`route -> route, route`, one line per route, refused by shape naming the key) through `sessions.configure`; the supervisor gets one `route-switch` line and ten fresh minutes start. Once no route is left, the supervisor gets the failure mail naming the routes tried; a model without a line says it has no fallbacks in Workers settings.
- The "never repeat" key adds status, summary and the mailbox revision for a failed or cancelled rest.
- Recovery text comes from a table per failure kind (rate limit, temporary provider, credentials, invalid request, budget).
- Brian's `workers/settings.json` ships the DeepSeek line: fireworks → venice.

Tests: `lib/worker-diagnostics.test.ts`, `lib/provider-retry.test.ts` (retry in place, switch route, no fallbacks, the missed notice, a reload mid-window), `stations/workers/settings.test.ts`.

Size: reload.

## Comments

- Landed in the commit that adds this ticket. The Safety checker's own 404 is pi's and out of scope.
