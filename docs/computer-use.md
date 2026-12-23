# Computer use on the Mac

The **Computer use (Mac only)** toolkit lets a Tendy on either side of a Tend link see
and use the apps on the Mac the person sits at. It works in windows behind the
person's own, and takes their pointer and keyboard only when it says so. No
shipped role carries it by default.

## Enabling it

In the garden's settings, open **Each role's toolkits here** and add
**Computer use (Mac only)** to the role that needs it.
A role definition can also include `"computer"` in `carries`, or pick just
`computer.windows` and `computer.look` for observation. An image-capable model
does best, though each look also describes the window in words. The Mac needs
a build of Tend.app with the helper and a live desktop. macOS controls
[screen recording](https://support.apple.com/guide/mac-help/mchld6aa7d23/mac)
and [Accessibility](https://support.apple.com/guide/mac-help/mh43185/mac)
separately under System Settings → Privacy & Security. On first use the
helper requests the missing grant. Only the person can approve it.

Turn on **Tend** (`/Applications/Tend.app`) in both lists. `tend-daemon`
needs no entry of its own: it asks, and macOS files the grant under the app
that holds it. macOS then checks the daemon against the signing requirement
it copied from Tend when the person approved it. Mac releases through 0.0.22
named only the window in that requirement, so the daemon was refused with
the switch on. If the refusal stays after updating from one of those, remove
Tend from the list with the minus button and add it again, so macOS copies
the new requirement. Every try asks macOS afresh. An ad hoc build names one
exact binary in its requirement, so its daemon cannot use Tend's grant, and
the refusal says so. The mismatch was read in macOS's log for Screen
Recording and Microphone. A grant on a release signed the new way has not
been tried yet.

**Treat these as Mac permissions for the whole process tree.** macOS can
attribute [child processes to their launcher](https://developer.apple.com/documentation/security/applying-launch-environment-and-library-constraints).
A local program or shell launched by Tend may have the same access to
screen contents or input through other macOS APIs, even if its role lacks
this toolkit. Enable the grants only if all code running locally under
Tend is trusted. Role settings and Safety govern Tend tool calls. They do
not sandbox other programs.

Only enable it where the desktop content can be shared with the Tendy,
its program and its model provider. A picture holds one window, never the
whole screen. Programs may retain images and tool arguments
in history. Keep credentials out of typed text. Nothing is typed while macOS
reports secure keyboard entry. A Tendy can never use Tend's own windows, so it
cannot answer for the person there. Apps the person leaves out in Settings are
never listed, seen, used or opened either, and a picture taken while they were
being left out is dropped.

## What the person sees

While a Tendy uses the Mac, a bar stays at the top of the main screen, over
every app and space. It names the Tendy and says which of two things it does:

- **In the background.** "Perilla is looking at Notes", or "Perilla is working
  in Notes in the background", with **Stop**. The person's pointer, keyboard
  and front window stay theirs.
- **Taking over.** "Perilla is using your computer: moving the slides into
  order", with **Take it back**. A green edge surrounds every screen. The
  person can also press Escape. One Tendy at a time can take over. That Tendy
  stands on the desktop in its role's colours, whether or not Home's overlay is
  on. It flies to each thing it acts on in 120 ms, jabs at what it clicks, and
  types on a small keyboard of its own. All of that plays while the action runs,
  so it never slows one down. It follows the pointer through a drag. With Reduce
  Motion on it appears at each place instead. Its drawings come from
  [`draw.py`](../native/computer/acting/draw.py), which makes them out of the
  ones it wears in the window.

Many Tendies can work in the background at once, each with its own row and its
own Stop. A window belongs to the Tendy that acts in it. Others can look at it,
and are told who has it when they try to act.

Both end by themselves a minute after the Tendy's last action, which
also frees its windows. Stop and Take
it back refuse that Tendy everything on the Mac until the person next writes to
it. An action already sent to an app, such as one click or one text, can still
finish. While a Tendy has the pointer, only the person's own mouse and keyboard
can press the bar: macOS marks events that a program posts.

If the bar cannot be shown, nothing is done.

## The tools

`computer.windows` lists the open windows. `computer.look` returns one window
as a JPEG, at most 1280 pixels on its long edge, and as rows of what is in it.
A Tendy acts on a row by its `element`, or on a point of the picture by `x`
and `y` for something that has no row.

| Tool                | Does                                                                      |
| ------------------- | ------------------------------------------------------------------------- |
| `computer.open`     | Opens an app in the background.                                           |
| `computer.click`    | Clicks an element or a point, left or right, once or twice.               |
| `computer.type`     | Types one line into one field. The clipboard stays untouched.             |
| `computer.key`      | Presses one key or a shortcut, such as `["command", "s"]`.                |
| `computer.set`      | Sets a field, a slider or a pop-up menu.                                  |
| `computer.menu`     | Chooses from the app's menu bar.                                          |
| `computer.scroll`   | Scrolls under an element or a point.                                      |
| `computer.drag`     | Drags between two points. Only while taking over.                         |
| `computer.takeOver` | Puts every later action in front, with the person's pointer and keyboard. |
| `computer.giveBack` | Ends taking over.                                                         |

An action that was sent is not proof that it worked, and the driver says when
it could not tell. Some apps ignore input while they are in the background.
Look again after acting.

Right before it types, presses keys, sets a value or chooses from a menu, Tend
asks macOS what has the keyboard in that window. It refuses a password field,
and anything macOS cannot name. It also refuses to type at a point of a look
that left rows out. Shortcuts that macOS or Tend takes for itself, whatever the
person set Tend's to, are never sent. While taking over, no key is sent while a
window of Tend's floats over the desktop that could take it.

`computer.screen` and `computer.move` do nothing now. They stay for one release
so that a role that picks them still loads.

## How it works

The driver is [cua-driver](https://github.com/trycua/cua), an MIT-licensed
program Tend ships beside the daemon in the Mac app. The
[packer](../apps/pack/src/mac-driver.ts) pins its version and digest, and a
release signs it with Tend's own certificate. Tend starts it on first use, talks
to it over MCP on its standard input and output, and closes it after five
minutes without a call. Its telemetry and update check are turned off. A Tendy
holds only the tools above, never the driver's own.

The [toolkit](../toolkits/computer/index.ts) runs on the Tendy's machine and
hands the call to the Mac over the link, with the Tendy's name, so the bar on
the Mac can say who it is. [`mac.ts`](../toolkits/computer/mac.ts) holds who
uses the Mac now. A broken link fails the call. Tend's role checks and Safety
apply as usual.

Only the Mac app bundles the [helper](../native/computer/Main.swift), beside
the daemon. It checks that its direct parent is the adjacent daemon. It takes
a JSON request on stdin, opens no listener and writes no file.

`bar` shows the rows above and says when one is stopped, until its input
closes. The other four actions serve Home's overlay. `allow` also asks for the
grants computer use needs.

| Action   | Takes                                    | Answers                                                                                                                                                                                                                                                                                                                  |
| -------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `glance` | `exclude`, app names and bundle ids      | A 16×16 grey fingerprint of the main display, the front app, its window title and up to 4 KB of the focused window's accessibility text, with secure fields skipped. `hidden`, with no picture taken, when the front app is excluded. Also `hidden` when an excluded app opened or came to the front during the capture. |
| `shot`   | `exclude`                                | A JPEG of the main display without the excluded apps' windows, its long edge at most 1280 pixels. Refused, with no picture taken, when an excluded app other than Tend itself is in front. Also refused when an excluded app opened or came to the front during the capture.                                             |
| `listen` | `hints`, the wake words the person chose | One line of JSON at a time until stdin closes or SIGTERM.                                                                                                                                                                                                                                                                |
| `allow`  | `senses`, any of `hearing` and `seeing`  | What macOS allows now: Screen Recording, Accessibility, Microphone and Speech Recognition.                                                                                                                                                                                                                               |

The helper alone decides what is left out. It places a process by its app, or
by its program's path when macOS does not list it as a running app. While any
app is excluded, a process it cannot place is left out too, and `glance` is
`hidden` when that process is in front. One look reads the apps around each
process once, and lists the screen's apps and reads the front one again after
the picture, so an excluded app that opened or came to the front meanwhile is
still seen.

**Notification banners can still show.** macOS draws the menu bar, the Dock
and notification banners itself, so leaving an app out does not leave out its
banner, which can hold a message's text. To keep one out of every picture,
turn that app's notifications off in System Settings.

`listen` hears with Apple's on-device
[SpeechAnalyzer](https://developer.apple.com/documentation/speech/speechanalyzer)
(macOS 26 and later), leaning toward "Tendy", "hey Tendy" and the hints. It
writes these lines:

- `{"kind": "started"}` once it runs, and `{"kind": "ready"}` once the
  microphone hears.
- `{"kind": "level", "level": 0.25}` for how loud it is now.
- `{"kind": "heard", "said": …, "final": false}` while a sentence is spoken,
  and the same with `"final": true` once it is finished.

### Who asks for permission

`glance`, `shot` and `listen` never prompt. Without the grant they fail and
name it. Only `allow` prompts: with `hearing` for Microphone and Speech
Recognition, with `seeing` for Screen Recording and Accessibility, and with
no sense it only reads. Tend calls it, and names what macOS refused, when

- setup or a switch in Settings turns watching or listening on,
- the person says "start watching", before that setting is written,
- the person first presses to talk, for the microphone, and then, in the
  overlay's chat, for Screen Recording if the window beside their words
  cannot be read.

The wake word and the watch loop try again quietly in the background and
never prompt. Home's `overlay.look` never prompts either, because nobody may
be at the Mac when Home looks: it reads the grants and names what is missing.

### Through the daemon

The overlay reaches the helper through the Mac's daemon, never the shell.
A daemon with no helper beside it refuses in words.

- `overlay.glance` and `overlay.allow` run the action of the same name once.
- `overlay.listen` starts or stops the listening helper. `overlay.heard`
  waits up to 25 s for sentences numbered after the last one read, or for the
  ear to change, or says why nothing listens. Wake words changed while it
  listens go to a fresh helper, which takes over from the first. The helper
  also stops at once when the overlay is turned off or Tend quits, 8 s after
  the overlay's page falls silent if nobody is reading, and after a minute in
  which nobody read what it heard. What was heard is never logged.
- `overlay.here` waits up to 25 s, and the overlay's page keeps one open for
  as long as it lives, saying whether it is on the screen. A page hidden with
  Tend, or not shown yet, says it is not. It is how the daemon knows Tendy is
  on the screen, and how the page hears at once that one of the overlay's
  settings changed. `overlay.there` says whether Tendy is on
  the screen.
  While Tend is hidden the page neither watches nor listens for the wake
  word, and it goes on with both when Tend is back. The time limit on
  watching runs on meanwhile and turns watching off when it ends.
- `overlay.screen` sends Home what the watch loop saw. It lands in Home's
  talk as a `screen` row, never as the person's words.
- `overlay.say` sends Home the person's spoken words with the front app, its
  window title and its text. They land as two rows: the words as the
  person's own, then a `screen` row Home reads as the screen's. When an
  excluded app or Tend itself is in front, the words go alone.
- `overlay.look` is the one overlay call a Tendy makes, and only Home's own
  Tendy holds it. It returns a fresh `shot`, marked as the screen's, for when
  the text beside the words is not enough. It runs on the Mac the person
  sits at, wherever Home lives. It refuses while the overlay is off or Tend
  is closed or hidden there, when the excluded apps cannot be read, without
  Screen Recording, or when that Mac does not answer. A picture is dropped
  when any of the first three, or the excluded list, changed while it was
  taken. Closing or hiding Tend
  ends it at once; a page that only falls silent counts as closed after 8 s.
  `computer.look` is separate, and leaves out the same apps.

### What the person sees of the overlay

- **Watching and listening.** Settings of this machine turn them on:
  `overlay.watch`, `overlay.listen`, `overlay.wakeWords` ("hey Tendy,
  Tendy"), `overlay.excluded` (apps by bundle id, or by name as the menu bar
  or Finder shows it, in any case and with or without ".app", along with
  every app and program stored inside them, Tend's own window always left
  out) and `overlay.watchFor` (30 min, at least 1 min, counted from when
  watching started even when changed meanwhile).
  Under Tendy, a small eye shows while the screen is watched. Beside it,
  level bars move while it listens, or a crossed-out microphone shows when it
  cannot. A calm Tendy stands attentive while it listens. Words after a wake
  word go to Home as the person's own.
- **Instant commands.** After a wake word, "start watching", "stop
  watching", "stop listening" and "open the chat" are handled in code and
  never reach Home.
- **The talk press.** A microphone glyph beside send, in the overlay's chat
  and the main window's, listens for one sentence and sends it to that
  chat's Tendy as the person's words. From the overlay's chat the words go
  with what is in front; from the main window they go alone, since Tend is in
  front there. What is typed in the box stays. A second press stops
  listening and sends nothing, and so does hiding the window it was pressed
  in. While Tendy is over the other windows and
  listens for its name, a sentence that starts with a wake word is left to
  Home, and the ear stays open afterwards.
- **The bubble.** With the chat closed, Home's latest reply shows beside
  Tendy in the overlay's `line` size (400×232; the open chat is 520×660). It
  stays until read: opening the chat, Escape, or its dismiss glyph. A press
  on it opens the chat at that reply. Replies from before the overlay first
  read Home's talk never pop up. The bubble also says when something said
  aloud was refused, or went to Home without the screen, and when watching
  ended because macOS would not allow it. It stands under the words or the
  reply, or alone, until it is dismissed the same way, the person says the
  next thing, or watching works again. Words refused or sent without the
  screen say so each time.
- **Haiku for Home.** Under the listening switch, "Home's Tendy answers on
  Haiku" pins Home's own Tendy, and no other, to Haiku through Claude Code.
  It is off by default. Turned off, Home has back the pin it had, or none.
  Picking another model for Home ends it, and so does moving Home to another
  machine. Where Claude Code cannot run Haiku on Home's machine, the row says
  why.

## Verification

- `bun test toolkits/computer apps/daemon/src/compose-computer.test.ts`
  exercises access, both modes, Stop, failures, and two daemons using one Mac
  over a link, with a stand-in for the bar and the driver.
- `bun run test computer` on Apple silicon builds the helper and checks its
  own logic without capturing the desktop or posting events.
