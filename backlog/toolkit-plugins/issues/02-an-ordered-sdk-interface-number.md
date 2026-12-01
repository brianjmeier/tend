ID: PLUG-02
Status: in-review
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: the first install being tested, and Brian's word (FD-R38)
Spec: [Sharing toolkits as plugins](../plan.md)

# The SDK has an ordered interface number a toolkit can name

**Why**: A toolkit written for another version of the SDK loads and fails when it is called. P1.

**What**: One number raised only when the interface changes in a way a toolkit can notice. A toolkit may say which it was written for; one written for a newer number is refused in words at load.

**How it is proved**: A toolkit naming a newer number is refused by name and the rest serve.

**Ref**: `KIT_VERSION` is the precedent; `backlog/toolkit-plugins/map.md`.

## Comments

2026-11-28: built on `brian/night-plug`. `SDK_INTERFACE` (1) in `packages/tend/src/version.ts`, exported by the SDK; an entry says what it was written for as `export const writtenFor = 1` beside its default export; one written for a newer number, or naming something that is no whole number from 1, is refused by name and the rest serve (`apps/daemon/src/registry/index.ts`). No check yet forces the number up when the interface changes.
2026-11-28: review fix: a person's own toolkits make no claim; a plugin states the number once, in `plugin.json`, and its line in `plugins.lock` carries it, copied at install. `writtenForWords` in `packages/protocol/src/plugins.ts` answers "written for N, this Tend has M"; at load the registry reads `plugins.lock` through `pluginsLockOf` and refuses by name the entries of a line written for a newer number, and the rest serve. A malformed lock is said in words and refuses nothing else. The `export const writtenFor` check and its README line are gone.
2026-11-28: review fix: the SDK's exports are pinned in `packages/tend/src/sdk.signature.ts` beside `SDK_INTERFACE`, checked by the kit's `signatureProblems` (now told which number it guards); adding an export without raising the number, or taking one away, fails in words that say what to do. Type-only exports are not seen by this check.
2026-12-01: ruled on AFTER-189: `SDK_INTERFACE` counts runtime exports only, as `version.ts` and `version.test.ts` hold. A new required field on `defineToolkit` (`skills`) leaves it as it is: the refusal words carry the field instead ("skills must be a list of the skills every Tendy that carries this toolkit holds, each { name, description, body }: [] when the toolkit gives none"), naming the toolkit. The lane's one new export, `tend.place`, was taken out again (the flow is proposed and the person keeps it), so the number stays 6.
