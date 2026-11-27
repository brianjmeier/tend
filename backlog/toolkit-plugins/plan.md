# Sharing toolkits as plugins

Asked by Brian on 27 November 2026: "plan (for after the install) a way
to share toolkits as plugins". Nothing here is built, and nothing here
starts before the redesign is installed and he says so. The facts this
plan rests on are in [map.md](map.md), read from the code at
`d6a4e8b59c`, each with file and line.

## Why

Sharing a toolkit today is copying a folder by hand. The Reviewers
toolkit reached his folder that way on 27 November: copied out of
`tests/own/toolkits/reviewers`, with a sentence in a README saying which
commit it came from. Nothing records the source, nothing notices when
the source moves, and nothing says whether the copy was changed since.
Somebody else who wanted it would have to be told which files to take.

## What is true today, and shapes everything

1. **A person names one folder.** Tend loads its `toolkits/` and
   `roles/` beside its own. That folder, as real files, is what is
   packed, checked by its sha256 and handed to the other machine. A
   symlink out of it, a dot-folder or `node_modules` does not travel.
2. **A toolkit is its `id`**, not its folder's name. Settings, what a
   role carries, components on boards and every tool call store that id.
   Two toolkits with one id refuse the person's whole folder.
3. **The folder loads as one unit.** One file that fails to build
   refuses every toolkit and role the person owns, about a second after
   it lands. Tend's own keep serving.
4. **Nothing is type-checked at load.** A toolkit written for another
   version of the SDK loads and fails when it is called.
5. **A toolkit's code runs inside the daemon with everything the person
   can do**: files, processes, the network, every tool, and it may
   declare itself a supervisor and judge other calls. Safety judges what
   a Tendy's program calls, not what a toolkit's own code does.
6. **Toolkits import their siblings by path** (`../approval/index`), so
   several toolkits and roles can only be shared together, laid out as
   they were written.
7. **No toolkit states a version of itself or of the SDK it was written
   for.**

## The shape

**A plugin is a folder laid out like a person's own**: `toolkits/…`,
`roles/…`, and one `plugin.json` that says its name, its version, the
SDK interface it was written for, and the ids it holds. It lives
wherever folders live: a git repository, or a folder inside one. The
examples in `tests/own/` become the first one.

**Installing copies its files into the person's one named folder** and
writes a line in a lock file at that folder's root: where it came from,
which revision, and a hash of what was placed. Because the files are
real files in the named folder, they reach the other machine through the
hand-off that exists, with nothing new.

**Updating fetches the source again**, shows what changed, and replaces
the files on the person's press. A copy whose hash no longer matches its
lock line was changed by hand: the update says so and asks, it never
overwrites silently.

**Removing deletes the files and the lock line**, after saying which
gardens' roles carry the ids that are about to go.

What this deliberately leaves out at first: a catalogue to browse,
automatic updates, npm dependencies (they do not travel to the other
machine, so a plugin that needs them is refused with words), a sandbox.

## What Tend must gain first

Each is small, generic, and worth having without plugins. Smallest
first.

- **P0. A folder refuses one toolkit, not all of them.** Each toolkit
  and role builds and loads alone; one that fails is named with its
  reason and the rest serve. Without this, one bad update takes down
  everything a person owns.
- **P1. The SDK has an ordered interface number**, raised only when the
  interface changes in a way a toolkit can notice, by the same "only
  grows at the end" discipline the kit's `KIT_VERSION` follows. A
  toolkit may say which number it was written for. Tend refuses one
  written for a newer number, in words, at load and at install.
- **P2. An id that arrives twice refuses the newcomer**, naming both,
  instead of refusing the folder.
- **P3. `saving.where` says, per toolkit, where it came from and whether
  it still matches**, read from the lock file. The agent that saved a
  toolkit, and the person in Settings, see the same words.

## Then the plugin itself

- **PL-1. The manifest and the lock.** `plugin.json` in a source;
  `plugins.lock` in the person's folder. Required fields and unions:
  a source is a git address at a revision, or a folder on this machine.
  The copy made by hand on 27 November gets its lock line written, so
  the first real plugin is one already in use.
- **PL-2. Install, on the machine the person sits at.** In Settings ›
  This machine, under the folder's own line: a place to give a git
  address or pick a folder. Before anything is written the person is
  shown the plugin's name and version, every file it will place, the ids
  it brings, what of theirs already has one of those ids, and one plain
  sentence: this code runs with everything you can do. One press places
  the files and writes the lock. Git is run through the process port the
  daemon already has.
- **PL-3. Update and remove**, as described under The shape.
- **PL-4. Publish.** The `saving` flow that turns a way of working into
  a toolkit can end one step later: write a `plugin.json` beside it, so
  what a person saved is ready to hand to someone else. The examples
  folder gets one too.

## Rulings needed before any of it is built

1. **What carries a plugin.** A git address at a revision (my lean: it
   is where his toolkits already live, and a revision is an exact
   version for free), an archive file with its sha256 (works without
   git, and Tend already packs and checks such an archive), or an npm
   package (most familiar, but its dependencies do not reach the other
   machine).
2. **Where it lands.** Into the one named folder (my lean: no new
   loading and no new hand-off), or a second kind of folder that holds
   only plugins (cleaner to look at, but the setting, the loader and the
   hand-off to the other machine each take one folder today).
3. **Trust.** Say plainly what the code can do and let the person press
   (my lean, and the least that is honest), or also require a signature
   from a key the person has accepted (the app's own updates already
   check one), or run a plugin's code apart from the daemon with fewer
   powers (the only real limit, and a large piece of work that changes
   what a toolkit is).
4. **Who may install.** Only the person's press (my lean: it is code
   that runs as them, like "Always allow"), with a Tendy able to propose
   one through an ask; or a Tendy may install where Safety allows it.
5. **Updates.** The person asks and reads what changed (my lean), or
   Tend looks on a clock and tells them one is there, or it updates by
   itself.
6. **One toolkit that others changed.** When a shared toolkit almost
   fits, the person edits their copy and it stops matching its source.
   Keep the edit and stop updating that one (my lean), or let a person's
   own toolkit sit on top of a plugin's and change parts of it (no such
   layering exists; ids do not shadow).

## Order

P0, then P1 to P3 in any order, then PL-1, PL-2, PL-3, PL-4. P0 is worth
doing by itself: it is the one item here that protects a folder that has
no plugin in it.
