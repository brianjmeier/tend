ID: COMP-1
Status: in-review
Type: feature
Created: 2026-12-18
Project: companion

# Home sees the screen and hears "hey Tendy", and answers in a bubble beside the overlay's Tendy

## Why

Home's Tendy floats over other apps, but only answers when typed to and
cannot see what the person is looking at. Debugging alongside the person
needs Home to see the screen as it changes and to be spoken to, as OpenAI
Skydive (voice in, marks on screen) and its open copy Freefall do.

## Ruled (18 Dec 2026, points 10 to 13 on 22 Dec)

1. Talk starts from a button on the chat, and from a wake word: "hey Tendy"
   (a bare "Tendy" too, if it proves reliable).
2. Home answers in a text bubble beside Tendy. Both cases count: composer
   open, and composer closed with Tendy alone in the overlay, the common one.
3. Screen watching and voice are built together.
4. A Tend feature of the overlay and the composer, not a toolkit. No
   spoken replies.
5. What the watch loop sends on its own is a message kind of its own in
   Home's talk, drawn as coming from the screen, never as the person's
   words. It is a new transcript union kind: add its fixture so
   `WIRE_MARK` moves and the old-phone adapter maps or drops it.
6. The fast front is Home itself, on a fast route: it already talks and
   starts Tendies, so no role is added. Real work goes to the Tendies it
   starts on the top model. Watch for: a fast model plans a split of work
   less well; if it does, give the splitting to a Tendy, not a new role.
7. Home's fast route is Haiku through Claude Code: it reads screenshots,
   and runs on the person's Claude subscription.
8. Setup only asks for the permissions. Turning on the overlay, watching
   and "hey Tendy" listening stays in Settings.
9. The look of hearing and answering, taken as leaned (19 Dec 2026): five
   small level bars under Tendy with no container; the person's own words
   show live in the bubble while they speak and Home's reply replaces them;
   the reply eases in whole, no typing effect; the bubble stays until read;
   the open chat window is 520x660 and the bubble's 400x232; no audio within
   2 s shows a mic-off mark; the bubble's dismiss shows only on hover or
   keyboard focus.
10. Haiku for Home is a choice beside the listening switch, off by default.
    This replaces the route in point 7.
11. Home looks at the screen with a tool of its own when it needs to. A
    spoken sentence no longer carries a screenshot.
12. A small eye shows while the screen is watched.
13. Watching and wake-word listening pause while Tend is hidden, because
    nothing on the screen shows they are on, and go on when it is back.

## Shape

```
 Mac shell (Tend.app)                         overlay page (Home's Tendy)
 ┌───────────────────────────────┐            ┌──────────────────────────────┐
 │ tend-computer helper, grown:  │  glance    │ watch loop (injected clock): │
 │  glance: fingerprint, app,    │──────────▶ │  1–5 s, faster after change  │
 │   title, window text (secure  │            │  changedEnough, settle 2 s,  │
 │   fields cut), excluded apps  │            │  cool-down 20 s, time limit  │
 │  listen: mic → on-device      │  sentences │  "hey Tendy" heard in code   │
 │   speech (SpeechAnalyzer)     │──────────▶ │  talk button = listen now    │
 └───────────────────────────────┘            └──────────────┬───────────────┘
                                                             │ tendies.say to Home
                                                             │ words + screenshot file
                                                             ▼
                              Home answers ──▶ bubble beside Tendy (composer closed)
                                               or the chat (composer open)
```

What being a feature buys over the toolkit plan:

- Home gets the screenshot itself, attached through `tendies.say` files,
  instead of a text nudge that makes it call `computer.screen`.
- The talk button is a plain composer control; no toolkit-offers-talk field.
- Listening and watching show on Tendy itself (a pose or ring), and a
  later "draw on the screen" ticket lands in the same overlay.
- Microphone and Screen Recording are asked of Tend.app, once, in setup.

### Native

- `native/computer` grows two actions instead of a second helper:
  `glance` (16×16 grey fingerprint, front app, window title, focused
  window's accessibility text capped at 4 KB, secure fields skipped,
  listed apps and Tend's own windows left out) and `listen` (long-lived,
  one line per finished sentence with its time; SpeechAnalyzer, on device).
- `native/shell/src/overlay.rs` runs them and hands lines to the overlay
  page; the bubble reuses the overlay's `line` size (360×184).

### App

- Overlay: watch loop, wake word, bubble with Home's latest reply.
- Composer: a talk button (the overlay's and the main window's).
- Settings: watch on/off, wake words, excluded apps, time limit.
- `changedEnough(before, after)` — the person writes this one.

### Provenance

What the person says goes to Home as their words, verbatim. A message
the watch loop sends on its own (the screen changed, nobody spoke) must
read as coming from the screen, never as the person's words.

### Cost and speed

One top model that listens, watches, replies and fixes would be slow and
far too costly: every turn resends the talk so far, and every screenshot
in it (about 1–2k tokens each) rides along again. So each layer does only
what the layer below it cannot:

```
 L0  code, free, instant     fingerprint gate, settle, cool-down, time
                             limit, wake word, instant commands ("stop
                             watching", "open the chat") — no model
 L0  on the Mac, free        speech to text, window title and window text
 L1  Home, fast route          a fast, cheap, image-capable model; answers
                             what it can in a line, from window TEXT first,
                             a screenshot only when layout matters or the
                             person asks; never fixes anything itself
 L2  workers                 real work goes to Tendies it starts: a Builder
                             on the top model fixes; a Tendy carrying
                             `computer` reproduces and tests; their results
                             wake the front, which says it in the bubble
```

- Screenshots are not kept in the front's talk: a newer one replaces the
  older, so the context stays short and the fast model stays fast.
- The watch loop's own messages carry text only; the front asks for the
  image (`computer.screen`) when it needs one.
- Nothing new for workers: Home already starts Tendies, and a role's
  route already picks program, model and effort.
- Freefall does the same split: instant commands skip the model, bounded
  yes/no questions go to a separate cheap decision step, and only the
  newest frame goes with each planning turn.

## Open

- Whether any L0 question needs a small model (a local one, or a one-shot
  decision call Tend does not have today) or code is enough.
- How long the bubble stays, and whether a click on it opens the composer.
- Whether the computer toolkit keeps its own `screen` capture or calls the
  same `glance` path.
- Drawing on the screen (Skydive's circles and arrows) is COMP-2.
- Shell scope in AGENTS.md and any "no UI outside a board" wording need
  the same edit the overlay lane made.

## Verify

- Overlay tests with an injected clock and a fake shell: no message below
  the gate, inside the cool-down, after the time limit, or without the
  wake word; the person's words arrive verbatim with the screenshot.
- `bun run test computer` covers `glance` and `listen`.
- By eye on the Mac: say "hey Tendy, what's on my screen" with a terminal
  error showing; the bubble beside Tendy answers about that error.

## Built (18–19 Dec 2026)

In the `claude/home-screen-pixelation-221711` worktree:

- Native: `glance` and `listen` in `native/computer` (SpeechAnalyzer,
  macOS 26 and later; listen takes no action lock), microphone and speech
  usage strings in Tend.app, and the audio-input entitlement for the helper.
- Daemon and protocol: `overlay.glance`, `overlay.listen`, `overlay.heard`
  (long poll) and `overlay.screen`; the `screen` transcript kind, drawn as
  "The screen showed", never as the person's words.
- Overlay: the watch loop and wake word (`watch.ts`, `companion.ts`),
  `changedEnough` (mean grey difference over 6, or front app or title
  changed) for the person to tune, and five settings of this machine.
- Composer: a talk press beside send, in the overlay and the main window,
  for one sentence sent as the person's words.
- Screenshot: a `shot` action in the helper (no action lock, the excluded
  apps and Tend's own windows left out) behind `overlay.shot` on the Mac's
  daemon; the app uploads it to Home through the composer's own `files.*`
  upload, so it works when Home lives on another machine. Every sentence
  the person says to Home, by wake word or by the talk press in Home's
  chat, carries it; the watch loop's own messages never do. A shot that
  cannot be taken leaves the words to go alone, with a notice saying why;
  a shot is never taken when the excluded apps cannot be read.
- Bubble: Home's latest reply to the person beside Tendy while the chat
  is closed, in the shell's `line` size through a new `told` tray state (`overlay_tell`);
  read by opening the chat, Escape or its dismiss glyph, and a press on it
  opens the chat. A calm Tendy stands attentive while listening.
- Heard words arrive once and whole: a wake word heard alone joins the
  next sentence heard within 8 s, by wake word and by the talk press. While
  wake-word listening is on, a talk press leaves every sentence the wake
  word catches to Home's ear and sends only the others, so none reaches
  Home twice; pressed in another Tendy's chat, a notice says Home got it.
- Setup asks for the senses: on the Mac, after Safety, Home's Tendy asks
  whether the Mac may ask for the Microphone, Speech Recognition and Screen
  Recording. Yes runs the helper's new `allow` action behind `overlay.allow`
  (so macOS attributes the grant to Tend.app, as the helper's own checks
  do) and names anything macOS refused; Not now leaves the request for
  Settings. Glances, screenshots and listening retries check quietly.
  Listening and watching stay off until turned on in Settings.

After the first try on the Mac (18 Dec): no spoken word had reached Home,
and Home answered each watch-loop row with "nothing changed".

- Wake word: exact configured phrases starting within the first two words.
  Only “hey Tendy” also accepts “hey Tandy” and “hey Tendi”. The helper
  biases on-device speech toward “Tendy” and “hey Tendy”.
- Hearing you: the helper reports words still being said; the overlay shows
  them beside Tendy while the person speaks, only after the wake word; a
  sentence without it never shows. When Home answers, the person's words
  fade out under the reply in the same bubble. The wait for audio frames
  counts from the helper's `started` line, so a speech-model download
  is not read as a deaf microphone. Tentative words
  clear when hearing ends without a final. Finals need activity above the
  changing noise floor near their sample times, with a margin for quiet starts.
- A changed input or three seconds without audio frames, even after `ready`,
  rebuilds the engine, converter and tap at the new input format. After
  eight unsuccessful rebuilds the helper reports failure. The overlay shows
  the reason and retries after five seconds without turning listening off.
  Repeated failures keep one notice until recovery. A fresh helper does
  not replay the previous one's last words or levels.
- Asking: turning listening or watching on in Settings asks macOS for that
  sense first, through `overlay.allow` on the Mac's daemon (the helper
  runs under the daemon, which macOS holds responsible, so the daemon is
  signed with the audio-input entitlement too), and keeps the switch off
  naming what was refused. Setup and `allow` also ask for Accessibility, which window text
  needs; Electron apps are asked to expose theirs.
- Screen rows: a settled app change, window change with readable text, or
  new text can go to Home. Blank and excluded sights, clocks, spinners,
  progress and simple scrolling stay quiet; a fresh terminal error counts.
  While hearing, sending, thinking, waiting for Home to be idle or showing
  an unread reply, the watcher keeps looking but sends nothing. It checks
  the latest sight against the last successful send before sending again.
  Only success starts the cooldown. Screen replies stay in chat; only Home's
  replies to the person's words can open the bubble. A newer screen row
  replaces one still waiting in Home's queue. Home may end a screen turn
  without replying and is told never to report "nothing changed".

Checked 19 Dec: 148 tests passed across the overlay, composer talk, daemon
(including compose) and protocol; `bun run test computer` and
`bun run check types` passed. Replaying two synthetic clips through conversion
and activity detection admitted both and rejected trailing silence. This was
not a recognition test: the en_US speech asset was supported but not installed.
Standalone `tsc --noEmit` still reports the gardens button fixture and missing
Temporal types in the Slack toolkit.

Still open on 19 Dec (what is left now is under 22 Dec, below):

- By eye on the Mac: "hey Tendy, what's on my screen" with a terminal error
  showing; not yet run. Live permission prompts, device switches, stalled
  hardware recovery and the race with Home becoming busy during a send
  have not been verified.
- The person's wake words do not reach the helper's speech bias; only
  "Tendy" and "hey Tendy" do. No `say -o` audio test of the analyzer yet,
  and heard lines' fates are shown in the overlay, not logged by the daemon.
- Existing installs are not offered the senses ask again; turning a switch
  off and on in Settings asks.
- Home's route is still not the ruled fast one (7).
- Newest-only screenshots are not built: each spoken sentence adds a screenshot to
  Home's talk, and the older ones stay in its context until it compacts.
  Pruning them needs a ruling on how a program's sent images are replaced.
- Home cannot yet ask the overlay for a fresh screenshot itself; it still
  has `computer.screen` for that.
- Screen Recording granted during setup may only take effect after Tend
  restarts (macOS's rule); not yet checked by eye.
- Whether the computer toolkit's `screen` should call `glance`, and
  drawing on the screen, stay as listed above.

The overlay UI pass (18 Dec), after "it says nothing changed", "no listening
state", "the border is ugly", "a blink on close" and "the bubble looks bad":

- Listening you can see: the helper's `listen` lines are a union on `kind`
  (`ready` on the first audio frames, including silence, `level` every 50 ms from the tap's RMS,
  smoothed in the helper, and `heard` final or still being said).
  `overlay.heard` answers when ready or the level changes (a level at most
  once per 50 ms) for a reader that says what it last saw. The ear is
  `off | arming | listening | hearing | thinking | deaf`, a pure `earOf`
  with an injected clock: no `ready` within 2 s is deaf, saying the
  microphone sends nothing. Five bars under Tendy follow the level; the
  sprite poses quiet, attentive, working, and presents once on a reply.
- The person's own words show live in the bubble (settled words in ink,
  the rest muted, a caret), only after the wake word; once sent, Tendy
  thinks until Home replies, and the reply takes the same bubble.
- No outline: the sprite's box ring and the tray's border are gone; focus
  marks Tendy's own outline; tray and bubble keep 20 px for their shadow
  (TRAY 520×660, LINE 400×232).
- No blink: put away from the chat or a reply, the page fades it out first
  and calls `overlay_settled`; only then does the shell shrink the window
  (400 ms fallback; a settle after a reopen is ignored).
- The bubble hugs its words, has a tail toward Tendy's head and one soft
  shadow, scrolls instead of clipping, and shows its dismiss on hover.

The look check (18 Dec), in WebKit at the native sizes, light and dark:

- The leaving chat or reply was unmounted for one render and remounted
  already faded, so it vanished instead of fading; the leave is now derived
  in render, the same element fades, and `settled` still goes once.
- Words sent without a screenshot counted as refused, so Tendy never showed
  thinking and dropped the person's line; `say` now answers sent (with the
  no-screenshot note) or refused.
- A long reply's fade cut the bubble's own bottom edge; it now fades only
  the scrolled words inside the padded card. The hover dismiss sits on a
  small card disc so it reads on any desktop.

## Built (22 Dec 2026)

This waits for review. It is tested with stand-in helpers. The macOS CI job
compiles the Swift and the shell's Mac code and runs their synthetic tests.
Live capture, listening and permission prompts have not been tried on a Mac.

- Spoken words go to Home with a separate screen row (front app, window
  title, window text) marked as the screen's. Words spoken in Tend's main
  window go alone. When the screen cannot be read, a note says so each time.
- `overlay.look` gives Home a fresh picture without Tend's windows or the
  excluded apps. It refuses, saying why, while the overlay is off, while Tend
  is closed or hidden, when the excluded list cannot be read, or without
  Screen Recording. A picture is dropped when one of the first three, or the
  excluded list, changed while it was taken.
- Excluded apps match by bundle id, running name or the name Finder shows,
  in any case, with or without ".app". Apps stored inside an excluded app are
  left out with it. Only the helper decides this. Nothing tells the person
  that a name matched no app.
- The app has no call for a picture of the screen. Only Home's look takes
  one.
- A talk press leaves a sentence with the wake word to Home only when Home's
  Tendy is there and listening as the sentence is heard. Otherwise the
  sentence goes to the chat in front. One case can still reach both: the
  daemon restarts under a running overlay in the middle of a split sentence.
- When macOS refuses the overlay's keys, Tendy still stands over the other
  windows and Settings says why.
- The first talk press asks for the Microphone and Speech Recognition, and
  "Start watching" asks before it is turned on. Background retries, wake-word
  sentences and Home's look never ask.
- The person's wake words reach the speech recogniser, and a changed wake
  word or overlay setting is taken up at once.
- Turning Home's Tendy off, or quitting Tend, closes the microphone at once.
  With the overlay off, its page neither watches nor listens.
- Hiding Tend pauses watching and wake-word listening, and both go on when it
  is back. The time limit on watching runs on meanwhile. Hiding also ends a
  talk press, and a wake-word sentence is left to Home only while Home's Tendy
  is on the screen.
- The SDK interface is 72, shared with ROLE-1.

Left, on a Mac:

- `bun run check clippy`, which CI does not run.
- By eye and ear: "hey Tendy, what's on my screen" with a terminal error
  showing; each prompt and its refusal; a custom wake word; "start watching",
  "stop watching" and "open the chat"; Home's look with an excluded app open
  (by its Finder name, such as iTerm), and its refusal after Cmd+H; the
  microphone mark going away on Cmd+H and coming back with Tend; a launch
  while another app holds the overlay's keys; the eye over real wallpapers.
- The speech analyser on a recorded `say -o` file, and the threshold in
  `changedEnough` (`apps/app/src/overlay/watch.ts`), which the person tunes.
- Haiku as Home with a live Claude account.

Left elsewhere: the Settings search does not find the Haiku row.
