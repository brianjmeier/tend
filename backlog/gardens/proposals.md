# Two proposals for you to read: the Lead and the prompts, and carrying what a Tendy knows

Written 18 November 2026 from what you asked that day. Nothing here
is built. The tasks that follow from both are in `status.md`,
"Step 5".

**Answered the same day: you agreed with every lean below.** A Lead
never speaks first; one Lead, on Home; your own setup's skills are
not in the pass; forking is ruled in; you get a "Fork" press; a long
fork is shown with its size.

## 1. A Lead is your front end

Your words: the Lead "should be like a front end for your agents and
not really an orchestrator", "in charge of handling my attention
span", "not supposed to overtake my decisions", so that "I don't lose
track of anything and I'm always doing something".

You said the same on 21 October ("an inbox manager, an attention
manager. Way simpler"), and the gardens model already rules that a
garden's Tendy "never orchestrates. It surfaces information". The
rebuild does not follow that yet: Home's Tendy is still told "for
each piece of work the person wants done, start a Tendy, naming the
role".

**What a Lead is.** The Tendy you talk to about a garden. It tells
you what waits on you, what runs without you and what finished, and
it keeps what you said you would do next. It answers from facts Tend
keeps as data. It never starts, stops, routes or ranks work on its
own, never presses with your hand, and never reads another Tendy's
conversation.

**What wakes it.** Only you. No notice, no listener, no mail from
other Tendies. One turn per message of yours. Today's Lead is woken
by every change it watches; on 21 October that pattern was $88 of
notice mail in a day.

**What needs no model at all.** The list of what waits on you, in
order, with since when and what it holds up. That is a region on
Home's board filled by code, which costs nothing and is current when
no Tendy runs. The Lead is for the part a list cannot do: answering
"what was I doing", "what is next", "what did I leave half done".

**What it may do on your word.** Pass your words to the Tendy you
name, quoted as yours. Write down what you are on now, what is next
and what you set aside. Nothing else.

**What Tend does not keep yet, and a Lead needs:**

| Fact | Today |
|---|---|
| What waits on you, since when | Kept |
| What an ask is about (the thing on the board it points at) | Not kept; the old tree had it |
| Since when a Tendy has been working or idle | Not kept |
| Whether you have seen a finished result | Not kept, and the board does not show results |
| What you are on now, what is next, what you set aside | Only words in a conversation |
| A role in trouble | Declared, always empty |

**Where it stands.** My lean: the Lead is a role like any other. It
is Home's own Tendy by default, and you can start one in any garden
that is big enough to want one. It replaces today's Gardener role.

**What I build on if you say nothing:** all of the above, with "what
you are on now" kept on the Lead's own board as three short lists
(now, next, set aside) that the Lead writes when you say so.

**Yours to settle:**

1. Should a Lead ever speak first: for example once, when something
   has waited on you for longer than a time you choose? My lean is
   no: the board shows it, and a Lead that speaks first is a Lead
   woken by changes.
2. One Lead on Home, or one per project garden as well? My lean:
   Home only until a garden asks for one.

## 2. Every prompt, by the same rules

Your words: "all simple, minimal, as few as possible, and I want to
be able to read them, so they should be kept short unless I tell you
otherwise".

**How much there is today** (words Tend writes; a program's own
prompt is not ours to shorten):

| Tendy | In every request | Read when needed |
|---|---|---|
| Builder | 84 + its brief + 1,510 of tool descriptions | 557 in three skills |
| Fixer | 84 + its brief + 1,050 | 472 in two skills |
| Reviewer | 84 + its brief + 347 | 183 |
| Home's Tendy | 84 + 287 | 156 |
| Safety's reviewer | 84 + 240 + 36 | none |

The old Lead's skill alone is about 2,100 words, so the rebuild
starts small. What is wrong is repetition and promises nothing
keeps.

**The rules I would hold every prompt to:**

1. Each fact is said once, where it belongs. What a tool does is in
   the tool's description; a skill says when to use it.
2. A brief is sent once. Today it is sent twice.
3. No prompt names a tool the Tendy cannot call. Today three are
   named that do not exist.
4. No prompt tells an agent who gets work. Code decides.
5. Every outcome a prompt asks for is read by code, or it is not
   asked for. The Fixer is told to leave two outcomes nothing reads.
6. No "never" where code already refuses the act.
7. A skill fits on one screen, about 150 words. Longer only on your
   word.

**Order of the pass:**

1. The defects, which need no judgement: the brief sent twice, the
   three missing tools, the skill kept as two copies, the outcomes
   nothing reads, Safety's rules repeated in every check.
2. The Lead (part 1).
3. Each role's skills down to one screen, and each tool's
   description as the one place the tool is explained.
4. A page in the app that shows, for any role, exactly the words its
   Tendy is handed, so you can read them without opening code.

**Yours to settle:** the skills and briefs outside this repository
(your own setup's) are not in this pass. Say if they should be.

## 3. Carrying what a Tendy knows forward

Your words: forking the reviewer into the security reviewer is "a
pattern that we should embrace and encourage on Tend natively and by
default"; a Builder that turns into the Fixer "reuses the context";
and a project's lead should be forked "into the builder of that task
instead of telling the leader to spawn a new agent and passing it
all the context".

**The idea.** What a Tendy has read and understood is worth more
than any brief written from it. When new work needs mostly that
understanding, the work begins from that Tendy, not from a summary
of it. Starting from nothing is the exception, kept for when not
sharing the first one's conclusions is the point.

**Three questions decide every case:**

1. Does the new work need mostly what this Tendy already read?
2. Must this Tendy carry on with something else meanwhile?
3. Is a judgement that does not share its conclusions the point?

| Answers | What happens | Examples |
|---|---|---|
| Yes, no, no | The same Tendy takes a new role | Builder to Fixer (built) |
| Yes, yes, no | A fork: a new Tendy that starts on a copy of the conversation | Reviewer to security reviewer; a project's Lead to a task's Builder; Home's Tendy to any work it talked through with you |
| No to the first, or yes to the third | A new Tendy with only a brief | A Builder's own Reviewer; Safety's reviewer, which is never a fork |

**By default** would mean: when a Tendy starts another, it starts as
a fork of itself unless the role's code says the new work must be
independent. Independence is declared in code (the Reviewer's start,
Safety), never left for an agent to remember.

**What exists.** Both program adapters in the rebuild can already
start a fork. The daemon never asks them to. The smallest primitive
is one more input on the call that starts a Tendy.

**What a fork must settle, which a brief-only start does not:**

- It runs on its starter's model and account, not its role's.
- Its first words must say "you are a copy; your job is now this",
  or it carries on with its starter's job (the old tree's pull
  request found this).
- Its folder: a worktree of its own on its starter's branch, never
  the starter's folder, because push and clean-up are kept per
  Tendy.
- What you said to its starter still counts as said to it, for
  Safety.

**What is not cheap yet.** A fork is only cheaper if its first
request repeats its starter's exactly. In the rebuild four things
differ today: a tool-server name made new at every launch, a skill
folder per run, the brief inside the system prompt, and the folder.
The first two also make every resume and every change of role more
expensive than it need be, so they are worth fixing whether or not
forks land.

**What only a real program can show:** whether the fork answers from
its starter's conversation when it works in another folder, and how
much of its first request is served from cache. I prove what code
can prove with the stand-in program first.

**What I build on if you say nothing:** the table above, forks by
default from a Tendy's own start, and the old pull request left as
it is on its own branch (its idea is carried over, not its code).

**Yours to settle:**

1. The decided model says "forking a Tendy mid-conversation is a
   later idea". Your words of 18 November reverse that; I record it
   as ruled unless you say otherwise.
2. Should you have a "Fork" press on a Tendy's row, beside Rename
   and Start over? My lean: yes, it is your door to the same thing.
3. A long-lived Tendy's conversation is large, and a fork pays for
   all of it on every turn. Should a fork be refused, or only
   warned about, past a size you choose? My lean: neither at first;
   show the size where the fork is started.
