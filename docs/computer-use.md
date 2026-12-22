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

Home's overlay uses two more actions of the same helper. `glance` returns a
16×16 grey fingerprint of the main display, the front app, its window title
and up to 4 KB of the focused window's accessibility text, with secure
fields skipped and the listed apps left out. `listen` runs until stdin closes
or SIGTERM, writes one `{"said": …, "final": true}` line per finished
sentence from Apple's on-device
[SpeechAnalyzer](https://developer.apple.com/documentation/speech/speechanalyzer)
(macOS 26 and later), and takes no lock, so input actions still run while it
listens. It asks for the Microphone and Speech Recognition.

The overlay reaches both through the Mac's daemon, never the shell:
`overlay.glance` runs one glance; `overlay.listen` starts or stops the
listening helper; `overlay.heard` waits up to 25 s for sentences numbered
after the last one read, or says why nothing listens. `overlay.screen` sends
Home what the watch loop saw. It lands in Home's talk as a `screen` row,
never as the person's words. A daemon with no helper beside it refuses to
glance or listen.

### What the person sees

- **Watching and listening.** Settings of this machine turn them on:
  `overlay.watch`, `overlay.listen`, `overlay.wakeWords` ("hey Tendy,
  Tendy"), `overlay.excluded` (bundle ids, Tend's own window always left
  out) and `overlay.watchFor` (30 min, at least 1 min). While either is on,
  Tendy wears an accent ring; while listening, a calm Tendy stands
  attentive. Words after a wake word go to Home as the person's own.
- **The talk press.** A microphone glyph beside send, in the overlay's chat
  and the main window's, listens for one sentence and sends it to that
  chat's Tendy as the person's words. What is typed in the box stays. A
  second press stops listening and sends nothing. When wake-word listening
  is on, the ear stays open afterwards.
- **The bubble.** With the chat closed, Home's latest reply shows beside
  Tendy in the overlay's `line` size (360×184). It stays until read:
  opening the chat, Escape, or its dismiss glyph. A press on it opens the
  chat at that reply. Replies from before the overlay first read Home's
  talk never pop up.

## Verification

- `bun test toolkits/computer apps/daemon/src/compose-computer.test.ts`
  exercises access, failure handling and two daemons exchanging a large
  image and input over a link with controlled Mac operations.
- `bash native/computer/test.sh` on Apple silicon checks synthetic pixels,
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
