ID: SAFE-1
Status: in-review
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

**Ruled on 22 December**:

- Safety judges a value once, before its first run, and again only when it
  changes. It is not judged at Save or at every run.
- A refusal stops the tunnel, database, server or browser that needed it and
  names the setting. A database is refused whole.
- Commands only: not the folder of code Tend loads, Programs or the listeners
  run as each Builder.

**What**:

- Five settings are judged: `tunnels.script`, `databases.cli`, the seed in
  `databases.checkout`, `servers.command` and `browsers.cli`. A value Tend
  ships is not judged. With Safety letting every call through, the command
  runs unjudged and nothing is kept.
- The verdict belongs to the setting, the garden the value was set in and the
  exact value. It survives a restart, on the machine that made it
  (`apps/daemon/src/gate/index.ts`, `packages/tend/src/kept-command.ts`).
- The shared rules and the person's decisions speak at every run, for the
  Tendy and the folder of that run. Only what a reviewer or the person
  answered is kept, so a rule added later refuses an allowed value, and a
  rule taken away takes its refusal with it. "Allow this value" lifts a
  refusal by a rule, but not one by an "Always refuse" rule, or by rules that
  cannot be read. "Refuse" ends once the setting holds another value.
- The reviewer judges what the rules leave open. The reviewer is told that
  this is a command kept in a setting, which one, the garden, the exact words
  and the folder it runs in. It sees a script's path, not its contents.
- A refusal asks the person once, with "Allow this value" or "Refuse". A
  Tendy that asks again gets no second reviewer. The question closes by
  itself when the setting holds another value. Only the Tendy refused first
  is told the answer; the others are told to try again later.
- Work no Tendy asked for (a listener, an ended hook, another toolkit, a
  board) runs only a value a rule allows or Safety already allowed. It wakes
  no reviewer and raises no ask. The watch over open tunnels waits quietly
  while the script is only unreviewed.
- A tunnel is closed with the script the setting holds now if that may run,
  and otherwise with the script that opened it, unless Safety refused that
  one. A Tendy that closes a tunnel itself waits for the review its call
  asked for. After its Tendy ends, the tunnel is watched and closed by the
  Safety of the garden that Tendy stood in.
- A database, server or browser does not start again on a command its
  setting no longer holds, unless Safety allowed that command. The Tendy is
  told to give it back and ask again. Every lease a Tendy holds is checked
  before a call that would run its command.
- The critical row of these five says that Safety reviews it before it first
  runs, in a garden that reviews each call (`runs: "reviewed"`, SDK 72).
  Where the same proposal changes Safety or Fallbacks, a proposed row says
  nothing of a review. A toolkit of the person's can use the
  same through `tend.keptCommand`.
- The card shows the whole value of every critical setting before Save. Only
  the question Save asks cuts a value over 120 characters, and it says how
  long the value is.

**Done when**: a command kept as a setting, saved while Safety reviews each
call, is judged before it first runs; one the reviewer refuses does not
run, in words that name the setting; the tests show both for the tunnel
script and the seed command.

**Known limits**:

- Leasehold runs a lease's saved command by itself in three cases: when a
  ready database is given back, when it stops an idle one, and when its
  worker restarts while a lease is queued or being built.
- A tunnel opened before this change has no record of its script, so closing
  it counts the setting's script of that moment as the one that opened it.
- Tend keeps no record of who last changed a setting, so neither the reviewer
  nor the ask can name them.
- The person's own press on a board runs a kept command without a review, as
  the gate does today for any judged call.

**Left**: one try on a real machine with a real tunnel script, a seeded
Supabase, a dev server and a signed-in reviewer.
