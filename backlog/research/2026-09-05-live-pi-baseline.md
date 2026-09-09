# WC-03: initial real Pi scope evidence

2026-09-05. Partial evidence for the retained live checks, not WC-03 completion.
Pi 0.84.2 is already installed at `/usr/local/bin/pi`; the daemon fixture and
built Tend CLI use the existing Bun 1.3.5 toolchain.

## Maintained configuration and catalogue probes

The temporary probes below now have maintained, portable counterparts in
[the verification guide](../../tooling/verification/live-pi.md):
`tooling/verification/live-pi.ts` and `live-pi-scope.ts`. They take explicit paths
to installed Pi and, for the scope probe, a matching built Tend CLI. Both choose
`openai/gpt-5.5` metadata explicitly, use disposable configuration, and send no
provider prompt. Provider environment variables may be inherited; no credential
files are copied and no provider transcript is printed.

Root verified both commands with Bun 1.3.5 and real Pi 0.84.2. Configuration
changed medium → low, daemon restart rested the process, and revival preserved
the same model/low thinking at epoch 2. The scope command observed unchanged
plain/unbound tools, the same Pi/Tend session moving Alpha → Beta, the actual
catalogue change, and accepted/refused action responses of 200/400. Each exited
zero and emitted only its small evidence summary. Logs:
`/private/tmp/tend-portable-pi-config.log` and
`/private/tmp/tend-portable-pi-scope-fixed.log`.

The scope probe also exposed a real daemon heartbeat cleanup defect: assertions
finished promptly but the process took 62.61 seconds to exit. Closing Pi stdin
did not resolve it. Clearing and joining the cancelled daemon stream lifetime
reduced the same timed reproduction to 2.46 seconds. These are individual
reproduction timings, not a general performance benchmark. Dedicated stream
regressions and independent review belong to the owning daemon change.

The portable harness initially had a redundant fixture-bin creation and ambient
model-selection assumption; independent review found both and root corrected
them before the final run. Its cleanup now closes input and joins child exit
and both output streams, preserving primary failures when cleanup also fails.
Native-profile coexistence, provider inference and the qualitative collaboration
exercise remain unverified; this does not close WC-03.

## What ran

Two headless Pi processes ran in a disposable working/configuration directory,
with discovery of global extensions, skills, prompts, themes and context files
disabled. Startup network operations and telemetry were disabled. No model
prompt was sent, and no provider credential was copied or printed.

- Plain Pi exposes `read`, `bash`, `edit`, `write`; `grep`, `find`, `ls` remain
  available but inactive.
- Loading Tend's actual self-contained Pi extension without Tend credentials
  preserves those same active and available tools. It exposes no `tend` tool.

A separate bound run used a real daemon, Unix socket, durable state, hosting and
the built Tend CLI. Disposable Alpha and Beta contexts each supplied one scoped
action. A terminal fixture supplied custody without launching a terminal; the
probe separately launched the real installed Pi process with that session's
temporary credential and a copied, unchanged Tend extension.

Pi's own `getAllTools()` registry was observed without changing registration or
invoking a model. Before moving, its `tend` catalogue contained Alpha's action.
After the real `sessions.move` operation, the same Pi process and session showed
Beta's action and no Alpha action. Tend retained the same session identity.
The four built-in active tools and the `tend` tool remained active throughout.

Using the moved credential against the real daemon accepted Beta's action
(HTTP 200) and refused Alpha's (HTTP 400). These direct RPC assertions verify
daemon authorization; they are not a claim that a model selected or executed
the Pi tool. Pi reported its selected model as `openai/gpt-5.5` in both states;
provider execution has not been verified by this probe.

All assertions passed, the real Pi process exited, the daemon fixture drained,
and the probe exited zero. Installed Tend/Pi configuration and the daily driver
were untouched. An initial unisolated `pi --help` attempted a settings lock and
was refused by the sandbox; subsequent probes explicitly used isolated config.

## Reproduction artifacts and probe correction

Temporary artifacts on the verification Mac:

- `/private/tmp/tend-live-pi/probe.py` and `probe.ts`: plain/unbound comparison;
  results `plain.json` and `unbound-tend.json`.
- `/private/tmp/tend-live-pi/bound.ts`: real-daemon/live-Pi catalogue probe;
  `bound-result.json` and `bound.log` retain the result.
- Run the bound probe with `/opt/homebrew/bin/bun`; its temporary Unix socket
  and child processes require host execution permission. It reuses
  `tests/acceptance/world.ts` and the built native CLI in this checkout.

Two diagnostic attempts observed the catalogue but failed to collect it:
Pi's RPC output guard redirects extension stdout to stderr, preserving stdout
for protocol frames. The probe now parses its explicitly tagged observation
events from stderr and ordinary RPC responses from stdout. The installed
`dist/core/output-guard.js` establishes this behavior. A generated diagnostic
newline was also corrected. Neither failure was a Tend catalogue failure.

## Remaining evidence

- A real provider request through Tend's conversation owner with the selected
  model/provider and configured guidance, plus the retained qualitative exercise.
- Configured native-profile coexistence beyond the minimal built-in surface.
- The related new steering/guidance/authoring features after their implementation.
- The final integrated handoff and qualitative scenario coverage beyond the
  maintained configuration/catalogue commands above.

`tests/acceptance/profile.test.ts` still refers to the deleted
`docs/live-acceptance.md`. Update that stale pointer when consolidating WC-03's
final evidence; do not restore obsolete cutover instructions. None of these
remaining checks is being waived as a physical-device limitation.

## Real conversation owner and provider probe

A further isolated probe (`/private/tmp/tend-live-pi/conversation.ts`) launched
installed Pi directly under Tend's real conversation owner. The wire transcript
reported `openai/gpt-5.5`; `sessions.agentInfo` returned the actual commands,
models, thinking-level and statistics responses. Configuring thinking from
medium to low was reflected in the real Pi transcript. A subsequent run asserted
that daemon restart rested the process, and `sessions.revive` restored the same
model and low thinking level under epoch 2. Both no-prompt runs exited zero and
drained the temporary daemon and child.

The optional provider run disabled tools, context files, extensions, skills,
prompt templates and themes, and sent only `Return exactly TEND_PROBE_OK.` with
a synthetic system prompt. The existing environment OpenAI credential was
rejected with HTTP 401 (`invalid_api_key`). Pi returned an assistant error record;
Tend retained that error in its transcript. The probe correctly failed its
expected-response assertion and drained resources. No retry with that credential
was attempted; no credentials were copied, replaced or added. Provider execution
and the qualitative exercise remain blocked on working authorized access.
Do not interpret selected-model metadata or this rejected request as a successful
model inference. Raw temporary provider diagnostics are not repository artifacts.

Re-run the configuration-only probe with Bun 1.3.5 and host socket permission.
Set `TEND_LIVE_PROVIDER=1` only when intentionally running its one synthetic
provider request with working access. The isolated configuration persists across
these temporary probe runs, so its later initial thinking level can already be
low; the first configuration run supplied the medium-to-low evidence.
