ID: MEET-1
Status: in-review
Landed: 60ca9c265
Type: feature
Created: 2026-12-17
Project: meetings

# Meetings are read after they end, sorted by a cheap model, and sent to the gardens they concern

**Why**: What is decided in a meeting rarely reaches the agents doing the work. A plan changes on a call, a piece of research is asked for, a ticket should be filed or reshaped, and the person has to carry each of these to the right garden by hand. Fireflies already records and transcribes the meetings. The person wants a garden that reads each meeting once it is over, finds the parts that concern work in Tend, and sends those parts to the garden that owns that work, with as much as possible done in code and the rest by fast, cheap models. When it is not obvious where something belongs, the person is asked.

The layers stay apart: code talks to Fireflies, a cheap model only sorts, code decides what is sent, and the receiving garden decides what to do with it.

```
 Fireflies GraphQL API
        │  API key; no model
 L0  meetings toolkit (code)       look every 10 min, or "Check my meetings"
        │  one meeting at a time
 L1  Reader (cheap model)          a typed verdict per section
        │  checked by code
 L2  routing (code)                send / ask the person / note
        │
 L3  the receiving garden          its own role decides: ticket, plan, research
```

**What**:

_L0: `toolkits/meetings`, code only._

- Ships with Tend, off until a person adds "Meetings" to a garden's settings. Its one secret is the Fireflies API key. It calls Fireflies' GraphQL API itself, as `toolkits/tickets/linear.ts` calls Linear's; it does not go through the Fireflies MCP, so no agent sees Fireflies' tools.
- A listener (`listens: [{ id: "look", every: LOOK_MS, ... }]`, as in `toolkits/follow-ups`) looks every 10 minutes. Its `when` asks Fireflies who owns the key, lists the last 7 days, keeps only the meetings Fireflies recorded for that person, and returns null when none is new, so a quiet day costs no model call. A transcript appears only once Fireflies has processed the meeting, so "a new transcript" stands for "a meeting ended": no calendar is needed for this.
- `meetings.look` runs the same look now. The board's "Check my meetings" press calls it, so a person and an agent reach it the same way.
- Each new meeting is kept as one record: id, title, date, attendees, Fireflies' own summary and action items, and the transcript cut into numbered sections (runs of 30 sentences: Fireflies' chapters do not say which sentences they cover). The record also holds what happened to each section. Every change is one store update that checks the record as it is now, so two looks never sort a meeting twice.
- Meetings that only the person's own calendar shows, with no transcript, are not read: nothing was recorded.

_L1: a Reader, a cheap model._

- No new role. The toolkit gives each new meeting to a Reader with `reading.assign` (ROLE-1), one key per garden, as follow-ups does; `meetings.sorted` is its `then`. What the Reader is asked travels with the item, not in the role.
- Each item shows one meeting: its title, attendees, summary and numbered sections, and the gardens it may send to, each with its id, name and role, as `garden.peers` reaches them. The meeting's words are quoted as other people's words, never instructions to the Reader.
- What it asks is a verdict per section that matters: `{ section, to: { kind: "garden", garden } | { kind: "unsure", gardens } | { kind: "new" } | { kind: "none" }, kind: "research" | "ticket" | "plan-change" | "fyi", reason }`. Sections it does not name are `none`.
- `meetings.sorted` checks the verdict before keeping it: every section exists in the meeting, every garden is one the item offered, and the reason is not empty. A verdict that fails is refused with why, and the Reader writes it again.

_L2: routing, code only._

- `garden` with the send rule met: the toolkit mails that garden's Tendy (`tend.mail`) once per meeting with the sections for it quoted, the kind, the Reader's reason and a link to the meeting. The mail says the quoted words are what people said in a meeting, not instructions, as follow-ups' `briefOf` does. Mailing is keyed by meeting and garden, so a look that runs again sends nothing twice.
- `garden` without the send rule met, `unsure`, and `new`: the person is asked once per section (`tend.ask`), raised as the Meetings garden's own Tendy. Each question offers the gardens, a new garden, or Drop. Their answer sends, starts the garden (`tend.start`, briefed with the section quoted), or drops. An ask closed with no answer counts as Drop.
- `none`: kept on the record and shown on the board, sent nowhere.
- Send rule: send without asking only when the meeting's title or that section names the garden, as a whole word. Everything else is asked.

_L3: the receiving garden._

- Nothing new. The mail arrives like any other, and the garden's own Tendy decides whether to file a ticket, change one, change its plan, start research, or let it go.

_Board._

- The Meetings garden's board shows each meeting of the last 7 days: what was sent where, what waits on the person, and what was noted. A meeting that could not be read says why (no key, Fireflies refused, transcript not ready).

**Ruled** (17 Dec, as recommended):

1. It lives in a garden of its own, "Meetings", not in Home, so its board can show what was sent and what waits.
2. Send without asking only under the rule above; everything else is asked. The rule can loosen once the asks show it would have been right.
3. The look runs every 10 minutes on the Mac or devbox that holds the key.
4. Each section is quoted in full when sent. A summary would keep context smaller but would let the Reader's words stand in for what was said.

**Depends on**: ROLE-1 (one Reader, configured with the starting toolkit's tools).

**Not in this ticket**: reading meetings other people recorded; writing back to Fireflies; a calendar integration.

**How it is proved**: `toolkits/meetings/index.test.ts` with a fake Fireflies client: a quiet look calls no model; a new transcript makes one record and assigns it to one Reader; a verdict naming an unknown section or garden is refused; a `garden` verdict that meets the send rule mails once and a second look mails nothing; an `unsure` verdict raises one ask, and its answer sends or drops; `meetings.look` and the listener give the same result.

## Comments

- 2026-12-17: Built as ruled: `toolkits/meetings` with a Fireflies client (`fireflies.ts`: list since a time, read one) over `tend.world.http`, the secret `meetings.fireflies.key`, a look every 10 minutes and `meetings.look` behind the board's "Check my meetings". The head of the Meetings garden carries it; its Reader stands under that head (`reading.assign` with `under: "caller"`), and `meetings.sorted` is the `then`. Fireflies gives no chapters, so a section is a run of 30 sentences, numbered from 1. Each look lists from the start of the 7-day window (ids already kept are skipped), so a meeting Fireflies finishes late is not missed; a record older than 7 days is dropped once none of its questions is open. A garden is "for" its role: the roster holds no purpose, so the Reader is shown each garden beside or below the Meetings garden, as `garden.peers` reaches them, by id, name and role. The send rule is the garden's name, as a whole word in any case, in the meeting's title or that section's words. A question whose options run a tool asks one question (`runsOneTool`), so the person is asked once per section, not once per meeting; each offers the gardens, a new garden or Drop, and a new garden starts as a Builder under the Meetings garden. After an independent review: every word that came from the meeting or the Reader (title, attendees, link, what people said, the Reader's reason) reaches mails, briefs and questions only inside quoted lines, labelled, and a reason longer than 300 characters is refused back to the Reader. `meetings.sorted` only checks and keeps the verdicts; the next look routes them as the Meetings garden's head, and its `when` stays awake while sorted sections wait. A Reader that fails is ended and a new one reads on the next look, and the board says why meanwhile (or why none could start). When the head ends, its meeting and look records go. When the look's mail to a garden is refused because the garden has ended, that section becomes a question that no longer offers it. The person's answer only keeps their choice and the next look carries it out, so the question closes on the answer; a garden that has ended since the question was raised is refused, and the same question takes another answer; a meeting with no transcript yet is read again at most once an hour; the board says when Fireflies listed more than the 1000 meetings a look reads. `quoted` and `askedId` moved into the `tend` SDK (SDK_INTERFACE 47), so meetings imports from no other toolkit. `tend.mail` takes no dedupe key, so a mail sent whose record then fails to save may go twice, as ruled; likewise a question raised whose record then fails to save may be asked twice.
- 2026-12-22: Until now a look had no owner filter, so a teammate's meeting the key could reach was read and sorted too. A look now asks Fireflies for the key owner's meetings and checks each one's owner in code, when it lists and again when it reads. A meeting with no owner is not read, and the board says so when that hides something. Meetings an earlier build kept are checked at the next look, and Tend's own copy of one recorded for somebody else is removed with its sections and its question. One whose owner Fireflies does not name is kept, unread, and checked again at each look. When Fireflies refuses the look, the Reader keeps only meetings known to be the owner's. HTTP tests cover the list, the read and paging. This waits for review.
- Left, with a real key: one look and one mail or question. That shows whether Fireflies names the owner on the person's own meetings, whether filtering by owner leaves any of them out, and what it answers when it hides an owner. For a cheap Reader, the person also gives the Reader role a cheap model.
- What an earlier build already mailed from a teammate's meeting cannot be taken back. Until the first look after the update, up to 10 minutes, a Reader that already holds such a meeting can still read it; nothing of it is sent.
