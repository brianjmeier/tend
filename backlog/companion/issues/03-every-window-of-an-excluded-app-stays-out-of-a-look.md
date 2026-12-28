ID: COMP-3
Status: done
Landed: c4759fa981
Type: bug
Created: 2026-12-22
Project: companion

# Every window of an excluded app stays out of a look

**Why**: Tend tells which app a window belongs to by asking macOS for the
running app of its process (`Mac.apps` in `native/computer/Main.swift`). By
reading the code, two kinds of window can get past the excluded list:

- A helper inside the app that macOS does not list as a running app. It has no
  bundle to match, so its window can stay in the picture, and its title and
  text can be read when it is in front.
- A helper app inside an app the person excluded by the name it runs under,
  where that differs from its file name. Only the file name and the bundle id
  of the app around it are matched.

Neither has been seen with a real app.

**What**:

- A window whose process lives inside an excluded app is left out, however
  macOS lists it.
- When Tend cannot tell which app the front window belongs to, and the person
  excludes any, it reads nothing of that window.

**How to verify**:

- `bun run test computer`, with a process that has only a path inside an
  excluded app, and an app whose running name is not its file name.
- By eye on a Mac: an excluded app with a helper window in front.

**Done on 22 December**:

- A process macOS does not list as a running app is matched by the path of
  its program. A window macOS gives no app at all is matched the same way.
- For each app around a process, its file name, Finder name, bundle id, the
  names in its `Info.plist` and the name it runs under all count.
- While any app is excluded, a process Tend cannot place is left out of the
  picture, and a glance with it in front is `hidden`.
- An entry that names nothing, such as `.app`, matches no app.
- `bun run test computer` covers each point. It starts a real program from
  inside a made-up app, which macOS does not list.

**Since then**: Home's pictures and readings hold only windows of apps the person
allowed, and an app they exclude stays out also when it is allowed. For the
check below, allow Home the app you put in front.

**Not checked**: the screen was not captured, so nothing here was seen with a
real app. To check it by eye, on a signed build with watching allowed:

1. Exclude an app that has a helper with its own window, such as a password
   manager with a quick-access window, by the name the menu bar shows.
2. Open only the helper's window, in front. The eye under Tendy stays, and
   asking "what is on my screen?" by voice sends the words without the
   window's title or text.
3. Put another app in front with the helper's window still in view, and ask
   Home to look. The picture Home gets does not show that window.
