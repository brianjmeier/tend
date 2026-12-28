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

That holds for Home's Tendy over your other windows too. What it watches, what
goes with the words you say over an app, and the pictures it takes with
`overlay.look` come only from windows of apps you allowed for Home. It is the
same list, the same card and the same check.

On macOS 27 and later, Settings has **Keep Tend over your other apps out of
screen recordings and screens you share**, on until you turn it off. While it is
on, Home's Tendy over your other windows stays out of screen recordings and
screens you share, and so do the bar, the green edge and the Tendy on the
desktop while a Tendy uses your computer. Nothing Home says and no card shows
beside Home's Tendy until its window is kept out; when the window cannot be kept
out, the chat says so and Tend tries again. The bar is kept out once Tend tells
it so, with each thing it shows; when that does not reach it, the bar shows in
recordings. The bar holds only who uses your computer, what for in the Tendy's
own few words, and Stop or Take it back. Turn the setting off to film Tend at
work, as for a demo: Home's Tendy follows at once, and the bar with the next
thing it shows. When Tend's window has not read the setting as on by the time
it makes Home's Tendy's window, as when it could not reach its daemon, that
window starts out shown in recordings, and nothing Home says and no card shows
until the setting is read, so for that time a recording can show Tendy alone.
On older macOS, or on a Mac whose version Tend cannot read, the setting is not
there, and Home's Tendy and the bar show in recordings and shares; Tend's log
says when it could not read the version. Tend's own window is never kept out.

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

Turning on watching allows no app. While Home may see none, Tendy says so once,
beside itself: "I can't see any app yet. Ask me about one, and a card asks you."
It says it again when you turn watching on anew or take the last app back. Watching and
speaking never raise a card. Only a look at an app Home names does.

When you remove an app, or leave one out, whatever was read of it and still waits
for Home is dropped, also what a program was given and had not read when it ended.
The words you said beside it stay, without what was on the screen. What Home has
read already cannot be taken back.

Tend may not be able to drop it at once, as when Home is on a machine that is out
of reach or runs an older Tend. The app is taken back all the same, and Settings
says what is left to do. Tend keeps trying. Until it is done, watching tells Home
nothing, and your words go with only the name of the app. A picture Home takes with
`overlay.look` still shows the apps you allow now. What still waits also loses the
screen when Home moves to another machine, and when the linked machine it runs on
starts again.

When another program takes over Home's conversation, Tend leaves what the screen
showed out of the history it hands over. What Home itself said about it stays, and
so does what the first program wrote down for the next. The chat keeps a row for
each screen Home was shown, and those rows go along when Home moves or is copied.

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
built yourself without a certificate, cannot be allowed. Nor can a web app
installed from Chrome, which Chrome signs without a developer: use the page in a
browser window instead.

An app may update itself while it runs, as Chrome does. Its file is then another
one than the program that runs. It is still the app you allowed when macOS says
that the running program was signed as that app by that developer, and the new file
is signed the same way. When something else lies there, or nothing, Tend cannot
tell whose the program is. It leaves the app alone, and the Tendy tells you that
the app changed on disk and to start it again. macOS before 14.4 cannot answer
that, so there every updated app has to be started again.

Apps you leave out in Settings are never listed, seen, used or opened, even when
they are also allowed. Tend's own windows are never open to a Tendy, so it
cannot answer for you there.

**What a yes gives away.** Think of it as handing over that app as you use it:

- A yes for Home also covers watching. While you have watching on, Home gets the
  title and text of that app's window whenever it is in front.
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
every app and space. The bar fits the available screen width and stays the
same size across short and long messages. Stop and Take it back stay at the
right edge. A line moves up when the one above it leaves. Longer messages
end in "…" and VoiceOver reads them in full. Each line names the Tendy and
shows what it is doing.

- **In the background.** "Perilla is looking at Notes", or "Perilla is working
  in Notes in the background", with **Stop**. The person's pointer, keyboard
  and front window stay theirs.
- **Taking over.** "Perilla is using your computer: moving the slides into
  order", with **Take it back**. It uses your pointer for scrolls and drags. A
  click uses it only for the row of a web dropdown or a second click where
  Tend saw the first do nothing. All other clicks, text, keys, values and menu choices go
  to the one app, never to whatever is in front. A green edge surrounds every
  screen. The
  person can also press Escape, except while a password field has the keyboard:
  macOS hides every key from Tend then, and the button still works. One Tendy at a time can take over. That Tendy
  stands on the desktop in its role's colours, as big as the overlay draws Home.
  When it is Home and the overlay shows it, it is the overlay's own Tendy: it
  comes out from where the overlay shows it, and goes back there once you have
  the computer again, so one Home stands on the screen. Any other Tendy, and
  Home with the overlay off, comes out from under the bar. It flies to each thing it acts on in 120 ms, jabs at what it clicks, and
  types on a small keyboard of its own. All of that plays while the action runs,
  so it never slows one down. Each screen has a panel of its own for it, and it
  flies from one screen into the next. It follows the pointer through a drag. With Reduce
  Motion on it appears at each place instead. Its drawings come from
  [`draw.py`](../native/computer/acting/draw.py), which makes them out of the
  ones it wears in the window.

Many Tendies can work in the background at once, each with its own row and its
own Stop. A window belongs to the Tendy that acts in it. Others can look at it,
and are told who has it when they try to act.

Work in the background ends by itself a minute after the Tendy's last action. Taking
over lasts for a whole job: while the Tendy's turn runs, and at most five minutes after
its last action. It ends with that turn, and with the bar and the green edge, whatever
closed them. While the Tendy waits for you or for another Tendy, it too ends a minute
after the last action. Either end frees the Tendy's windows. A row stays at least four
seconds from when it first showed, and two after the Tendy's last action or after it
gave the computer back. It then
says what the Tendy did, such as "Perilla worked in Notes", and Stop on it still
works, even when pressed just as it leaves. Stop and Take it back refuse that
Tendy, and everyone inside its garden, everything on the Mac until the person next
writes to it. It makes no difference whether they were started before or after,
and every garden is inside Home. Words to a Tendy inside lift it for that one and
those inside its own garden, and for nobody else. A Tendy the stopped one starts
beside itself is outside its garden, so it is not held. A Stop on Home closes the
pictures it takes with `overlay.look` too. Watching has a switch of its own, which
Stop leaves as it is. A Stop holds when Tend
restarts. If Tend cannot read whom you stopped, the Mac is closed to every
Tendy until you write to it. The driver cannot take back a call it runs, so one
click or one drag already sent can still finish, but nothing more reaches an app a
second after Stop. A text goes letter by letter where the driver presses keys, as in a
browser, and in pieces of about 16 where it writes into the field itself. Each is
checked like an action of its own, so typing ends with the piece under way, and the
Tendy hears how many letters were sent. An action that
goes on for 0.8 seconds after it was stopped ends with the driver itself. When the
driver ends in the middle of an action in front, whatever ended it, the bar lets go
of a mouse button that is still down, so what was being dragged is dropped where the
pointer is. It leaves a button that you pressed last: from the first time a Tendy
takes over until it closes, the bar hears who presses the buttons, and keeps nothing
else of it. A reading reaches no app and gets three
seconds. Nothing else shortens a call: it has twenty seconds, or longer for a look, also when nobody
waits for it any more. The others who use the Mac then look again. While a Tendy has the pointer, only the person's
own mouse and keyboard can press the bar: macOS marks events that a program
posts.

If the bar cannot be shown, nothing is done.

## The tools

`computer.windows` lists the open windows, and an app you have not allowed by
name alone. `computer.look` returns one window
as a JPEG, at most 1280 pixels on its long edge, and as rows of what is in it.
A Tendy acts on a row by its `element`, or clicks and scrolls at a point of the
picture by `x` and `y` for something that has no row. A look usually takes
at most 32 seconds.

With `text: 1` a look returns the text of the whole window in place of the picture
and the rows, from the top on, however far the window is scrolled. In a browser that
is the text of the page, and in any other app everything but the menus. Each row of a
table is one line. A long text comes in parts of at most 30,000 characters, and the
answer says which number to ask for next. All parts are of one reading. Tend does not
keep that reading for good, and once it is gone the Tendy hears to start again at 1.
Tend leaves a field's text out of the rows and text it reads when the app marks it as
a password field.

The text can end before the window does: when the time is over, after 10,000 rows,
after twenty parts, or when the app stops answering. The last part then says so. When the
time was over, `find` reaches no further down either. When the app stopped
answering, the Tendy hears to read again in a moment, and otherwise to make the page
shorter with the page's own search, filter, pages or sorting. A page that builds only
the rows in view gives only those, so there it scrolls and reads again.

Chrome and apps built like it make the rows of a page only once a program asks.
When the driver says that a page is late, Tend waits three seconds and reads the
window once more before it answers. With several windows open, Chrome gives some
of them no rows of their page at all. The look then says that they are missing.
A Tendy can click there by a point of the picture, but the driver refuses that
when it finds something else at the point than the look had, such as another
window of the app. Taking over brings the window to the front first. A refused
click stays refused even when the page has no rows. Nothing is
typed at a point anywhere: the driver cannot tell then whether the field has the
keyboard, and the letters went elsewhere. That is left to you. A look also says
when the window is on another space, where an app can stop drawing and the picture may be old. When a window has no rows at all it says
why: the screen is locked, the app is starting or not responding, or the window
is a popup whose rows are in another one.

The overlay's chat has the keyboard while it is open. When a Tendy that has taken
over clicks, or writes, presses a key or chooses from a menu in the app beneath, or
opens that app again, the chat lets go of it and stays open. Once you have pressed in its box
or put anything there, it keeps the keyboard until you send or close it, however
long you think, also while Tend's own window is in front. What the Tendy wanted is then
refused, and it hears that you are writing.
The chat keeps the keyboard too while another field, a menu or a picker is open there, while
the cursor is in the find bar, while you dictate, and for five seconds after you opened the chat, sent from it or pressed
anything else in it. The Tendy then hears to try again in a few seconds, as it does when
the chat does not answer within a second. While something else has the keyboard over the app in front, such as
a search of macOS, nothing is sent and no window comes forward, and the Tendy hears to
wait. When you clicked the desktop or went to another app while the Tendy's window still
lies on top, it hears to click that window first. When the open chat has lost the keyboard, its box says "Press
here to type". The shortcut that opens the chat gives it the keyboard back as well.
When the chat closes, the keyboard goes back to your app. If macOS does not do that, a
note beside Tendy says so.

| Tool                | Does                                                                    |
| ------------------- | ----------------------------------------------------------------------- |
| `computer.open`     | Opens an app in the background.                                         |
| `computer.click`    | Clicks an element or a point, left or right, once or twice.             |
| `computer.type`     | Types one line into a field, by its row. The clipboard stays untouched. |
| `computer.key`      | Presses one key or a shortcut, such as `["command", "s"]`.              |
| `computer.set`      | Sets a field, a slider or a pop-up menu.                                |
| `computer.menu`     | Chooses from the app's menu bar.                                        |
| `computer.scroll`   | Scrolls under an element or a point, and shows the window after it.     |
| `computer.drag`     | Drags between two points. Only while taking over.                       |
| `computer.takeOver` | Brings the window to the front for later clicks, scrolls and drags.     |
| `computer.giveBack` | Ends taking over.                                                       |

A scroll goes by about a screen unless the Tendy gives a number of `notches`. The
answer says how far it went when the driver measured that, and otherwise that Tend
cannot tell. It also holds the picture and the rows after the scroll, without the
rows known to be out of view.

An action that was sent is not proof that it worked, and the driver says when
it could not tell. Some apps ignore input while they are in the background.
Chromium and Electron apps often drop keys sent that way. The answer then tells
the Tendy to look before it sends them again, and to try `computer.set` on a
field.

The driver presses a row once, however many clicks it is asked for. So a double
click on a row goes to its place in the latest picture. A row without one, such as
one that is scrolled out of the window, is refused until a look shows it. So is one with
something else over its middle, such as a header that stays while the rows scroll, or
another window of the app.

Chrome and apps built on it can give an old answer about what lies at a point.
Tend compares the target with one edge of the page and checks both again.
A late reply from a sidebar can make a covered button look clear. If that
edge is busy, Tend can try a different edge on the next attempt. After
the comparison arrives, Chrome has up to 1.5 seconds to name the target.
Tend then checks the same edge again. At the target, Chrome must report
the comparison and then the same target again. A repeated answer alone
cannot confirm a click. The check takes about four seconds on a responsive
page. All these checks share the same five-second limit.
Tend lets earlier replies from that app clear before a new check. This
usually takes up to 3.6 seconds. After an unconfirmed comparison, two
unanswered checks or a check within a nested page, the pause is ten
seconds. A new request waits only for the time still left. Stop cancels
the wait. Tend checks the window and target afresh before acting.

Tend checks the target against the latest look even when the window is
visible, since a banner can cover a button. If the answer is missing or the
target has changed, Tend refuses the click. When a single drawing fills
the page, there may be no way to confirm a point. A single click by
element uses the app's own action instead.

`computer.type` takes one line, in every field. The driver presses a Tab in a text
as the key, which could move on to another field, a password field among them, and a
line end as Return, which can send what stands there. Both are refused before
anything is typed. To send, to go on or to start a new line in a chat is an act of
its own, with `computer.key`. `computer.set` puts several lines into a text area,
where the driver writes the value and presses no Return, and refuses them everywhere
else. A field of one line may be confirmed as soon as it is set, as if Return was pressed
there, so a search runs and a message may be sent. After typing or setting, the
driver may press Space and Delete, so that the app counts its document as changed.

Right before it types into a field, sets one or presses a key in one, Tend holds the
field against its row in the Tendy's look. The check goes by place, kind and name. If
they differ or cannot be read, nothing is written, and the Tendy hears to look again,
after it has scrolled a field into view that is out of it. A long text goes in piece by
piece. Before each further piece the check goes by the field the text began in, wherever
its page has moved it, and by its kind. A field that takes a password is left to the
person at any time.
A dropdown of a web page is set by the name of its option only while its app is in
front. Otherwise the Tendy takes over and clicks it, or leaves it to the person.

While an app is in front, you may be typing in it. In an app you are using, in any of its
windows, a Tendy takes over before it writes, presses a key, clicks, chooses from a menu or
opens the app again, and hears so. Until then it can look and scroll there. This holds for
every click, since the driver decides only during a click whether it uses a pointer. While
you write in Home's chat, the app beneath the chat counts as the one you are using. An
app stays in front after the Tendy gives the Mac back, so for its next click there it takes
over again. When Tend cannot tell which app is in front, all of this holds too.

While an app keeps macOS's secure keyboard entry on, as it does while you type a
password, nothing goes into any field on the Mac. The Tendy hears to let you finish and to
click nothing until then, or to ask you to quit an app that keeps it on without a password.
One that has taken over hears to click the field it wants first, since a login page can
have its cursor in the password field. When the app the Tendy works in was left with it on,
and its page has the cursor in no field, a click into the next field ends it, and the Tendy
hears that.

Before Tend sets the value of a field in a web page, it gives that field the keyboard of
its page, and then holds the field against the look once more. In Chrome, and in apps
built on it, the app stays where it is. Safari and other apps that show pages have to
come to the front for it, so there the Tendy has to take over first, and setting a value
then brings the window to the front. When a field does not take the keyboard, nothing is
written, and the Tendy hears to click it first.

After a value was set, Tend reads the field once more, for less than a second. The
Tendy hears that it holds the value, or what it holds instead and to set it again. When
it cannot be read, the answer says that it is not known.

After typing, the answer goes by what the driver could tell of the
field. When it could not, the answer says that it is not known whether the field
took the text. One such case: with macOS's "Add full stop with
double-space" on, a page that stalls while text is typed can turn two of its
spaces into ". ".

Before the first letter and each later letter sent by key, Tend checks what
has the cursor. It does the same for a key that types a character, including
with Shift or Option, and for paste. If the field takes a password or Tend
cannot read its kind, it sends nothing more. You can still use navigation
keys and shortcuts such as Command-S when secure keyboard entry is off.

Tend relies on the app to identify password fields. An app can report an
ordinary text field when you turn on Show Password.

A letter sent by key waits up to 0.7 seconds for the previous one to appear.
If the cursor has moved, the Tendy hears where it went and can continue by
the next field's row. A covered page can report the move late, so typing
continues there while the app still reports an ordinary field.

When typing stops early, Tend reads the field back for up to two seconds.
If the field holds everything sent so far, typing can continue. Otherwise,
once the field settles, Tend reports the count and the missing text only
when every possible reading agrees. Repeated letters or a late letter from
an earlier call can leave several possible counts. In that case the Tendy
hears what the field holds and how much was sent at most. If the field
cannot be read or is still changing, it hears to check before typing more.
When letters went in by keys, Tend also reports where the cursor went.

After a click, typing, a key, a set value or a menu, the answer also names the
rows of the window that are new, changed or gone since the last look, and any
window that app opened, so a look is often not needed. A menu can also be chosen in a
window that the Tendy has not looked at. The answer then names only the windows that
opened, and says that what changed in the window was not read. A reading after an action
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
whole window. While taking over, most clicks go to the app itself, so a window over
the point does not catch them. A click on a web dropdown by its row uses the
person's pointer. Tend never retries a refused click. If a Tendy asks for a
second click at the same place, with the same button and as often, it goes
with the pointer only if the first was sent and Tend saw no change.
A ticking clock and other changes that happen on their own do not count.
Tend stops a pointer click, a scroll or a drag if another window would
catch the pointer at the start or the end. When that is
Home's Tendy, alone or with its line or chat, the Tendy hears so, and to choose another
point or ask you to put that away or drag it aside. Only
for a click with the real pointer, dropdowns of web pages among them, a small gap
stays open: a window that comes up
in the moment between this check and the press can still catch it. Tend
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
Each line it is sent says whether to keep its windows out of screen recordings
and shares, as the setting above is on and listed.
It also answers whose a window is, by the signature of the program that owns it,
whether that app is from the App Store, and whether it is Tend or an app the
person leaves out. It brings a window to the front when asked, says whether a
panel lies over it and whether a pointer would reach it, and what an app's menus
are called. It lets go of a mouse button that the driver held when it ended. `grants` asks for Screen Recording and
Accessibility, and names what is missing and what helps. The other actions
serve Home's overlay.

| Action   | Takes                                                                                       | Answers                                                                                                                                                                                                                                                                                                      |
| -------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `glance` | `allowed`, identifiers with their developer's team, and `exclude`, app names and bundle ids | `seen`: a 16×16 grey fingerprint of the front app's window, whose it is by its signature, its title and up to 4 KB of its accessibility text, with secure fields skipped. `named`: only the name of the app in front, when it is not allowed. `hidden`: nothing, when it is left out or has a file panel up. |
| `still`  | the same, and `pid`                                                                         | Whether that app may still be seen, with no file panel up.                                                                                                                                                                                                                                                   |
| `shot`   | the same                                                                                    | A JPEG of the main display with only the windows of allowed apps, whose they are, and the app in front when it is not allowed. The rest is plain. Its long edge is at most 1280 pixels.                                                                                                                      |
| `app`    | `name` and `exclude`                                                                        | The signature of the app with that name, so that the card can ask for it.                                                                                                                                                                                                                                    |
| `listen` | `hints`, the wake words the person chose                                                    | One line of JSON at a time until stdin closes or SIGTERM.                                                                                                                                                                                                                                                    |
| `allow`  | `senses`, any of `hearing` and `seeing`                                                     | What macOS allows now: Screen Recording, Accessibility, Microphone and Speech Recognition.                                                                                                                                                                                                                   |

**The daemon decides what Home may see.** Right before each picture and reading it
works out Home's allowed apps with the function computer use goes by, and gives
the helper that list. The helper reads the signature of every program with a
window, and takes only the windows whose signature is on it. It says whose they
were, and the daemon judges those signatures again by the list as it is then. The
page never says which app is in front: it gets a number for each reading, and
sends that number back.

What is left out beats what is allowed. The helper places a process by its app, or
by its program's path when macOS does not list it as a running app. While any
app is excluded, a process it cannot place is left out too. An app with an Open
or Save panel up is not shown. The helper looks at the windows, their owners and
the panels again after the picture, and drops it when one of them changed.

The picture is put together from the allowed windows alone, so the menu bar, the
Dock, notification banners and the desktop are not in it. That takes macOS 14.2.
On macOS 14.0 and 14.1 the picture is refused, and so is reading an allowed app, so
watching turns itself off when one comes to the front. The refusal says why.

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

`glance`, `shot` and `listen` never prompt. Without a grant they need they fail
and name it: Screen Recording and Accessibility for the first two. Only two actions prompt. `grants` does when computer use starts. `allow`
does with `hearing` for Microphone and Speech Recognition, and with `seeing` for
Screen Recording and Accessibility. With no sense it only reads. Tend calls it,
and names what macOS refused, when

- setup or a switch in Settings turns watching or listening on,
- the person says "start watching", before that setting is written,
- the person first presses to talk, for the microphone, and then, in the
  overlay's chat, for Screen Recording and Accessibility if the window beside
  their words cannot be read.

The wake word and the watch loop try again quietly in the background and
never prompt. Home's `overlay.look` never prompts either, because nobody may
be at the Mac when Home looks: it reads the grants and names what is missing.

### Through the daemon

The overlay reaches the helper through the Mac's daemon, never the shell.
A daemon with no helper beside it refuses in words.

- `overlay.glance` reads what is in front once, and gives the page that reading
  with its number. `overlay.allow` runs the action of the same name once.
- `overlay.tell` and `overlay.speak` take that number: the first for what the
  watch loop saw, the second beside the person's words. The daemon judges the
  reading again, then sends `overlay.screen` or `overlay.say` to Home.
  A number it no longer knows counts as nothing seen, and the words go alone.
- `overlay.forget` drops what of the screen still waits for Home, once Home may
  see less than before.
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
  settings changed. It also tells the page to hide Home's Tendy while computer
  use draws it out at work, and to show it again; on its next call the page
  says it did, and where Tendy's feet stand on the screen, which it reads from
  the window with `overlay_seat`. A page that has not done so within a second
  is not waited for. `overlay.there` says whether Tendy is on
  the screen.
  While Tend is hidden the page neither watches nor listens for the wake
  word, and it goes on with both when Tend is back. The time limit on
  watching runs on meanwhile and turns watching off when it ends.
- `overlay.screen` sends Home what the watch loop saw. It lands in Home's
  talk as a `screen` row, never as the person's words.
- `overlay.say` sends Home the person's spoken words with the front app and, when
  Home may see it, its window title and its text. While the link to Home is down
  the words are kept to be sent later, without the title and the text. They land as two rows: the words as the
  person's own, then a `screen` row Home reads as the screen's. When an
  excluded app or Tend itself is in front, the words go alone.
- `overlay.look` is the one overlay call a Tendy makes, and only Home's own
  Tendy holds it. It returns a fresh `shot`, marked as the screen's, for when
  the text beside the words is not enough. With the name of an app Home may not
  see, it raises the card. Without one, it says which app is in front and that
  Tendy can ask for it. It runs on the Mac the person
  sits at, wherever Home lives. It refuses while your Stop holds Home, while the
  overlay is off or Tend is closed or hidden there, when the excluded apps cannot be read, without
  Screen Recording, or when that Mac does not answer. A picture is dropped
  when any of the first three, or either list of apps, changed while it was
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
  on it opens the chat at that reply, but not in its first half second. Replies from before the overlay first
  read Home's talk never pop up. After words sent from the overlay, what
  Home says later shows there too: the last words of each turn that mail or an
  answered card woke, once the turn ends. Mail is what a Tendy writes, what
  became of a Tendy, or a listener Home set, and never Tend's reminder of Home's
  own work. A turn that only the watch loop woke shows nothing. Home's reply to
  your latest words shows wherever you wrote them. Only later news and cards stop
  once you write to Home from Tend's own window or the phone. The bubble also says when something said
  aloud was refused, or went to Home without the screen, and when watching
  ended because macOS would not allow it. It stands under the words or the
  reply, or alone, until it is dismissed the same way, the person says the
  next thing, or watching works again. Words refused or sent without the
  screen say so each time.
- **A card over your other windows.** A card that Home or any Tendy in it raised after
  words you sent from the overlay shows in the bubble as well, such as "Perilla
  asks: Which footer?", and says when another waits. It shows while computer use draws
  Home out at work, too, beside the place Home left. When Home also said something,
  the one that came last shows, and the other once that one is put away. Putting either
  away gives your app the keyboard back at once, whatever shows next. When that fails, a
  note beside Tendy says so. A press opens
  the chat with that card above it. It is the same card as in Tend and on the phone.
  The line and the card take no press in their first half second, nor does a card
  that has just changed, its links included. A click on the line that comes too soon
  gives your app the keyboard back as well. The card that came first has its line
  first, one at a time, each with its own. One that is answered anywhere is gone here
  at once. Putting the line away, or Skip, leaves the card waiting in
  Tend, also after a reload. A question that your message to Home would answer also
  stays in the chat. Once you write to Home from Tend's own window or the phone, only
  Home's own cards stand in its chat. No Tendy can press it with computer use, as
  with every window of Tend.
- **Screen shares.** These lines and cards, and Home's replies, stand over your other
  apps. Where **Keep Tend over your other apps out of screen recordings and
  screens you share** is off, or not there on older macOS, others see them too
  when you share or record your whole screen.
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
  own logic without capturing the desktop or posting events. `bun run test computer
types` only has Swift type-check it, which takes seconds. CI runs that on GitHub's
  Mac for every change, also when a person's Mac ran the checks, since a newer Swift
  there lets through what GitHub's gives up on.
- `bun run test driver` holds the stand-in to the driver Tend ships. It runs in
  CI, on GitHub's Macs only, and is refused anywhere else, so no test starts
  the driver on a person's Mac.
- Still to be tried on a real Mac: a click in front with the Dock showing, an app
  from the App Store, and a window while it is being shared, since the badge that
  macOS draws on it may count as a panel.
