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

Each share holds up to 8 files totaling 64 MiB plus up to 32,768 UTF-16 code
units of text. The native queue holds 64 shares and at most 256 MiB of files.
The receiving program can have a lower limit, such as four images per turn.
When it refuses the share, the person can remove attachments and send again.
No access to the entire photo library is needed.

## What Send does

Text and links go through `shares.receive` with `{ id, text }`. With attachments
the phone starts each file with `shares.begin`, streams pieces of up to
256 KiB through `shares.append`, and takes the file id from `shares.complete`.
It submits `shares.media` with `{ id, text, files }` only after every file
arrives. Every call goes over the [sealed connection](../../apps/daemon/src/phone/providers.md)
and routes to the machine hosting Home. The phone cannot choose a destination
folder or read other files through these calls.

If delivery fails, the phone keeps the share for retry. Home’s daemon remembers
the last 256 receipts by id and content digest across restarts. A media digest
covers the text and the ordered names, types, sizes and bytes. A retry after a
lost reply returns the receipt even if the files have new upload ids. Unsent
duplicates expire with the daemon’s other unused uploads.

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
