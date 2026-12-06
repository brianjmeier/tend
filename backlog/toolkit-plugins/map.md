# Plugins map: how a person's toolkits load, today

Read from `~/dev/tend-worktrees/frame-joined` at d6a4e8b59c (brian/frame-joined).
[read] means I read the lines cited. [infer] means I drew it from code I read but did not trace to the end.

## 1. Loading today

- The setting is `code.own`, labelled "Your folder of toolkits/ and roles/", a folder picker that defaults to "" and refuses nothing (`apps/daemon/src/settings/tend.ts:30,41-47`). [read]
- It reaches This machine only: compose lists `CODE_OWN` among `thisMachine` (`apps/daemon/src/compose.ts:407`). On a linked machine it is `chosenElsewhere`, with the words "your folder is named on the machine you sit at, and handed to <machine>" (same line). [read] Who may write it: the person in Settings. I did not check whether an agent can write a This-machine setting. [infer]
- One folder only. `ownFoldersOf` returns `[chosen]` or `[]` (`settings/tend.ts:49`). The loader takes a list in which the first entry is the shipped folder and every later one is "yours" (`registry/index.ts:88`), so it could take more than one. But the setting, `yoursOf` (`loader/yours.ts:8`, `.find`) and `ownPacked` (`machines/own.ts:36`, `const [folder]`) each use only one. [read]
- The list asked for is `[code, ...named()]` on the Mac, and `[code, handed folder]` on a linked machine (`compose.ts:252-254`). [read]
- How entries are found: `<folder>/toolkits/*` and `<folder>/roles/*`. Each child is either a `.ts` file that is not `.test.ts`, or a folder that holds `index.ts` (`registry/index.ts:72-78`). Your folder must hold at least one of `toolkits/` and `roles/`, or it is refused (`registry/index.ts:99-106`). [read]
- How code is built: `realBuild` runs `Bun.build` over all the entries of one folder, with `target: "bun"`, into `<under>/builds/<hash of the folder path>/`, then calls `import()` on each entry output (`loader/real.ts:67-92`). The build does not type-check, since Bun strips types. A type error loads as long as it bundles and runs. Type-checking is a separate `tsc` line that `saving.where` hands the agent to run (`toolkits/saving/index.ts:15,95`). [read]
- After the build, each module's `default` must be a toolkit made by `defineToolkit` or a role made by `defineRole` (`registry/index.ts:126-128`). Then the joined set is checked: id clashes, parts filling open tools, component sources, the gardener, tools that roles pick, carries and boards (`registry/index.ts:220-249`). [read]
- When it rereads: at start, then on a 1 s beat (`BEAT_MS`, `loader/index.ts:28,226-236`). Each beat fingerprints every file under the folder (`stamp`, and a `Bun.hash` when the stamp moved), skipping dotfiles and `node_modules` (`loader/index.ts:36,52-62`). Any change rebuilds everything. [read]
- When loading fails, the whole folder is refused as one unit. One bad toolkit refuses all of yours. The shipped code keeps serving: `attempt` joins yours only if the joined load passes, and otherwise records `{ kind: "refused", why }` (`loader/index.ts:133-139`). If yours was running and now fails, the last good registry keeps serving while the folder list is unchanged (`loader/index.ts:214`). [read]
- How a person sees it: `YourFolder` is `unnamed | loading | refused(why, holds, shipped) | current(notes, holds)` (`loader/yours.ts:7-15`). `saving.where` answers with `state` set to `reading`, `refused{why}` or `loaded{notes, toolkits, roles}`, plus `namesThisGarden` (files that still name Tendies or paths of this garden), `unread`, `typeCheck`, `test`, and the examples folder (`toolkits/saving/index.ts:21-25,82-97`). On a linked machine it refuses with `HANDED` (`saving/index.ts:10,84`). [read] `notes` come from the SDK pointer step, for example "tsconfig does not extend" (`loader/sdk.ts:14`). [read]

## 2. Identity and collisions

- What names a toolkit is the `id` given to `defineToolkit`, spelled as a `ToolkitId` (`packages/tend/src/toolkit.ts:153`). The folder name plays no part. The registry keys by `value.id` (`registry/index.ts:131-133`). `name` is the words a person reads, and it is required (`registry/index.ts:52`). [read]
- Everything is namespaced by the toolkit id:
  - tools are `<id>.<tool>` (`packages/tend/src/ids.ts:20`)
  - components are `<id>.<name>` (`protocol/src/ids.ts:89`)
  - published sources are `<id>.<name>` (`ids.ts:26`)
  - settings and secrets must be `<id>` or `<id>.<x>` (`tend/src/declare.ts:131,156`)
  - listeners and parts are checked once each, within the toolkit (`toolkit.ts:169-170`). [read]
- A clash with one of your own toolkits, or with one Tend ships: the whole load is refused with "<a> and <b> are both the toolkit <id>" (`registry/index.ts:132`). A clash with a toolkit the daemon provides (the MCP proxy) is refused too, with "rename the one in …" (`registry/index.ts:171`). There is no shadowing and no override. [read]
- "Toolkits each role carries here" (`roles.carry`) stores pairs `{ role, toolkit }`, and the toolkit is the **id** (`settings/tend.ts:87-93,106`). Roles name toolkits by id too, in `tools: ["greeting.greet"]` and `carries` (`tests/own/roles/welcomer.ts:5,12`). A carry naming an id that no longer exists refuses that role's load with "carries X, which no toolkit is" (`registry/index.ts:178`). For kept garden settings I did not trace whether a stale id is dropped or refused. [infer]
- So renaming the id breaks every role, every carry, every stored setting value, every component placed on a board and every `call("<id>.x")` in other toolkits. Two copies of one shared toolkit refuse your whole folder. [infer from the above]
- Toolkits depended on each other by relative path: the `project` example imported `../approval/index` and called `review-loop.start`. It was removed on 5 Dec (OWN-14), and no example in `tests/own` imports another by path now. [read]

## 3. The SDK seam

- At run time a toolkit may import only `"tend"`. The build plugin catches `/^tend(\/.*)?$/` and refuses any name it does not hold (`loader/real.ts:16,60-63`). It holds `{ tend: tendSdk }` alone (`apps/daemon/src/main.ts:195`), so `"tend/testing"` is for tests only. Every other import (`node:*`, `bun:*`, relative files, and packages under the folder's `node_modules`) is bundled or resolved by Bun in the normal way. [read for "tend", infer for the rest]
- `.tend/sdk` is a symlink at `<your folder>/.tend/sdk`, beside a `.gitignore` of `*`. If your folder has no `tsconfig.json`, Tend writes one there once: `{ extends: "./.tend/sdk/tsconfig.json", include: ["toolkits","roles"] }` (`loader/sdk.ts:10-12,45-63`). [read]
- The link points at the installed SDK tree. In a compiled app that tree is carried beside the program and checked against `TEND_SDK_AS`, a sha256 over the SDK files (`main.ts:79-80`, `apps/pack/src/index.ts:70-84,124-136,206`). If the digest is wrong, the link is removed and you get a note telling you to install Tend again (`loader/sdk.ts:24-29`). [read]
- No version is declared. Nothing in `packages/tend/src` exports a version (grep found none). The only "versions" are:
  - the SDK digest (a content hash, not ordered)
  - the app build id (`BuildId`)
  - `KIT_VERSION = 2` (`packages/kit/src/version.ts:1`), which counts kit description props, not the toolkit interface. [read]
- View code: a toolkit draws no bundled client code. `View` is data (`protocol/src/view.ts:76`), and pages are `html | markdown | scripted html` (`view.ts:218-221`). Components are declared region lists, checked against the catalogue (`registry/index.ts:205-218`). The only `Bun.build` is the loader (grep). [read]

## 4. Trust

- Your toolkit's code runs in the daemon process. It is reached by `import()` of the built output (`loader/real.ts:86`), and there is no isolate for it. The isolate in `apps/daemon/src/isolate/` runs listener source that agents write at run time through `tend.listen` (`listeners/index.ts:128-143`). It does not run toolkits. [read]
- Its powers: every tool, listener and supervisor gets `tend.world`, the full `World`: `processes`, `files`, `http`, `sockets`, `env`, `crypto`, `random` (`packages/world/src/index.ts:399-412`, `tend/src/tend.ts:80`). On top of that, its module top level runs at import, with all of Bun. [read]
- Through `tend` it can also `call` any tool, `start`/`end`/`rename` Tendies, `push`, `squash`, `mail`, `draw`, `page`, and read `roster()` and settings (`tend.ts:76-130`). [read]
- How Safety's gate judges things: `gatedOf` judges program calls and commands that agents send (`compose.ts:166-170`). It does not judge what toolkit code does with `world`. A toolkit can also declare `supervises`, which makes it a judge of other calls itself (`toolkit.ts:115`, `registry/index.ts:246`). [read]
- Plainly: installing a stranger's toolkit today gives that code everything the daemon user can do. It can run any process, read and write any file the user can (keys, other repos, Tend's state), send anything over the network, read the environment, act as every Tendy, and sit as a supervisor over gated calls. It all starts the moment the folder is next built, within about a second of the file landing. [infer from the above]

## 5. The second machine

- Packing: `ownPacked` lists the files of the one named folder (`codeFilesIn`, skipping dotfiles and `node_modules`), drops symlinks that point outside it and reports them as `left`, tars the rest with fixed owner and time, and takes the sha256 (`machines/own.ts:16-30`, `pack/src/index.ts:139`). [read]
- Handing over: the placer sends the archive over ssh as `own-<sha>.tgz`. `PLACE_OWN` checks the sha256, unpacks it into `<place>/own/<10 random chars>/`, and writes `handed` with three lines (folder, sha, original path). Older unpacked copies are removed (`machines/placer.ts:66-89,223-234`). The far daemon starts with `--own <place>/own` (`placer.ts:285`) and reads `handed` (`machines/handed.ts:15-21`). [read]
- When it is re-handed: when the far daemon is ready, when it answers with the same build (`linking.ts:236`), and on every code reload on the Mac (`compose.ts:549` → `linking.ts:286-288`). If the sha is unchanged, nothing is sent (`placer.ts:227`). [read]
- Can the two run different copies? Between a change and its hand-off, yes. If a hand-off fails, `ownHandOff` records `failed{why}` and the far side keeps its last copy (`placer.ts:249-255`). Both machines run the same Tend build: a different build is replaced (`placer.ts:131`, `otherBuild: "replaced"`). [read]
- What a plugin fetched on the Mac needs to run the same bytes there: it must sit inside the named folder as real files, not as a symlink out of it, and not under `node_modules` or a dot-folder. Then it travels with the next hand-off by itself. Dependencies kept in `node_modules` do not travel. [infer from `SKIPPED` and `inside`]

## 6. What exists that sharing could reuse

- The folder's sha256 archive and the `handed` record of folder, sha and source path (`own.ts`, `placer.ts:87`). This is the closest thing to "these bytes, from there". [read]
- The SDK digest (`sdkDigest`, `pack/src/index.ts:132`): a sha256 over the interface files, already compared at load (`loader/sdk.ts:24-29`). It could serve as "written against SDK <digest>", but it changes with any edit to `packages/tend|protocol|world/src`. [read]
- The app's updates: the Tauri updater with a minisign public key and the endpoint `http://127.0.0.1:5197/latest.json` (`native/shell/tauri.conf.json:21-28`). Downloads that fail their signature check are thrown away (`native/shell/src/updates.rs:79`). The UI states are offered, downloading, preparing, switching and kept, with rollback (`apps/app/src/updates/updates.ts:160-219`). Its shape (a signed feed, a download, a staged swap, a kept rollback) fits; the feed is local-only today. [read]
- `saving.where` already reports load state, notes and the type-check and test lines for any folder (`saving/index.ts:82-97`). It could report what was installed and from where. [read]
- Kit `*.signature.ts` / `SIGNED`: this is **not** a cryptographic signature. It is a list of `[prop, since]` pairs, so stored kit descriptions keep their meaning, with `KIT_VERSION` raised when one grows (`packages/kit/src/signature.ts:1-27`). Its "only grow at the end" rule is a model for versioning an interface, not for trust. [read]
- `tests/own/README.md`: the manual install is (1) copy `tests/own/toolkits/<x>` (and any role file) into your folder's `toolkits/` and `roles/`, (2) point Settings at the folder, (3) add the toolkit to a role, either in the role's `tools` or under "Toolkits each role carries here" (`README.md:6,19-21,95-98,156-158`). The README also states dependencies by hand: Project needs Approval and the review loop (`README.md:157`). [read]

## 7. What sharing needs that does not exist (smallest first)

- A record in the folder of where each toolkit came from (source and revision).
- A version that a toolkit declares for itself.
- A version of the `tend` interface, ordered, that a toolkit can say it was written for.
- A way to list what a toolkit needs: other toolkits by id, and roles.
- A content hash for each toolkit, so drift from the source can be seen.
- Loading that refuses one toolkit instead of the whole folder.
- A way to handle two toolkits with one id, other than refusing everything (for example, an id the installer picks).
- A fetch-and-place step that writes real files into the named folder (so they travel to the other machine), and an update step that replaces them.
- Any limit on what a toolkit's code may do: today it runs in-process with the full `World`.
- More than one named folder, if shared toolkits are meant to live apart from the person's own.

## Surprises

- One bad file refuses your whole folder, and does so within about a second of landing. A broken plugin update takes down all of a person's toolkits and roles. Tend's shipped ones stay up.
- A type error does not stop loading. A plugin built against an older SDK fails only at call time, or at import if a name it imports is missing. Exports are copied by name from the held module (`loader/real.ts:18-25`), so a missing name would import as `undefined`. [infer]
- Toolkits import each other by relative path (`../approval/index`), so a plugin's folder layout is part of its interface. Each `Bun.build` entry may bundle its own copy of a shared sibling. [infer]
- Ids are global and permanent: settings, carries, boards and call names all store the id.
- `node_modules` and dot-folders in your folder are never fingerprinted and never handed over. A plugin with npm dependencies works on the Mac and breaks on the remote machine. [infer]
- A toolkit can declare `supervises` and judge other calls itself, so a plugin can sit inside Safety's path.
- Writing to the folder on the remote machine is pointless: the next hand-off replaces it (`saving/index.ts:10`). Installs must happen on the Mac.
