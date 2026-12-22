ID: PULL-1
Status: done
Landed: 768277589
Type: feature
Created: 2026-12-16
Project: pull-requests

# Follow-ups from an approval are filed in Linear, linked, and the person is asked whether to start them

**Why**: A reviewer approved with a condition in the approving review's body asking for a follow-up ticket to be filed and linked before merging, and a later commented review asked for a second one. `pr.owes` never saw the approval's words, the stock Fixer drops follow-ups, and the example toolkit in `tests/own/toolkits/follow-ups` filed nothing in Linear and started a Builder by itself, so an agent filed both tickets from prose. The ruling: follow-ups from an approval are filed automatically, the person is asked whether each should be started, and as much as possible is done in code.

**What**:

- While a person's approval stands, `pr.owes` answers as follow-ups what people with a say in the repository left on the pull request, at any head: an approval's own words (`approval:<id>`), review comments, conversation comments and unresolved threads; a bot's review counts only at the head. A merged pull request whose approval stood still answers them. An unapproved pull request owes what it owed before.
- `toolkits/follow-ups` ships with Tend, off until a person adds "Follow-ups" to the Fixer in a garden's settings. All of a pull request's follow-ups live under one record for that pull request: its sources, the ones it handled, and the tickets filed from it. Every change to it is one store update that checks the record as it is now. Whoever tends the pull request moves it forward, in any garden: it starts one Scribe for the garden to write their tickets, files each ticket once in Linear as a follow-up of the pull request's ticket, replies once on the pull request naming them and their sources, comments once on the pull request's ticket for its closing note, then asks the person "Start now" or "Later" for each. The question is raised as the garden's own Tendy, so a Fixer ending closes none, and raising it again while it is open answers the open one. Start now starts one Builder in that garden on that ticket, once, briefed with the ticket quoted as someone else's words. Only the person's answer starts or sets one aside; a question closed with no answer counts as Later, and one whose garden ended is asked again in the garden it stood in.
- When nobody tends a pull request any more, a Fixer of its garden carries it on, and the Tendy whose end left it untended finishes it from Follow-ups' ended hook: it files, replies, notes and asks; if that fails, Tend runs the hook again.
- At most 20 tickets are filed from one pull request, across every garden that tends it; the rest wait on the board. A look posts at most one reply and one note per pull request, each marked with what it names, and checks Tend's own comments for those marks before posting again. Linear is sent a version 4 id made from the workspace and the filing's key, so a create whose answer was lost is found, not filed twice. The pull request's ticket is the first of its branch's, title's and description's that Linear knows.
- A source is settled once each of its tickets is answered. On a closed pull request what cannot be filed is dropped without settling it, so a reopen that names a ticket files it; on a merged one it is settled. The record is deleted once the pull request is closed or merged, nothing is left to answer, and nobody tends it; a reopen reads the sources Tend already replied about from its own reply.
- A pull request GitHub does not show holds up no other; the board says why it waits.
- A pull request whose branch, title and description name no ticket files nothing; the board shows why.
- The Scribe is a role of its own (`roles/scribe`, no program tools): `follow-ups.next` shows it the next source's words through the same renderer `pr.unread` uses, and `follow-ups.write` keeps zero or more tickets for it.
- `tickets.file` takes `as`, a flake in a team or a follow-up of a ticket, and files a follow-up in that ticket's team. A toolkit's own code, its listener or its ended hook, may comment on a ticket by its identifier; `tickets.comments` reads a ticket's comments.

**How it is proved**: `toolkits/follow-ups/index.test.ts`, `toolkits/pr/owes.test.ts`, `toolkits/tickets/filings.test.ts`, `toolkits/tickets/word.test.ts`.

## Comments

- 2026-12-17: Follow-up state is one record per pull request; whoever tends it moves it, one mover at a time by a claim in that record. The question is raised in the garden's name (`gardenTrouble`, `asksOpen`, SDK_INTERFACE 46), and only the person's answer starts a Builder. The ended hook tries once inside a time budget and says on the board why a pull request waits. The example toolkit and its README section are gone. Off until a person adds Follow-ups to the Fixer in a garden's settings.
- 2026-12-17: The Scribe role was folded into the Reader by ROLE-1: follow-ups assigns each source through `reading.assign`, and `follow-ups.written` keeps the tickets.
- 2026-12-22: Checked against main and closed. Later changes moved some of What:
  - Only pull requests Tend's own login wrote are read, never drafts, and only while `pr.followUpsOnceApproved` is on, which is the default (#60).
  - The garden's one Reader reads the sources, not a Scribe (#61). `findingWords` in `toolkits/github/facts.ts` renders them; `pr.unread` is gone.
  - A merged pull request is read for a day after its merge, so its record is kept that long (#115).
  - When a Tendy's end leaves a pull request untended and the ended hook cannot finish it, the board says it waits for a Fixer, and the next Fixer carries it on. Tend runs the hook again only when it could not hand the records to the garden above.
  - `tickets.comments` answers the latest 100 comments the API key's own user wrote.
