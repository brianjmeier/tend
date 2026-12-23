# Computer use on the Mac

The **Computer use** toolkit lets a Tendy on either side of a Tend link see
and operate the main display of the Mac the person sits at. It shares the
person's pointer, keyboard and foreground apps. No shipped role carries it
by default.

## Enabling it

In the garden's settings, open **Each role's toolkits here** and add
**Computer use** to the role that needs it.
A role definition can also include `"computer"` in `carries`, or pick just
`computer.screen` for observation. Use an image-capable model. The Mac needs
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
its program and its model provider. Screenshots include other visible
windows and notifications. Programs may retain images and tool arguments
in history. Keep credentials out of typed text. The helper stops input
while macOS reports secure keyboard entry.

## One view, one action

`computer.screen` returns a JPEG and a text block containing `frame`, `width`
and `height`. The long edge is at most 1280 pixels. Coordinates start at
the top left of that image. The helper maps them to Mac display points.

Every input takes the latest `frame` plus these arguments.

| Tool              | Arguments                                                                                                         |
| ----------------- | ----------------------------------------------------------------------------------------------------------------- |
| `computer.move`   | `x`, `y`                                                                                                          |
| `computer.click`  | `x`, `y`, `button` (left or right), `count` (1 or 2)                                                              |
| `computer.drag`   | `x`, `y`, `toX`, `toY`                                                                                            |
| `computer.scroll` | `x`, `y`, `direction` (up, down, left or right), `pixels` (1–2000)                                                |
| `computer.key`    | `key` and `modifiers`, such as `"a"` and `["command"]`. Use `[]` for a plain key. Keys use US physical positions. |
| `computer.type`   | `text` of up to 4096 UTF-16 units. The clipboard stays untouched.                                                 |

The Mac daemon keeps a single frame ID and its display and foreground
window metadata in memory. Another capture replaces it. It expires in
two minutes and an input consumes it before the helper runs. The helper
checks for a changed display, front app or foreground window. During
typing it checks the focused app through Accessibility and addresses text
to the original process. Content and focus can still change within a window. A posted event only confirms
that the Mac sent the input. Take a fresh view to verify the outcome,
especially after a link failure.

## Why this works across programs

[Claude Code](https://code.claude.com/docs/en/mcp),
[Pi](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/mcp.md)
and [OpenCode](https://opencode.ai/docs/mcp-servers/) all connect to
Tend's MCP endpoint. The [toolkit](../toolkits/computer/index.ts) returns
an [MCP image block](https://modelcontextprotocol.io/specification/2025-06-18/server/tools#image-content)
so the program receives pixels without needing access to a file on the Mac.
OpenCode can expose these calls through Code Mode. The tool names and
argument schemas on the wire are the same for all three.

Tend's role checks and Safety apply as usual. A linked Tendy calls the
same tool on `local` through `tend.onMachine`, even if Home runs elsewhere.
A broken link fails the call. Only the Mac app bundles the
[helper](../native/computer/Main.swift), beside the daemon. It checks
that its direct parent is the adjacent daemon and locks its executable
until it exits, so a cancelled drag can release its button before another
action starts. It takes a single JSON request on stdin, uses
[ScreenCaptureKit](https://developer.apple.com/documentation/screencapturekit/scscreenshotmanager)
and [Core Graphics events](https://developer.apple.com/documentation/coregraphics/cgevent),
and exits. It opens no listener and writes no screenshot file.

The helper takes eleven actions. `screen`, `move`, `click`, `drag`, `scroll`,
`key` and `type` serve the toolkit above. The other four serve Home's
overlay and take no lock, so input actions still run beside them.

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
  `computer.screen` is separate and leaves nothing out.

### What the person sees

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
  exercises access, failure handling and two daemons exchanging a large
  image and input over a link with controlled Mac operations.
- `bun run test computer` on Apple silicon checks synthetic pixels,
  Retina coordinates, Unicode, event ordering, changed focus, interruption
  and rejection of direct shell launches without capturing the desktop or
  posting events.
- A local protocol check on 14 December 2026 ran Tend's actual adapters with
  Claude Code 2.1.341, Pi 1.0.0 and OpenCode 2.5.1. A scripted model endpoint
  requested each of the six inputs with a fresh synthetic screenshot over a
  test link. All three sent each JPEG and frame back to the endpoint and
  reported all six simulated actions on the Mac side. This checks
  delivery independently of a model's ability to locate a target. Live
  capture and application input under macOS privacy grants remain untested.
