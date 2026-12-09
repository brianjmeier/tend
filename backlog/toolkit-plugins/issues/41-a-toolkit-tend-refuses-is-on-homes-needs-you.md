ID: PLUG-41
Status: ready-for-agent
Type: feature
Created: 2026-12-09
Project: toolkit-plugins
Spec: [Toolkits, roles and flows](../flows-spec.md), "Your folder keeps up with Tend"

# A toolkit Tend refuses is on Home's Needs you, with Ask Home

**Why**: 9 Dec, the folder's four toolkits lacked the newly required `words`, and Tend refused all of them at load. The refusals were listed in Settings under the folder and nobody was told. Ruled (items 2 and 5): a refused toolkit is one item on Home's Needs you in the SDK's words, Ask Home is on every row, and Home is the agent who explains and decides with the person.

**What exists**:
- The registry refuses one toolkit or role at a time (PLUG-01), in the SDK's words for a missing field (AFTER-189) or a `writtenFor` newer than `SDK_INTERFACE` (`lockedIn`, `apps/daemon/src/registry/index.ts:190`). The person's folder's state carries them (`apps/daemon/src/loader/index.ts:171-173,203`, `loader/yours.ts`); Settings draws them (`packages/view/src/your-folder.ts`); `saving.where` hands them to a Tendy.
- Home's Needs you is the `garden.asks` source. Code raises an item there only through `Asks.stateAs(tendy, key, stated | null, by)` (`apps/daemon/src/asks/index.ts:147`), and `RaisedAs` / `AskedBy` (`packages/protocol/src/ask.ts:66-74`) have no kind for a refused toolkit.

**What goes**: nothing. Settings keeps its list.

**What is added**:

- **A new raised kind, `folder`**, with its own `InName` handler. For each refusal of the person's own folder (the `own` folder's state, never Tend's shipped toolkits) the loader states one item on Home, keyed by the entry's path: its name and the refusal's words. A load that serves the entry states `null` for its key and the item goes.
- **Its one option here is Ask Home** (Update joins it in PLUG-42). Answering it puts one line in Home's conversation as the person's, the same line the press showed: the toolkit or role, the refusal's words, and where it came from (its lock line's source and revision, or "your own"). Nothing is added unseen. Home's turn takes it from there.
- **Settings' refused rows** under the folder get the same Ask Home press.

**How it is proved**: Plain `bun test`s, each under 2 s, on a scratch daemon and folder: one toolkit missing a required field and one that serves give one Needs you item with the SDK's words, and the second toolkit serves; Ask Home, on the item or on the Settings row, puts that line in Home's conversation; fixing the file and loading again removes the item; a shipped toolkit's refusal raises nothing here.

**Ref**: `apps/daemon/src/asks/index.ts`, `packages/protocol/src/ask.ts`, `apps/daemon/src/loader/`, `packages/view/src/your-folder.ts`, PLUG-01. PLUG-21's further refusals in words reach the same item.
