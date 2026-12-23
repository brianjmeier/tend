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
attribute [child processes to their
launcher](https://developer.apple.com/documentation/security/applying-launch-environment-and-library-constraints).
A local program or shell launched by Tend may have the same access to screen
contents or input through other macOS APIs, even if its role lacks this toolkit.
Enable the grants only if all code running locally under Tend is trusted. Role
settings and Safety govern Tend tool calls. They do not sandbox other programs.

Only enable it where the desktop content can be shared with the Tendy,
its program and its model provider. A picture holds one window, never the
whole screen. Programs may retain images and tool arguments
in history. Keep credentials out of typed text.

## Which apps a Tendy sees and uses

**A Tendy sees and uses only apps you allowed for its garden.** Tend checks that
right before each look and right before it sends each click, key or value.
Without your yes a Tendy learns only which apps have windows open, by name.
Their titles stay hidden.

There is one exception. `overlay.look`, which only Home's own Tendy holds, is part
of Home's overlay, not of this toolkit. It shows Home the whole screen without the
apps you leave out, and does not ask about the others.

The first time a Tendy needs an app, a card asks:

> "Google Chrome" is made by Google LLC.
> **Let Tendies in "Shop" see and use "Google Chrome"?**

The names of the app and the garden stand in quotes and are cut when they are
long. For an app of the App Store the card says so and gives its developer's
team, because Apple signs those and the signature names nobody else. A garden on
another machine is named with that machine.

- **Allow** lasts until you remove it. In Settings, under
  **Apps Tendies may see and use, each for one garden**, every allowed app
  stands with its developer and its garden, and a press that removes it. That
  holds from the next look or action. One that Tend cannot read allows nothing,
  says so there, and leaves the others as they are.
- **Not now** leaves the app closed to that garden and every garden inside it, on
  other machines too. No new card asks for it until you next write to the Tendy
  or to a garden it stands in.
- **Closing the card**, or leaving it for a day, is Not now as well. The card of
  a snoozed garden has its day from the wake.

Each garden has at most one of these cards open, and a linked machine at most
three. A Tendy that needs another app of its garden meanwhile hears that one is
waiting. Whatever becomes of the card, everyone who waits for it gets a message, except
those on a machine that was unlinked, which Tend no longer reaches.
When the Tendy that raised it or the garden it asks for ends or moves to another
machine, or its machine is unlinked, the card is taken down and nothing is
allowed. Whoever still needs the app looks again, and a new card asks you.

**What counts as writing.** What you type or say to a Tendy in its chat, what you
say to Home over your other windows, and words you add to an answer. It counts
when you send it from Tend on the Mac or from a phone paired with it. Picking an
option, a comment on a page and something shared from the phone do not count. The
Mac keeps its own record and never asks a linked machine, so what you write at
another machine lifts neither a Not now nor a Stop.

A yes covers the garden it names and the gardens inside it on the same machine,
never the one above or beside it, and never a Tendy on another machine. So a
garden that spans two machines asks once on each. Home's yes covers Home's own
Tendy alone. A garden that moves to another garden or machine asks again, and
one that ends gives its apps back.

When a garden and one inside it have different answers about an app, the nearest
one holds. Not now on the inner garden closes the app there though the outer one
is allowed. Writing to it never opens the app by itself: the next time a Tendy
there needs it, a card asks you again for that inner garden.

Only your own answer on that card allows an app: in Tend's window on the Mac, or
on a phone you paired with that Mac, which shows the same card in full. Taking
an app out is done on the Mac. No Tendy can propose one, no gate setting lets it
through, and an answer sent from another machine is refused. The list stays on
the Mac.

An app is known by the identifier and the developer's team in its signature,
which Tend reads from the running program that owns the window. A copy with the
same name is another app. An app with no developer's signature, such as one you
built yourself without a certificate, cannot be allowed.

Apps you leave out in Settings are never listed, seen, used or opened, even when
they are also allowed. Tend's own windows are never open to a Tendy, so it
cannot answer for you there.

**What a yes gives away.** Think of it as handing over that app as you use it:

- A yes to your browser covers every window and profile of it, and everything it
  is signed in to. A page can still take text into a password field, or show a
  saved password when a Tendy clicks it. To test a site from a clean start,
  open the browser with an empty profile yourself. When a page has no rows, Tend
  cannot tell which of its fields is a password field. Text is typed only into a
  field that has a row, but a shortcut goes to whatever has the keyboard there.
- Terminal, Finder and System Settings each reach almost everything. So does
  iPhone Mirroring: through it a Tendy could open Tend on your phone and answer
  a card there as you.
- A yes to an app that runs scripts, such as Script Editor or a terminal, covers
  every program it runs.
- An app you allowed can make another one act, through its Services and Share
  menus. Tend checks the window it acts in, not what the app does next.
- A Tendy with a shell on the Mac can act outside this toolkit.
- A linked machine can start a Tendy on the Mac, inside a garden there too, and
  what you allowed that garden covers it. Link only machines you trust as you
  trust the Mac.

Tend also refuses to type while macOS reports secure keyboard entry.

## What the person sees

While a Tendy uses the Mac, a bar stays at the top of the main screen, over
every app and space. It names the Tendy and says which of two things it does:

- **In the background.** "Perilla is looking at Notes", or "Perilla is working
  in Notes in the background", with **Stop**. The person's pointer, keyboard
  and front window stay theirs.
- **Taking over.** "Perilla is using your computer: moving the slides into
  order", with **Take it back**. It uses your pointer for clicks, scrolls and
  drags. Text, keys, values and menu choices still go to the one app, never to
  whatever is in front. A green edge surrounds every screen. The
  person can also press Escape, except while a password field has the keyboard:
  macOS hides every key from Tend then, and the button still works. One Tendy at a time can take over. That Tendy
  stands on the desktop in its role's colours, whether or not Home's overlay is
  on. It flies to each thing it acts on in 120 ms, jabs at what it clicks, and
  types on a small keyboard of its own. All of that plays while the action runs,
  so it never slows one down. Each screen has a panel of its own for it, and it
  flies from one screen into the next. It follows the pointer through a drag. With Reduce
  Motion on it appears at each place instead. Its drawings come from
  [`draw.py`](../native/computer/acting/draw.py), which makes them out of the
  ones it wears in the window.

Many Tendies can work in the background at once, each with its own row and its
own Stop. A window belongs to the Tendy that acts in it. Others can look at it,
and are told who has it when they try to act.

Both end by themselves a minute after the Tendy's last action, which also frees
its windows. A row stays at least four seconds from when it first showed, and
two after the Tendy's last action or after it gave the computer back. It then
says what the Tendy did, such as "Perilla worked in Notes", and Stop on it still
works, even when pressed just as it leaves. Stop and Take it back refuse that
Tendy, and everyone inside its garden, everything on the Mac until the person next
writes to it. It makes no difference whether they were started before or after,
and every garden is inside Home. Words to a Tendy inside lift it for that one and
those inside its own garden, and for nobody else. A Tendy the stopped one starts
beside itself is outside its garden, so it is not held. A Stop holds when Tend
restarts. If Tend cannot read whom you stopped, the Mac is closed to every
Tendy until you write to it. The driver cannot take back a call it runs, so one
click or one drag already sent can still finish, but nothing more reaches an app a
second after Stop. A text goes in pieces of about 16
letters, each checked like an action of its own, so typing ends with the piece
under way, and the Tendy hears how many letters were sent. An action that
goes on for 0.8 seconds after it was stopped ends with the driver itself. When the
driver ends in the middle of an action in front, whatever ended it, the bar lets go
of a mouse button that is still down, so what was being dragged is dropped where the
pointer is. It leaves a button that you pressed last: from the first time a Tendy
takes over until it closes, the bar hears who presses the buttons, and keeps nothing
else of it. A reading reaches no app and gets three
seconds. Nothing else shortens a call: it has twenty seconds, also when nobody
waits for it any more. The others who use the Mac then look again. While a Tendy has the pointer, only the person's
own mouse and keyboard can press the bar: macOS marks events that a program
posts.

If the bar cannot be shown, nothing is done.

## On Linux

The toolkit also works on a Linux desktop, with the same card, bar, Stop and
tools. No release holds the Linux helper yet, so for now it runs only where
somebody builds it.

### Which desktops

It works in an **X11** session of Xfce, Mutter, Openbox or i3. Any other desktop
is refused before anything is seen or done, and the refusal says why and what the
person can do:

- **Wayland**, on every desktop. Wayland lets no program check which window takes
  a key right before the key is sent, so Tend could not keep to the allowed apps.
  The person can sign out and pick an X11 session, often called Xorg, if the
  sign-in screen lists one. Most new computers list none, and computer use does
  not work on those yet.
- **KWin, Cinnamon's Muffin, MATE's Marco and IceWM**, and any window manager
  that is not in the list above. Each has to keep every promise in
  [`promises.ts`](../native/computer-linux/desktop/promises.ts) first. Marco
  showed the bar only after two seconds, and Muffin lost it on another
  workspace.

### What a yes promises there

Linux programs carry no developer's signature, so the promise is weaker than on
the Mac, and the card says so:

> "Harbour" is the program an administrator installed on this computer, in the
> Debian package harbour. Another program running as you could still have put its
> own code into it.

X11 does not keep programs that run as you apart. Any of them can read
the screen, send keys and clicks to any window, and so press Allow on that card.
Turn computer use on there only if you trust all of them.

Tend reads the program file of the process that owns the window, as the X server
names it, and never what the window says of itself. An app can be allowed only
when an administrator alone can change that file and every folder above it, and
the system's own package list names its package. Tend reads the lists of Debian
and Ubuntu, Arch, and NixOS, where the app must be part of the system and not
only in the store.

These can never be allowed, and the answer says which it is:

- a program in the person's own folders, or in any place they can write to
- one that runs whatever it is given, such as Python, Node or a plain Electron
- one that was updated since it started, until it is opened again
- a Flatpak or a Snap, for now

### What differs from the Mac

- Tend's own helper sends the keys, not the driver. It holds the X server for a
  few milliseconds, checks the window and its program again, lends that window
  the keyboard and gives it back. Keys the person presses meanwhile are kept and
  handed to their own window.
- **Who pressed.** The X server names the device behind each press and key. What a
  program posts in the usual way comes from a device the server marks for that, so
  Tend tells it from your hand: only yours presses the bar while a Tendy has the
  pointer, and a button that your mouse holds stays down when the driver ends.
  Tend cannot tell a program that makes up a whole mouse or keyboard of its own.
  Linux lets only an administrator do that, or a program that was given
  `/dev/uinput`, as some remote control and key mapping tools are.
- **The picture.** Tend's own helper takes it, from the window alone and never from the
  screen. The Linux driver copies the screen when an app has a menu or a dialog open
  over its window, with whatever other app lies on top. So Tend never asks it for a
  picture, and drops one that comes in any of its answers. A menu or a dialog of the
  app is a window of its own, which the look names instead of showing. On a desktop
  without a compositor, the part that another window covers is grey, and the look
  says so.
- **The pointer in front.** The helper uses it as well, not the driver. It holds the
  X server while it checks whose the window is, that it is in front and that nothing
  lies over the point, and presses in that same moment, so no other window can come
  between. All the notches of a scroll go in one such moment. A drag takes half a
  second: its press is checked and made in one moment, what follows goes to the window
  that got the press, and the place where it ends is checked once more before the button
  is let go. When another window lies there by then, it is let go where it began.
- The Linux driver calls a line and a text area alike, so the helper asks the app
  itself, right before several lines are set, whether the field takes them.
- A shortcut that the desktop or another program takes is refused. So is typing
  while another program holds the whole keyboard, and a letter the person's
  keyboard has no key for.
- An app built on Chromium shows no rows if accessibility was off when it
  started. Close it and open it again. From behind it can also miss a shortcut of
  its own menu, though the keys arrive. The answer then says that no row changed.
- While an app has a dialog to open or save a file up, nothing is seen or done in
  any of its windows, as on the Mac. Tend knows GTK 3's by the name it puts on the
  window, Qt's by the names or the kinds of its parts, and the one of the
  desktop's portal by the program that draws it. The portal's closes the app it
  belongs to and any window it lies over. When an app has another dialog open and
  does not say what that is, nothing is done. A file picker that an app draws in
  its own page or window has no such mark, so Tend does not know it.

### What Flatpak and Snap need

A second round, with an answer to each of these before either can be allowed:

- **Whose the app is.** Its files belong to an administrator only when it was
  installed for the whole computer. One installed for the person alone can be
  changed by any program of theirs, and has to stay refused.
- **What names it.** The app's id and the remote it came from, read from
  Flatpak's or Snap's own records and never from the process, since a sandbox can
  show any path. The card has to name the remote, as anybody can run one.
- **What runs.** The process has to be traced to that app from outside its
  sandbox, by its control group or its mount, and an override that adds code to
  it has to be found.
- **Its dialogs.** Portals draw them in another program, which is the person's to
  answer.

## The tools

`computer.windows` lists the open windows, and an app you have not allowed by
name alone. `computer.look` returns one window
as a JPEG, at most 1280 pixels on its long edge, and as rows of what is in it.
A Tendy acts on a row by its `element`, or clicks and scrolls at a point of the
picture by `x` and `y` for something that has no row.

Chrome and apps built like it make the rows of a page only once a program asks.
When the driver says that a page is late, Tend waits three seconds and reads the
window once more before it answers. With several windows open, Chrome gives some
of them no rows of their page at all. The look then says that they are missing.
A Tendy can click there by a point of the picture, but the driver refuses that
when it finds something else at the point than the look had, such as another
window of the app. Taking over brings the window to the front first. Nothing is
typed at a point anywhere: the driver cannot tell then whether the field has the
keyboard, and the letters went elsewhere. That is left to you. A look also says
when the window is on another space, where an app can stop drawing and the picture may be old. When a window has no rows at all it says
why: the screen is locked, the app is starting or not responding, or the window
is a popup whose rows are in another one.

| Tool                | Does                                                                      |
| ------------------- | ------------------------------------------------------------------------- |
| `computer.open`     | Opens an app in the background.                                           |
| `computer.click`    | Clicks an element or a point, left or right, once or twice.               |
| `computer.type`     | Types one line into a field, by its row. The clipboard stays untouched.   |
| `computer.key`      | Presses one key or a shortcut, such as `["command", "s"]`.                |
| `computer.set`      | Sets a field, a slider or a pop-up menu.                                  |
| `computer.menu`     | Chooses from the app's menu bar.                                          |
| `computer.scroll`   | Scrolls under an element or a point.                                      |
| `computer.drag`     | Drags between two points. Only while taking over.                         |
| `computer.takeOver` | Puts later clicks, scrolls and drags in front, with the person's pointer. |
| `computer.giveBack` | Ends taking over.                                                         |

An action that was sent is not proof that it worked, and the driver says when
it could not tell. Some apps ignore input while they are in the background.
Chromium and Electron apps often drop keys sent that way. The answer then tells
the Tendy to look before it sends them again, and to try `computer.set` on a
field.

`computer.type` takes one line, in every field. The driver presses a Tab in a text
as the key, which could move on to another field, a password field among them, and a
line end as Return, which can send what stands there. Both are refused before
anything is typed. To send, to go on or to start a new line in a chat is an act of
its own, with `computer.key`. `computer.set` puts several lines into a text area,
where the driver writes the value and presses no Return, and refuses them everywhere
else. A search field may search as soon as it is set. After typing or setting, the
driver may press Space and Delete, so that the app counts its document as changed.

After typing, the answer goes by what the driver could tell of the
field. When it could not, the answer says that it is not known whether the field
took the text.

After a click, typing, a key, a set value or a menu, the answer also names the
rows of the window that are new, changed or gone since the last look, and any
window that app opened, so a look is often not needed. A reading after an action
that takes more than two seconds is given up, and the answer says so. A window that
was that slow then, or could not be read, is not read after the next action, since
everyone waits behind it, until a reading or a look was quick again. What the driver itself
says of new windows is left out, since it names windows of any app. Those rows
carry no element, so only a look gives something to act on. When the person
closed the app to the Tendy meanwhile, the answer says only that the action was
sent.

Right before each look and each action the bar's own process reads whose the
window is, afresh, and no answer means no. An
Open or Save panel can show any file, so while an app has one up on the space you
see, nothing is seen or done in any of its windows: the person chooses in it or
closes it. Tend
knows such a panel by the name AppKit gives it, `open-panel` or `save-panel`, and
by Apple's program that draws it, whichever process owns its window. It judges
before each look and action, and again after each reading. A reading taken with
a panel up is dropped. When the app does not say, or its window is on another space,
the driver is asked about that one window and the sheets on it, and when that does
not tell either, nothing is seen or done. A panel that is a window of its own on
another space is not noticed there. What it lists is still not read, but the app's
other windows there can be used meanwhile. An alert and any other dialog of the app stay usable. A file picker that an
app draws itself has no such name, so Tend does not know it. Another panel that
macOS draws stops the window under it, and another app's only when it covers the
whole window. While taking over, a click, a
scroll or either end of a drag that another window would catch is not sent. Tend
places the point in the window where it is now, and macOS says which window of
any layer would take the pointer there. Only the bar's own windows and the
driver's drawings are passed over. Nothing is chosen from the Apple menu, which
is known by its place in the menu bar.

A role that carries the toolkit also has its skill, `the-persons-screen`, which
says when to look and how to prove a change in the person's own window.

## How it works

The driver is [cua-driver](https://github.com/trycua/cua), an MIT-licensed
program Tend ships beside the daemon in the Mac app. The
[packer](../apps/pack/src/mac-driver.ts) pins its version and digest, and a
release signs it with Tend's own certificate. Tend starts it on first use, talks
to it over MCP on its standard input and output, and closes it after five
minutes without a call. Its telemetry and update check are turned off. A Tendy
holds only the tools above, never the driver's own.

The [toolkit](../toolkits/computer/index.ts) runs on the Tendy's machine and
hands the call to the Mac over the link, with the Tendy's id and nothing else
about it. The Mac reads its name and colours from its own list of Tendies.
[`mac.ts`](../toolkits/computer/mac.ts) holds who uses the Mac now, checks what
the person allowed, and is the only code that sends anything to the driver. A
linked machine speaks only for the Tendies it hosts, and can run only the tools
a toolkit keeps for toolkits. A look or an
action it asks for raises no card. When one is needed, the Tendy's machine asks
again with a call that may raise it. A broken link fails the call. Tend's role checks
and Safety apply as usual.

Only the Mac app bundles the [helper](../native/computer/Main.swift), beside
the daemon. It checks that its direct parent is the adjacent daemon. It takes
a JSON request on stdin, opens no listener and writes no file.

`bar` shows the rows above and says when one is stopped, until its input closes.
It also answers whose a window is, by the signature of the program that owns it,
whether that app is from the App Store, and whether it is Tend or an app the
person leaves out. It brings a window to the front when asked, says whether a
panel lies over it and whether a pointer would reach it, and what an app's menus
are called. It lets go of a mouse button that the driver held when it ended. `grants` asks for Screen Recording and
Accessibility, and names what is missing and what helps. The other four actions
serve Home's overlay.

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
name it. Only two actions prompt. `grants` does when computer use starts. `allow`
does with `hearing` for Microphone and Speech Recognition, and with `seeing` for
Screen Recording and Accessibility. With no sense it only reads. Tend calls it,
and names what macOS refused, when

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

- `bun test toolkits/computer apps/daemon/src/compose-computer.test.ts apps/daemon/src/compose-allowed-apps.test.ts`
  exercises the card, access, both modes, Stop, failures, and two linked
  machines using one Mac, with a stand-in for the bar and the driver.
- `bun run test computer` on Apple silicon builds the helper and checks its
  own logic without capturing the desktop or posting events.
- [`run.sh`](../native/computer-linux/desktop/run.sh) tries one Linux desktop in
  Docker, such as `run.sh promises debian openbox`, with the real toolkit, driver
  and helper.
  [`combinations.ts`](../native/computer-linux/desktop/combinations.ts) lists
  them all. GitHub runs one X11 and one Wayland desktop of each distro on a
  change, and all of them each night.
- `bun run test driver` holds the stand-in to the driver Tend ships. It runs in
  CI, on GitHub's Macs only, and is refused anywhere else, so no test starts
  the driver on a person's Mac.
- Still to be tried on a real Mac: a click in front with the Dock showing, an app
  from the App Store, and a window while it is being shared, since the badge that
  macOS draws on it may count as a panel.
