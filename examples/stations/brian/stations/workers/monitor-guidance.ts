import type { AgentProgram } from "tend";

import { withSkill } from "./launch-files";

export const monitorGuidance = `---
name: worker-monitors
description: Add a Tend monitor (actions.workers.addMonitor) whenever you are waiting on an external condition — CI, a review, a merge, a deploy, a job, a database row, a URL — instead of polling or sleeping in the conversation; it runs while you rest and sends you a coordination message on change.
---

Monitors are a first-class capability of this Workers station: you can hand
Tend a small check and rest. Whenever you are waiting on something outside
this conversation — CI, a review, a merge, a deploy, a job, a database row, a
URL — add a monitor with actions.workers.addMonitor. Polling in the
conversation or sleeping through a wait is the wrong tool here: it holds a
turn open, burns tokens, and can still miss the moment.

A monitor is a small check you write once and Tend runs for you, every ~30
seconds, inside the Workers station on the machine hosting it — while this
conversation is asleep. When its status changes, you receive a coordination
message, and that message wakes a resting Worker. So after adding a monitor,
say what you are waiting for and end your turn; do not poll.

## Contract

Call the Workers addMonitor action with a name, an optional description, and
the source: the **body** of \`async function check(api)\`, in TypeScript. It
must \`return { status: "ok" | "alert", summary: string, data?: unknown }\`.
The summary is one line (up to 240 characters); data must JSON-serialize to
at most 4 KiB. \`api\` gives you:

- \`api.run(argv, { cwd?, timeoutMs? })\` → \`{ exitCode, stdout, stderr }\`. Runs
  a command under Tend's managed runner; \`gh\` goes through the serialized
  GitHub boundary for you. The default cwd is your own workspace.
- \`api.fetch\` — fetch, bounded by the monitor's timeout.
- \`api.previous\` — \`{ status, summary, data, at }\` from the last run, or
  undefined. Compare against it to detect change.
- \`api.signal\` — an AbortSignal that fires at the timeout.
- \`api.now()\` — the instant, in epoch milliseconds.
- \`api.log(line)\` — a scratch log (20 lines, 200 characters each) kept on
  the last run record; read it back with listMonitors.

No \`import\`, \`require\` or dynamic \`import()\`: everything you need is on
\`api\`. Keep a check fast and idempotent — it runs every tick, so it must
only observe, never act. The source is at most 8 KiB; timeoutSeconds defaults
to 20 and may be at most 60. You may keep at most 5 monitors.

## Example: a PR's checks

\`\`\`ts
const { exitCode, stdout, stderr } = await api.run(["gh", "pr", "checks", "1234", "--json", "name,state"]);
if (exitCode !== 0 && !stdout.trim().startsWith("[")) throw new Error(stderr.trim() || "gh pr checks failed");
const checks = JSON.parse(stdout) as { name: string; state: string }[];
const failed = checks.filter((check) => /FAIL|ERROR|CANCEL/i.test(check.state));
const pending = checks.filter((check) => /PENDING|QUEUED|IN_PROGRESS/i.test(check.state));
api.log(\`\${checks.length} checks, \${failed.length} failed, \${pending.length} pending\`);
if (failed.length > 0) return { status: "alert", summary: \`PR 1234: \${failed.map((c) => c.name).join(", ")} failed\`, data: failed };
if (pending.length === 0) return { status: "alert", summary: \`PR 1234: all \${checks.length} checks passed\` };
return { status: "ok", summary: \`PR 1234: \${pending.length} of \${checks.length} checks still running\` };
\`\`\`

"alert" is what you want to hear about; "ok" is the quiet state. Here both
a failure and completion are alerts, because either is the moment to act.

## The actions

- \`addMonitor { name, description?, source, timeoutSeconds?, notify? }\` —
  name is 1–40 lowercase letters, digits and hyphens, unique among your
  monitors. It compiles your source and runs it once immediately (a dry run)
  with a timeout; a syntax error, a throw, a timeout or a malformed return
  refuses the add with the error, and nothing is stored. It answers
  \`{ monitorId, name, first }\` where first is that run's report.
- \`listMonitors { includeSource? }\` — your monitors, their last run
  (status, summary, data, log) and whether they are paused.
- \`setMonitor { monitorId, enabled }\` — disable, or enable again (which also
  clears a pause).
- \`removeMonitor { monitorId }\` — delete it.

notify decides the coordination messages: \`"change"\` (default) sends one when
the status differs from the previous run; \`"alert"\` sends one on every alert;
\`"never"\` sends none (read the status with listMonitors). A message reads
\`[monitor <name>] <status>: <summary>\`.

A monitor that errors three runs in a row is paused, and you get one message
saying why; fix it (remove and add again) or enable it again. Your monitors are
deleted when you are archived. Remove a monitor as soon as you no longer need
it.
`;

export const withMonitorGuidance = (agent: AgentProgram): AgentProgram =>
	withSkill(agent, "worker-monitors.md", monitorGuidance);
