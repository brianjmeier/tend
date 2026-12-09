ID: PLUG-42
Status: ready-for-agent
Type: feature
Created: 2026-12-09
Project: toolkit-plugins
Blocked by: PLUG-40, PLUG-41
Spec: [Toolkits, roles and flows](../flows-spec.md), "Your folder keeps up with Tend"

# A copy from Tend's repository says when it is behind, in one quiet line

**Why**: Ruled 9 Dec (items 2 and 3): a toolkit that is only behind shows, "with a smaller msg, dont oversell it"; a refused one offers Update when its source is newer and the copy unchanged. Whether a copy is behind is known without the network only for copies from Tend's own repository; other addresses are looked at when the person asks for an update.

**What exists**: a compiled build knows its commit (`builtFromOf`, `apps/daemon/src/itself.ts:42`); a build run from source does not. `apps/pack` builds the app. A lock line names its source, toolkits, roles and the hash of its files (PLUG-05, PLUG-40). Update's look shows what changed and its press replaces (PLUG-07).

**What is added**:

- **The build packs two tables.** For every toolkit and role path in Tend's repository (`toolkits/<id>`, `roles/<id>.ts`, `tests/own/toolkits/<id>`, `tests/own/roles/<id>.ts`), the sha256 of its files, hashed the way `placedSha256` hashes placed files. And the commit ids on the build's first-parent history.
- **Tend's own repository is one address** the build carries; a lock address matches it after dropping a trailing `.git` and the difference between its https and ssh spellings.
- **A line is behind** when its address is Tend's, its revision is on the packed history, its copy is unchanged (`placedSha256` equals the line's `sha256`), and the packed hash of any of its toolkits' or roles' paths, under its folder, differs from the copy's. A revision not on the history (the folder is ahead of the app) or a build that does not know its commit says nothing. A line from any other address is never called behind until the person asks for its update.
- **Its row in Settings** says so in one short line, with Update and Ask Home. It is not a Needs you item and does not notify. Update opens PLUG-07's update sheet, and the person's press there replaces the files.
- **A refused toolkit that is behind** also gets Update on its Needs you item (PLUG-41), opening the same sheet.
- **Ask Home on a behind row** says the toolkit, its revision and the build's commit. Home reads what changed in its turn through `plugins.look`'s update, which the person sees.

**How it is proved**: Plain `bun test`s, each under 2 s, with packed tables made in the test: a copy whose path's hash moved gives one behind line with Update; one whose hash did not move gives none; a revision not on the history gives none; a build from source gives none; another address gives none; a refused and behind copy's Needs you item shows Update.

**Ref**: `apps/daemon/src/itself.ts`, `apps/pack/`, `apps/daemon/src/plugins/index.ts` (`placedSha256`), `packages/view/src/your-folder.ts`, PLUG-07, PLUG-40, PLUG-41.
