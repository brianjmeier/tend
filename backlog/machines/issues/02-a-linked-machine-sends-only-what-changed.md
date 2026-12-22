ID: LINK-2
Status: backlog
Type: task
Created: 2026-12-22
Project: machines

# A linked machine sends only what changed, and a large answer never holds up the control lane

**Why**: Every change on a linked machine makes the other one read its whole
listing again (`tendies.listed`), whatever changed. On 22 December, on a
linked machine with 80 live Tendies:

- The listing was about 3.2 MB: settings 2.2 MB, live Tendies 0.9 MB. In 30
  seconds it was kept 9 times. The rows that changed came to 0.2 to 0.8 MB
  each time, nearly all of it live Tendies. Settings changed once, by 27 KB.
- The control lane carried about 1 to 2 MB/s for as long as that machine was
  busy: 2.4 GB in 24 minutes.
- The daemon that reads it logged its main thread blocked for 1 to 4 seconds,
  often naming the state landing.

The control lane also carries chats, calls and pings. The machine that dials
already sends an answer of `BULK_AT` (256 KB) or more over a bulk lane; the
machine that is dialed sends every answer over the lane the call came in on.
So one large answer holds up everything behind it, the answer to a ping
included. Since "Dial a linked machine again when it talks but answers no
ping", a ping unanswered for 60 seconds drops the lane, and an unfinished
answer starts again from zero. Under about 50 KB/s, one listing can then never
finish: in a simulation at 40 KB/s the link was dialed 8 times in 10 minutes
and delivered nothing.

Heavy traffic both ways is also what makes gcloud's IAP tunnel (SDK 576.0.0)
stop sending for good, and Google says that tunnel is not meant for bulk data.

**What**:

- A machine that already holds a listing is sent only what changed since the
  revision it holds. It is sent the whole listing when it holds none, or one
  the sender cannot compare with.
- A large answer from the machine that is dialed does not delay calls, chats
  or pings on the control lane.
- An older daemon on either end still works, with whole listings.

**A smaller step to weigh first**: do not drop the lane while one line is still
arriving and growing. That alone would let a slow link finish a large answer,
though calls and pings would still wait behind it.

**Also seen, to weigh here or in its own ticket**: the copy of Home goes to
each linked machine whole, up to once a minute while Home changes. It was
18.7 MB, most of it one conversation's pictures, which do not change.

**Tried and dropped on 22 December**:

- Resting between reads of a busy machine. Calls wait for the listing to be
  read (`caughtUp`, 10 seconds), so any rest delays or fails them. It broke
  two-machine tests in `compose-far.test.ts` and `tests/acceptance`.
- `Compression=yes` on ssh. Large transfers ran 1.2 to 2.9 times faster in
  four pairs, but with listings sent back to back a ping waited as long as
  before.

**Verify**:

- With a listing of several megabytes held on both ends, a change to one
  Tendy sends less than 100 KB.
- On a lane held to 40 KB/s, a first whole listing arrives, and pings and
  calls are answered while it does, with one dial.
- Each end against the last released daemon still lists every Tendy.
- `bun test apps/daemon/src/link apps/daemon/src/machines
apps/daemon/src/compose-far.test.ts tests/acceptance`.
