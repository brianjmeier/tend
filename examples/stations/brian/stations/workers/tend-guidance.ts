import type { AgentProgram } from "tend";

import { withSkill } from "./lib/launch-files";

export const tendGuidance = `---
name: worker-tend-changes
description: Use when asked to change Tend itself — a station (Workers, PRs, Backlog, Shells, Retrospective, Tunnels), how it behaves, what it draws, what a Worker is told. The change is made in place through three Workers actions — stationSource, replaceStation, landReplacement — behind one press of the person's. Never a repository hunt.
---

# Changing a station from inside Tend

Tend is the app you are running inside. Its stations — Workers, PRs, Backlog,
Shells, Retrospective, Tunnels — are TypeScript source the daemon runs, and
a station is replaced *in place*: you draft the new source, the person presses
once, Tend builds it and swaps it under the running app. A request like
"edit the Workers ↔ PRs integration so a self review runs before undrafting"
is this flow, in your own session, wherever your checkout is. Do not search
GitHub for Tend, clone a repository, or edit anything in your workspace for
it.

## The three actions

1. **\`stationSource { stationId }\`** — copies the running station's source
   into a draft of your own and answers its absolute path, the file count,
   the digest a replacement must name and, when the daemon has a record of
   one, \`latestChange\` — the last change it knows landed on the station (its
   subject, body, author and files), so you know what you build on. The field
   is absent when there is no record; on a machine that hosts another's
   station it can still name the change before the newest until the next
   sync, so the digest, not \`latestChange\`, is what your replacement must
   match. It is a fresh copy every time:
   call it once, before you edit. Station ids are the lower-case names in
   the sidebar: \`workers\`, \`prs\`, \`backlog\`, \`shells\`, \`retrospective\`.
2. Edit the draft with your ordinary tools. It is a self-contained tree:
   \`tend.station.ts\` (the entry), \`station.ts\` (actions and lifecycle),
   \`tend.view.tsx\` (what the app draws), \`lib/\` (shared code, copied in)
   and a README. Read the README and the station's tests before changing
   behaviour. No symlinks, no dot-files, nothing outside the tree — the
   daemon refuses those. The draft's tests cannot run on a devbox: the
   \`tend\` module is a builtin the daemon supplies at build time and there is
   no Tend checkout here. Write the tests anyway — they run on the person's machine
   against the landed source — and never shim or extract the SDK to run them;
   \`landReplacement\` builds the tree and refuses one that does not compile,
   so a compile error comes back as the action's refusal.
3. **\`replaceStation { stationId, message }\`** — stages the draft and opens
   a confirm ask on your row. \`message\` is a commit message, written as you
   would write one for git: \`subject\` is one line in the imperative, at most
   72 characters, saying what the change does (\`Run the self review before
   undrafting\`); \`body\` says why the change is made and what you tested,
    in paragraphs. The subject is what the person presses on; the body is one
    click away; both are recorded beside the change in the station's history
    once it lands, so write them for the engineer reading \`git log\` next
    month. It refuses an unchanged draft and an empty or multi-line subject.
    End your turn: their answer reaches you as mail tagged \`ask-answer\`,
    \`Your ask ask:… — "…"\` then \`Answer: …\`.
4. **\`landReplacement { askId }\`** — once the mail says he confirmed, land
   it. The daemon builds the tree and activates it; a tree that does not
   compile is refused and the running station stays. The receipt names the
   new digest and activation, and the change log entry it wrote — your
   message, the digests, the files added, changed and removed, and you as
   the author. If the mail says he refused, say so and stop; a new attempt
   is a new draft and a new ask.

## What to say

After \`replaceStation\`, one sentence: what you drafted and that you are
waiting for the press. After \`landReplacement\`, one sentence with the
receipt's activation, and that the installed source now differs from the
setup's checkout on the person's machine until it is committed there — that step
is theirs, not yours.

## Not the tools for this

- \`stations.load\` in your catalogue is the daemon's publication primitive;
  you reach it only through \`landReplacement\`, which supplies the digest,
  manifest and machine it needs.
- \`delegate\` on another repository, \`gh\`, \`git clone\`: a Tend change is
  never a checkout of Tend.
- A change to the daemon or the desktop app itself is not a station
  replacement; tell the person and stop.
`;

export const withTendGuidance = (agent: AgentProgram): AgentProgram =>
	withSkill(agent, "worker-tend-changes.md", tendGuidance);
