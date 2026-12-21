ID: SAFE-1
Status: needs-decision
Type: feature
Created: 2026-12-21
Project: safety

# A command kept as a setting passes Safety when it runs

**Why**: Safety judges the calls a Tendy makes. Some settings hold a command
or code that Tend runs later by itself: the tunnel script
(`toolkits/tunnels/index.ts`, "it names the script run on this Mac"), the
program and the seed command for databases (`toolkits/databases/index.ts`),
and the folder of code Tend loads. When one of these runs, nothing judges
it: the tunnel script goes straight to the machine's processes.

So a Tendy that Safety would stop from running a command can still propose
that command as a setting. Once the person saves the proposal, the command
runs every time from then on, with no review. A Tendy steered by text it
read, such as a web page or a tool's output, is the case that matters. It
can happen on any device.

A review on 21 December found this while asking a different question (may
a paired phone save a critical proposal). The person agreed it is real.

**Added alongside this ticket**:

- A critical setting now declares whether Tend runs its value later, as
  `runs: "later"` or `runs: "never"` beside the reason it is critical
  (`packages/tend/src/declare.ts`). Marked "later": the tunnel script, the
  Supabase program and the seed command, the command that starts each dev
  server, the browser binary's path, Programs, the folder of code Tend
  loads, and the listeners run as each Builder.
- A Save whose set holds a critical setting asks first on every device and
  shows each critical row's reason. For a setting marked "later" it also
  says that Tend runs it later and Safety does not review it when it runs.

That makes the person look. It does not judge the command.

**Proposed, not ruled**:

- When Tend runs the value of a setting marked "later", Safety judges it
  first, the way it judges a Tendy's call, with the setting and the garden
  it came from as what is being asked.
- With Safety letting every call through, it runs unjudged, as a Tendy's
  call does.
- A command the reviewer refuses does not run, and the person is told which
  setting holds it and why it was refused.

**To decide**:

- Whether judging happens at each run or once when the value is saved, and
  again only when it changes.
- What a refusal does to the work that needed the command: a tunnel that
  does not open, a database that is not seeded.
- Whether code Tend loads from a folder is in scope, or only commands.

**Done when**: a command kept as a setting, saved while Safety reviews each
call, is judged before it first runs; one the reviewer refuses does not
run, in words that name the setting; the tests show both for the tunnel
script and the seed command.
