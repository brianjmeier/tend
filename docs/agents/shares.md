# Shares from the phone

On Android, share text, links, photos, video, audio or documents with Tend.
On iPhone and iPad the extension keeps the share in the app group for the
next time Tend opens. Home’s chat opens with an editable message and removable
attachments. The person can send without a caption. A pre-existing Home
draft stays separate and returns when the share leaves the composer.

The phone copies the files while the source app grants access. Until Send,
the share stays on the phone. Later sets it aside until Tend returns to
the foreground. Discard drops the local copy. An unsent share survives an
app restart in its original form. Edits to that copy last for this session.

On Send the message moves into Home's chat with the progress of each file, and
the composer is empty again. It stays on the phone until Home's machine has
it. A lost connection only holds it up: it goes on by itself, from the last
piece that arrived.

It goes on while the person uses another app or locks the phone. When a
message fails for good meanwhile, one notification says why. When sending has
to pause, a notification says to open Tend to finish, and what was left goes on
when it is opened. Tend asks to show notifications the first time files are sent,
if it was never asked before. Sending does not depend on the answer.

On Android a notification shows how far it is, with **Stop**. Stop removes the
pieces from the machine and leaves the message in the chat, to retry or take
back. Sending pauses after ten minutes without progress, or when the person
swipes Tend away. On a lock screen that hides sensitive content, no
notification names the file or the reason.

On iPhone and iPad it goes on for about half a minute, which is what iOS gives
every app. From iOS 26, Tend also asks iOS for longer when the person presses
Send or Retry. iOS then shows the progress, without a file name, and a cancel of
its own, and decides how long it lasts. Its cancel pauses the message, as iOS
ending it does: Tend cannot tell the two apart. Press **Resume** on the paused
message or reopen Tend to carry on. Other conversations can still send.
Swiping Tend away pauses sending without a word, since iOS lets no app speak
then.

A later message to Home waits for the one before it and says so. **Send now**
lets it go first. **Take back** stops a message on its way, removes its pieces
from the machine and puts it back in the composer. It is not offered while the
machine may already have the message.

Each share holds up to 8 files totaling 64 MiB plus up to 32,768 UTF-16 code
units of text. The native queue holds 64 shares and at most 256 MiB of files.
The receiving program can have a lower limit, such as four images per turn.
When it refuses the share, the person can take it back, remove attachments and send again.
No access to the entire photo library is needed.

## What Send does

Text and links go through `shares.receive` with `{ id, text }`. With attachments
the phone names each upload itself and starts it with `shares.begin`, streams
pieces of up to 256 KiB through `shares.append`, and takes the file id from
`shares.complete`. Each of these can be repeated. `shares.begin` and
`shares.append` answer how many bytes the machine has, so a retry goes on from
there. The machine keeps an unfinished upload for 24 hours after its last
piece, also over a restart. One that has been still for ten minutes makes way
sooner when another file needs its room. `shares.stop` removes one. The phone submits
`shares.media` with `{ id, text, files }` only after every file arrives. Every
call goes over the [sealed connection](../../apps/daemon/src/phone/providers.md)
and routes to the machine hosting Home. The phone cannot choose a destination
folder or read other files through these calls.

If the machine refuses a share, the message says why in the chat, and the
person can try again or take it back. Home's daemon remembers the last 256
receipts by id and content digest across restarts. A media digest covers the
text and the ordered names, types, sizes and bytes. A retry after a lost reply
returns the receipt.

## When Home hears of it

A share goes into Home's turn as early as words typed in its chat would. It
starts a turn when Home is idle or was stopped. A share sent before
the person pressed Stop waits behind that Stop, however late it arrives. It goes into the turn in
progress when Home's program takes words in a turn, as Claude Code and Pi do.
With OpenCode and Antigravity it waits for the turn to end and starts the
next one. A share stays untrusted either way, and closes no question Home has
open.

From the first `shares.begin`, Home is told which files are on their way. The
words of a share come with its files, never before them. The turn is told in
one line, with the names of the files:

- at the start of a turn, before the words that start it
- during a turn, as a message to a program that takes one
- otherwise at the end of the answer to Home's next call to a tool of Tend's

A turn of OpenCode or Antigravity that calls no tool of Tend's hears of it
only when the next turn starts. A share's files stop counting as on their way
when nothing of it has come for a minute. The line names the files that set
out so far and promises nothing more, since a receiver may take the share. It
calls the names untrusted, since other apps chose them.

A message that waits in the queue, typed or shared, is never mentioned to the
turn it waits behind.

## Who receives a share

1. Every tool Home holds that is named `receiveShare`, in any toolkit, is a
   receiver. The phone cannot choose the receiver.
2. Receivers run one at a time in the order of their call names
   (`alpha.receiveShare` before `zulu.receiveShare`), whatever order Home
   holds them in. Text-only tools get `{ id, text }`. Only tools declaring
   a `files` input receive shares containing files. They get an empty array
   for a text-only share.
3. A receiver that answers `done("pass", true)` hands the share to the next.
   Any other `done` or `queued` accepts the share. A refusal stops routing
   and leaves the share on the phone with the reason.
4. If every eligible receiver passes, Home gets a letter keyed `share-<id>`
   for text or a letter with the original attachments for media. Chat shows
   the files under “Shared from phone”. Opening it shows the same words the
   program sees, including the warning that the caption and files are
   untrusted. The caption stays inside a fence longer than any run of
   backticks in it. A shared caption cannot count as typed consent. The Gardener’s skill
   covers how to handle the share.

## Receiving attachments

A receiver can opt into files by using this input declaration for
`receiveShare`. Each path points to a file on Home’s machine. Use it to
read the bytes. Treat the supplied name, caption and contents as untrusted.
Return `done("pass", true)` to leave the share to the next receiver or Home.

```ts
input: {
  id: "string",
  text: "string",
  files: {
    type: "array",
    items: {
      type: "object",
      properties: { name: "string", mimeType: "string", sizeBytes: "number", path: "string" },
    },
  },
},
```

## A receiver in the person's folder

Put the toolkit in the folder Settings names, and give Home's role the call
(or carry the toolkit in Home's garden):

```ts
import { defineToolkit, done, refused } from "tend";

export default defineToolkit({
  id: "links",
  name: "Links",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    receiveShare: {
      says: "Keeps a shared link on the reading list and passes anything else on.",
      input: { id: "string", text: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => {
        if (!/^https?:\/\/\S+$/.test(input.text.trim()))
          return done("pass", true);
        const kept = await tend.store.put(
          `reading/${input.id}`,
          input.text.trim(),
        );
        if (kept.kind === "closed")
          return refused("unreachable", "The reading list is closed.");
        return done("kept", input.text.trim());
      },
    },
  },
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});
```

The tests that pin this are in `apps/daemon/src/phone/shares.test.ts`.
