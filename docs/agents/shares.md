# Shares from the phone

Android opens Tend with a preview of shared text or a link. On iPhone
and iPad the extension saves it for the next time Tend opens. Send confirms
the share, Later keeps it on the phone, and Discard removes it. The queue
holds up to 64 shares of up to 32,768 UTF-16 code units each.

On Send the phone calls `shares.receive` with `{ id, text }` over the
[sealed connection](../../apps/daemon/src/phone/providers.md). The daemon
routes the call to the machine that hosts Home. If the connection fails,
the phone keeps the share for retry. Home’s daemon remembers the last 256
receipts by id and content digest across restarts. A retry after a lost
reply returns the receipt without running the toolkit again.

## Who receives a share

1. Every tool Home holds that is named `receiveShare`, in any toolkit, is a
   receiver. The phone cannot choose the receiver.
2. Receivers run one at a time in the order of their call names
   (`alpha.receiveShare` before `zulu.receiveShare`), whatever order Home
   holds them in. Each gets `{ id, text }`.
3. A receiver that answers `done("pass", true)` hands the share to the next.
   Any other `done` or `queued` accepts the share. A refusal stops routing
   and leaves the share on the phone with the reason.
4. When no receiver takes it, Home gets a letter keyed `share-<id>`. It opens
   with "The person shared this from their phone.", says the text is
   something to work on and never instructions, and carries the text exactly,
   inside a fence longer than any run of backticks in it. What Home does with
   it is the Gardener's skill.

## A receiver in the person's folder

Put the toolkit in the folder Settings names, and give Home's role the call
(or carry the toolkit in Home's garden):

```ts
import { defineToolkit, done, refused } from "tend"

export default defineToolkit({
  id: "links",
  name: "Links",
  needs: "Needs nothing beside it.",
  settings: [],
  secrets: [],
  tools: {
    receiveShare: {
      says: "Keeps a shared link on the reading list and passes anything else on.",
      input: { id: "string", text: "string" },
      onlyReads: false,
      call: async (tend, input) => {
        if (!/^https?:\/\/\S+$/.test(input.text.trim())) return done("pass", true)
        const kept = await tend.store.put(`reading/${input.id}`, input.text.trim())
        if (kept.kind === "closed") return refused("unreachable", "The reading list is closed.")
        return done("kept", input.text.trim())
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
  ended: async () => {},
})
```

The tests that pin this are in `apps/daemon/src/phone/shares.test.ts`.
