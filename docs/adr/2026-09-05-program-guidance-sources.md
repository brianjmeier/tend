# Selectable program guidance through immutable launch files

Status: adopted for CFG-03, 2026-09-05. Instruction distribution superseded by
[One instruction route for agent programs](2026-10-02-program-instruction-port.md);
copy-owned sources and pinning remain.

The generated Pi board skill previously combined capability documentation and
pairing preferences, and every launcher invocation supplied it. Custom skill
arguments could add instructions but could not replace these preferences.

`pi()` now selects shipped pairing preferences, `guidance: { source }`, or
`guidance: false`. The board capability reference remains separate. Both default
sources are exported by `tend/agents`; an author may copy and edit their source
explicitly. Launch, reload and upgrades never write authored files. Pi's ordinary
skill discovery is unchanged; these options select only Tend-supplied guidance.

The generic `AgentProgram` optionally declares a basename-to-source `files` map.
The conversation owner materializes bounded private immutable files and supplies
their paths to `command({sessionFile, files})`. The command may return environment
defaults; spawn environment overrides them and existing daemon credential/PATH
protection still applies. The host has no Pi, pairing or workflow interpretation.
Existing programs and direct default `pi().command({sessionFile})` remain valid;
custom guidance needs prepared files and refuses an unprepared direct call.

Source content travels as imported ordinary TypeScript data, so the existing
context dependency collector carries it to a remote host. No local Markdown path
is silently treated as transferable. The private optional `run.files` manifest
records filename-to-SHA-256 identity. Old records omit it; an empty map names no
files. Revive verifies and reuses recorded launch paths and bytes, independently
of later context/default edits. Rest/archive retain files. Failed launches and
permanent deletion remove them. Uncertain commits retain custody until restored
state resolves ownership. Reconciliation retries exact private source directories
that no live or archived session references; unsafe candidates remain untouched.

The Pi helper supplies explicit skill paths, including for an absolute executable.
Its shim marker suppresses duplicate defaults and is removed by the shim. Ordinary
terminal-launched Pi retains the shipped reference and preferences. The marker
has no authority and is harmless to an absolute Pi executable. Plain non-Tend Pi
receives neither the marker nor Tend's private skill paths.

`sessions.agentInfo` already exposes Pi's `get_commands` names and source metadata;
that is the evidence of actual registration. Registration does not prove a model
read or followed the skill. SS-05, CA-04 and WF-05 use this distribution path and
retain their separate behavioral demonstrations. Context code decides what to do
with existing workers. Guidance grants no tools and adds no SDK verb.

Addendum, 2026-09-09. The renderer now derives that registration fact rather
than leaving it to a reader of raw `sourceInfo`: `sessions/guidance-facts.ts`
reads each skill command's `location`/`sourceInfo` and names the skills whose
source lies in a private `<session>.launch-files` directory as supplied by Tend
for that process; other skills are Pi's own; no skills is reported as none
registered, never as the shipped default; a malformed answer yields no fact.
The command picker prints the one line and it refreshes with the palette after
`/reload`. The line says registration only, never that a model read or followed
the guidance. SS-05 (pairing), CA-04 (context authoring) and WF-05 (workflow
composition) each point at one copy-owned source under `examples/guidance/`
(`pairing.ts`, `authoring.ts`, `workflow.ts`), selected through the same
`pi({guidance:{source}})` path; a person who copied that directory ports the
two new files if they want them. None is mandatory, grants a tool or names a
workflow verb; `examples/guidance/guidance.test.ts` proves it.
