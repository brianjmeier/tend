ID: PLUG-40
Status: ready-for-agent
Type: feature
Created: 2026-12-09
Project: toolkit-plugins
Blocked by: PLUG-07
Spec: [Toolkits, roles and flows](../flows-spec.md), "Your folder keeps up with Tend"

# A copy in your folder is adopted with its lock line, and updates from a source with no plugin.json

**Why**: Ruled 9 Dec (item 1): every copy from an address has a lock line. The copies in a person's folder that came from Tend's repository say where they came from only in README prose, so nothing can tell that they are behind or changed. Tend's repository holds no `plugin.json`, so today PLUG-07's update cannot read it as a source at all.

**What exists**: `plugins.lock` and its line (`packages/protocol/src/plugins.ts:11-15`): `name`, `version`, `writtenFor`, a git source (address, whole commit, a folder holding `toolkits/` and `roles/`), the toolkit and role ids, the files and their sha256. In `apps/daemon/src/plugins/index.ts`: `lineOf` fills a line from a source's `plugin.json`; `sourceRead` (119) refuses a folder with no `plugin.json` and takes every file under its `toolkits/` and `roles/` (`filesUnder`, 113); `sameName` (324) checks the manifest's name; `placedSha256` (55) hashes placed files. The Plugins toolkit's look, propose and press (`apps/daemon/src/plugins/toolkit.ts`) act only on the person's press.

**What goes**: the "copied from, last brought up to" lines in a folder's README, once its copies are adopted.

**What is added**:

- **An adoption names one plugin**: a name, the toolkit ids and role ids it holds, and the git source it came from (address, the whole commit it was last brought up to, the folder in the repository that holds its `toolkits/` and `roles/`). Example: Upkeep in a person's folder is `{ name: "upkeep", toolkits: ["upkeep"], roles: ["upkeep", "upkeep-builder", "upkeep-reviewer"], source: { address: <Tend's repository>, revision: <commit>, folder: "tests/own" } }`.
- **The line's fields**: `files` are the person's files under `toolkits/<id>/` (or `toolkits/<id>.ts`) and `roles/<id>.ts` for those ids, as `inFolder` requires; `sha256` is their hash as they stand, so a copy fixed by hand before adoption is not called changed; `version` is the revision's first 12 characters; `writtenFor` is this Tend's `SDK_INTERFACE`. A copy this Tend refuses today is refused for adoption in words ("adopt it once it loads"), so `writtenFor` is never a guess.
- **Look, propose, press**: `plugins.look` and `plugins.propose` take an adoption and draw the sheet (name, source, the files listed); the person's press writes the line. Nothing in the folder changes and the source is not fetched.
- **Refused in words**: a name or an id that already has a line, a revision that is not a whole commit, a folder outside the repository, an id with no files in the person's folder.
- **Update reads a source with no plugin.json** for a line that has none: it takes only the line's own toolkits' and roles' paths under its folder, names it by the line, and checks nothing against a manifest. A source with a `plugin.json` reads as today.

**How it is proved**: Plain `bun test`s, each under 2 s, on a scratch folder and a scratch git source with the world fakes. Adopting Upkeep writes the line with the copy's hash and leaves the files as they were; PLUG-07's check calls it unchanged; adopting it again is refused. A later commit to the source's `tests/own/toolkits/upkeep` is shown by Update's look as exactly that toolkit's changed files, and nothing of the source's other toolkits; its press replaces them and moves the line.

**Ref**: `packages/protocol/src/plugins.ts`, `apps/daemon/src/plugins/index.ts`, `apps/daemon/src/plugins/toolkit.ts`, PLUG-05, PLUG-06, PLUG-07.
