ID: AFTER-220
Status: done
Landed: c078aee5d9
Type: feature
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# Tendy's voice: what leaves Tend for GitHub and Slack sounds like Tendy

**Why**

The owner, 2 Dec: "I noticed we lost the style of messaging we had on
the stations versions for prs. Both on PRs, Fixers and Reviewers
stations we had a unique tone to the way we comment on gh. Let's bring
that back and extend it to how Tendy talks on slack as well. The twist
is that is no longer tend speaking but tendy, so we need to spice it up
a bit more so it matches the character." Then, on a thread reply:
"include ("🌿 Tendy: fixed in …")", "but actually turn it to 🌱 for
obvious reasons", and "agreed, 🌱 everywhere and state in words".

Found in use: a Fixer answered seven review threads under his login in
bare prose, with nothing saying an agent wrote them. The stations wrote
a leaf that said the state, a working phrase that changed, a closing
line, and an opening on every reply chosen by code from an outcome the
Fixer had to give. On main only the progress comment and the goodbye on
a posted review survive (`toolkits/pr/progress.ts`). `pr.reply`,
`pr.close` and `pr.dismiss` add nothing; the merge notes
(`toolkits/pr/rules.ts`) and the Reviewers' fixed lines say "Tend" or
nothing; no test holds the voice; Tend has no Slack tool.

**What**

- 🌱 stands before Tendy's name everywhere. The state is said in words.
  The other leaves stay only in the sign-off.
- Tendy says "I". A finding, a number, a commit or a refusal is always
  plain. Character lives in the opening and the sign-off.
- One module owns every sentence code writes to GitHub, and a test
  holds that no toolkit writes one around it.
- A thread reply carries an outcome (fixed with its commit, left as it
  is, asked the person) and code writes its opening, naming Tendy.
- A posted review opens with a line by code from its verdict and
  commit; a finished comment and a posted review close with the goodbye.
- The merge notes and the Reviewers' fixed lines speak as Tendy.
- One skill text every Tendy holds says how to word what it writes
  itself on GitHub and on Slack: the same opening, shorter, no sign-off
  in a thread. Tried on a weak model before it ships.

**How**

Brief kept beside the worktrees, `tendy-voice-BUILD.md`, with the exact
lines. Starts once the lanes in `toolkits/pr` ahead of it are on main.
The lead reads every sentence before it lands.

**How it is proved**

Through the toolkits' fakes, invented names: each outcome of a reply
reaches the fake GitHub with its opening and the Tendy's own words
after it; a reply on a thread with no outcome is refused in words; a
review's first line follows its verdict; the same comment renders the
same words each time; a scan test finds no sentence posted to GitHub
outside the voice module. The skill text's trial: its cases, the
model, and how many passed.

- 2 Dec, 11:21 (FD-R429): ruled, inventoried and filed.
- 2 Dec, 13:40 (FD-R439): built on `brian/tendy-voice` and read three times; after two rounds with the same kind of finding the rule became exact (three literal openings dropped once; inline only for one line that starts with a letter; an empty body refused). Not landed: landing waits on the owner (FD-R445). His own Reviewers toolkit must name a reply's outcome when this build is published.
- 2 Dec, 16:00 (FD-R452): landed on main through c078aee5d9, joined with three other lanes on one green landing suite; pushed by the owner. His own reviewing toolkit copy was changed to match.
- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: c078aee5d9.
