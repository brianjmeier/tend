# GPT-6 Astra, first round

1. **The three biggest problems, worst first**

   **Switching makes the recipient too easy to misread.** Frequent switchers sending short instructions hit this hardest, especially with the keyboard open. In all three pictures, moments 4–5, the full recipient name is mostly carried by the message placeholder; the top labels truncate, and the corner mascot becomes Send during typing. “Tuesday works” could go to the wrong Tendy. Smallest fix: keep a full, persistent recipient label immediately above the input, including while typing. Preserve a separate draft per Tendy.

   **Attention signals compete without explaining their relationship.** Someone returning to work sees “Needs you 6” on the list, amber counts on faces, “Needs you, inside” in Harbour Walk, and a question above the composer. In Shelf, moment 4, Trail Photos appears twice while Harbour Walk’s own question remains pinned below. It is unclear which counts include children and which action resolves what. Smallest fix: define amber counts as unanswered questions, explicitly label child requests “Trail Photos asks,” and combine its request and navigation into one row.

   **Switching back has no clear reading contract.** People alternating between long replies and status checks need to recover their place. Above, moment 2 opens partway through a page; Below, moment 4 puts board content after the exchange; Shelf, moment 2 reserves space even during a long read. Smallest fix: returning to a Tendy restores its exact reading position. New messages get a “Latest” button rather than moving the viewport. Board access must not disturb that position.

2. **Use a compact board launcher, with a separate board view.**

   Shelf gives status lookup a predictable entrance, but its permanent horizontal card row costs reading space and adds another sideways gesture. In Shelf, moment 2, a single “The plan” chip occupies an entire strip.

   Replace that strip with one fixed, full-width button beneath the faces: **“Board · 2 waiting for tiles”** or **“Board · 9 of 12 sections done.”** Opening it presents a full-height board sheet, initially showing all cards in a vertical stack. Remember its scroll position separately. Close or swipe down to return to the untouched conversation. Cards can expand within the board for diagrams and longer tables.

   The script’s counts do not settle this: they omit discovering the entrance, interpreting truncated labels, recovering position, and correcting mistakes. Above hides access behind tapping the current face; Below makes status lookup depend on reply length.

3. **The fold holds at 3, strains at 8, breaks at 20.**

   At **3**, every destination can remain visible and the spatial relationship is understandable.

   At **8**, some faces leave the screen. The first thing to break is the promise that every conversation visibly flies into its own destination. Truncation also weakens recognition.

   At **20**, the face row becomes a search task. Latest-first reordering also makes “next page” unstable if it changes during use.

   Freeze page order while inside conversations. Keep the list as the primary chooser; horizontally reveal the active face. Animate only visible destinations, without implying that offscreen faces remain spatially traceable.

4. **Give system navigation priority.**

   On phones with edge-back navigation, the leading-edge swipe belongs to Back. Page swipes should begin inside conversation content and require clear horizontal intent.

   Swipes beginning on the face row scroll that row only. Shelf adds a third interpretation immediately beneath it; remove that horizontal shelf. Diagrams that pan horizontally must own gestures within their bounds. Provide face taps for every page-switching action; never require swiping.

5. **Remove the duplicate child listing.**

   In Shelf, moment 4, “Trail Photos stopped…” and “Gardens → Trail Photos” lead to the same child. Keep one row with its request, status, and navigation.

6. **Test what the pictures cannot show.**

   Watch people switch among eight Tendies with the keyboard open, interrupt a long read to inspect the board, then return. Measure wrong-recipient sends, lost drafts, reading-position recovery, accidental back/page gestures, and whether they understand parent versus child question counts. Test keyboard-reduced space, large text, screen-reader navigation, and whether the folding animation helps recognition or merely delays entry.

# GPT-6 Astra, second round

1. **The active Tendy is still too easy to misread.** The faces look similar, names are clipped, and the selected underline is weak. “To Harbour Walk” helps once writing starts, but not while reading or deciding to reply. **Smallest fix:** keep “To [full name]” visible in the composer even when empty, and give the selected face a stronger outline.

   **Remembering the reading position doesn’t identify what arrived.** “Earlier in this conversation” and “New words” tell me there is history and an update, but not where the unread passage begins. This matters when returning to a long reply: preserving my place and finding the update are separate needs. **Smallest fix:** put a persistent “New since your last visit” divider at the first unread passage; make “New words” jump there, rather than straight to the bottom.

2. **Keep the line and separate board.** For someone who likes “all of a Tendy on one page,” the attraction is likely continuity and easy access. Putting a growing board above the words makes the distance between the conversation and its context unpredictable. Opening at the last words also hides the board’s existence.

   Make the line’s purpose explicit: a small “Board” label alongside the Tendy’s standing. Keep the sheet visibly attached to that Tendy and preserve both reading positions. That gives one identifiable home without making every conversation a long mixed scroll.

3. **The board is now less discoverable.** “Everything up to the floor is planned” reads as a status message; the chevron says it opens something, but not that it contains the whole board. The explicit label fixes this.

   **The two attention signals still need watching.** Amber questions and green new-speech dots now have distinct meanings, but twenty faces remain a dense field of signals. The semantic rule is better defined; the visual competition remains. Don’t add another count or badge to that strip.

# GPT-6.3 Astra, through Claude Code

## 1. The three worst problems

**1. People can answer a question without knowing whether they’ve answered it.**  
In 07, immediately above “Message Choir Tour,” the Tendy asks whether to book the train. Someone typing “Yes, book it” may reasonably expect the question to clear. In 05, answering is a separate operation. The distinction matters most when the answer authorizes something.

**Fix:** Give the question strip an explicit **Answer** action. Opening it and choosing “In my own words” should put the existing composer into a visibly different “Answering: Book the 14:10…” state. Establish what happens to ordinary messages that answer pending questions.

**2. Switching makes unfinished work disappear.**  
In 06 → 07, someone halfway through steering Harbour Walk switches to Choir Tour. Their draft survives, but there's no visible evidence of it. Harbour Walk is already offscreen. Frequent switchers will forget messages they thought they sent.

**Fix:** Show a pencil beside any Tendy with an unsent draft, both in the top row and in the list. In the list, replace the latest-message preview with the draft.

**3. The standing is cut off precisely where it becomes useful.**  
In 04, below the faces, “Everything up to the floor is planne…” tells someone checking progress almost nothing. In 02, there's ample empty space while the standing is truncated.

**Fix:** Allow two lines. Have the Tendy put the exception or next milestone first: “Floor tiles could add a week.” Keep the whole row tappable.

## 2. Board behind the line

Choose **02/04 → 03**, not 08.

In 08, the diagram and Trail Photos happen to be visible because the conversation is short. With 04’s reply, the board disappears above the viewport. Its distance from the reader depends on how much the Tendy writes.

Keep the board independently scrollable, with its own saved position. In 03, change the header to **Harbour Walk · Board** and make the waiting question accessible there. Someone inspecting the work is often gathering the information needed to answer.

One Tendy per page doesn't require one scroll for everything.

## 3. Keep both, give them different jobs

The list is for finding and triaging. The row is for switching between current work.

At 20, don't reproduce the entire list horizontally. In 10, the repeated faces and abbreviated names make that an expensive search.

Show the selected Tendy and four recently visited Tendies, in stable positions until returning to the list. Limit sideways swiping to those five. Keep all 20 searchable in 09. Opening an older conversation brings it into the five.

## 4. Remove one thing

**The “Message Clover” field at the bottom of 01 and 09.** Nothing in the list establishes Clover as the intended recipient. It consumes space and invites a wrong-recipient message.

## 5. Test switching first

Give someone 20 Tendies, three active jobs, an unfinished message, an incoming question elsewhere, and a reason to consult a board before returning. Don't explain navigation.

Watch whether they recover the draft, send to the right recipient, and use the row voluntarily.

If three of five people repeatedly return to the list to switch between the same three jobs, I'd drop the persistent face row and test a compact conversation switcher instead.

I couldn't judge the folding animation, swipe conflicts, keyboard transitions, or actual handling of conversational answers from still pictures.
