# C7 calendar connection candidate — 2026-09-28

This local integration implements Brian's alpha ruling: consent opens in the
Mac browser, and Brian pastes the complete failed-localhost browser address
back into Day. It has not been run against Google, dev-brian, a test OAuth
client or the installed Tend app.

## Boundary

- The optional authored `DayCalendar.authorization` port begins and completes
  consent. Day's two actions are `access: "user"` with no delegation. Neither
  action writes to Day's store, Log, draw or requests.
- The shipped gog adapter uses v0.42.0 `--readonly auth add <account>
  --services calendar --remote --step 1/2 --json` on **both** steps. gog's
  read-only mode requests read-only scopes and blocks mutating API calls at
  runtime. Step 1 accepts only a Google consent URL for
  the default `http://localhost:1` redirect. Step 2 sends the complete pasted
  redirect as `--auth-url`; gog checks the state and exchanges the code. Day
  checks that gog reports the selected account and Calendar service, and
  returns only `{ connected: true }`.
- `GOG_CLIENT` and `GOG_HOME`, if set in the Day daemon's environment, are
  captured by the station. Every gog authorization, list and read call
  receives the same client flag and home override; a real-child test showed
  that relying on a later change to the daemon's ambient environment did not
  pass those values to the child. The account comes from the same Day setting
  on every call. gog owns its OAuth client, PKCE state and token files on
  Day's machine. These values and the gog process stay on dev-brian when Day
  is hosted there.
- Brian chose a read-only Day alpha. The shipped gog adapter exposes no writer;
  Day's authored read-only mode retires old queued changes with durable
  evidence and never sends them on a later mode change. C6 conditional-write
  work is deferred to connector research.
- The only auth values crossing the sealed machine connection are the short
  lived consent URL in the begin result and the pasted redirect in the
  complete input. The view clears the pasted field before waiting for the
  complete result. A successful completion refreshes calendar choices in the
  same picker, without a second press. The consent link leaves the view when
  it closes or the complete press starts. Adapter errors ignore stdout, stderr and thrown
  command errors. The external opener's sync and async errors omit the URL.
- The ordinary desktop action call supplies no `invocationId`; consequently
  the daemon's generic invocation-answer store does not save these results.
  The daemon trace records byte counts and outcomes, not RPC bodies. A caller
  that manually adds an `invocationId` to the generic RPC would invoke the
  generic durable-answer behavior; that route is outside this UI flow and
  remains an architecture question if Tend later needs a universally
  non-retainable action type. This candidate proves non-retention for Day's
  authored UI path, not for every possible caller of the generic action RPC.

## Local proof and remaining QA

Fake-command tests cover exact argv, explicit client/home consistency, a
restart between steps, malformed redirects, gog rejection of a replay, wrong
account/service, invalid URL and sanitized errors. The Day action and view
tests cover user-only access, absence from durable Day state, Mac opener
dispatch, and clearing the pasted field. The gog v0.42.0 source confirms JSON
`auth_url` in step 1 and `stored`, `email`, `services`, `client` in step 2:
<https://github.com/openclaw/gogcli/blob/v0.42.0/internal/cmd/auth_add.go>.

Live C7 still requires the dedicated test OAuth client, account and calendar
in `qa-plan.md`, with Day on dev-brian and consent on Mac. Test that the
installed gog build accepts `--readonly` and `--no-input` in both remote
steps, that the resulting grant is read-only, that the
selected client/home survive a Day daemon restart, and that the callback
address remains visible in the browser after the expected localhost failure.
Do not capture the URL, redirect, client JSON, access token or refresh token
in QA artifacts.

The full redirect is a transient `gog --auth-url` process argument on
dev-brian because gog v0.42.0 exposes no stdin form for remote step 2. It is
not retained by Day, but may be briefly visible to other processes running
as the same OS user. A future gog integration can remove that exposure if it
offers a private input channel.

Source review of v0.42.0 `AuthAddCmd` found `--auth-url` declared as a plain
string. Step 2 trims that string and passes it directly as `AuthorizeOptions.AuthURL`;
there is no `@file` expansion or stdin read on this route. Passing `@file` or
`-` would supply those literal strings as the URL. This is a source-level
finding; no live auth command was run. The remote path sets `RequireState:
true`, and gog's manual state store holds the PKCE verifier in its config
directory. Day additionally checks the callback origin and the presence of
exactly one code and state before invoking gog. State matching and replay
rejection remain gog's responsibility.
