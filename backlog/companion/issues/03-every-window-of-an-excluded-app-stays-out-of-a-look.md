ID: COMP-3
Status: backlog
Landed:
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

- `native/computer/test.sh`, with a process that has only a path inside an
  excluded app, and an app whose running name is not its file name.
- By eye on a Mac: an excluded app with a helper window in front.
