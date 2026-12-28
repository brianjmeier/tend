import { isRecord } from "tend";

import { newsIn, withoutNote } from "./driver-words";

/** An app's words on one line and no longer than this, so they cannot pose as a line of Tend's. */
export const plain = (words: string, atMost: number): string => {
  const line = words
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ")
    .replace(/\p{Cf}/gu, "")
    .trim();
  return line.length > atMost ? `${line.slice(0, atMost)}…` : line;
};

/** An app's words inside a sentence of Tend's. */
export const quoted = (words: string): string =>
  `"${words.replaceAll('"', "'")}"`;

const LONGEST_VALUE = 200;
/** What a field holds, on one line and with the spaces at its ends, since one of them can be what went wrong. */
export const shown = (held: string): string => {
  const line = held.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ");
  return quoted(
    line.length > LONGEST_VALUE ? `${line.slice(0, LONGEST_VALUE)}…` : line,
  );
};

/** What a Tendy may do while a card waits, and what it leaves after Not now. Its answers and its skill say both. */
export const WHILE_IT_WAITS =
  "Until they answer you may test in a browser that Tend lends you, as long as you say that you have not seen their window.";
export const AFTER_NOT_NOW =
  "After Not now, do not look for another way to see that app: no other browser, no shell, no screenshot.";

const BY_POINTS =
  "Text cannot be typed into a page without rows, and a click by a point of the picture may be refused. If it is, ask the person to click it. What has to be typed there is left to the person: tell them.";
/** What a look says when it has no rows of the page in a browser's window. */
export const NO_PAGE = `The page's own rows are missing, so only the app's around it are listed. ${BY_POINTS}`;
export const NONE_FOUND = `No row of the page was found. Its rows may be missing, so what you look for can still be on the page. ${BY_POINTS}`;
export const NO_ROWS_BEFORE =
  "This cannot show what changed, since your look was without those rows. Look again, and judge by the picture.";
export const MAY_BE_OLD =
  "This window is on another space of the Mac, where an app can stop drawing, so its picture and rows may be old.";
export const OLD_AFTER = `${MAY_BE_OLD} What you did can have worked without showing here.`;

/** How the driver ends the rows of a window it did not read to its end. */
const PARTIAL = /\n*⚠️ PARTIAL TREE:[^\n]*\s*$/;
export const withoutPartial = (rows: string): string =>
  rows.replace(PARTIAL, "");
const BY_TEXT =
  "To read all that stands in the window, a long page or table to its end, look with text: 1.";
const SHORTER =
  "Make the page itself shorter and read it again: use its own search, filter or pages, or sort it the other way round. What still does not fit can only be read from the picture, by scrolling.";
/** What a look says when it does not list every row. */
export const SOME_ROWS = `Some rows are missing: these are the first ones, whatever the picture shows. For others, name what you want in find. ${BY_TEXT}`;
export const SOME_FOUND = `Some rows are missing, and more of them may hold what you named. Name it more closely. ${BY_TEXT}`;
export const FIND_CUT = `The time for one reading was over before the end of the window, so what stands further down was not searched, and text reaches no further. ${SHORTER}`;
/** What a look says that lists only what shows, as the one after a scroll does. */
export const IN_VIEW =
  "Rows known to be out of view are left out here. computer.look lists them too.";
export const IN_VIEW_CUT =
  "Rows known to be out of view are left out here, and some that show can be missing, since the page was not read this far down. Go by the picture, or give text: 1 to computer.look.";
const BY_FIND = "What you can name may be found further down with find.";
/** What the text of a window says where it ends before the window does. */
export const TEXT_CUT = {
  rows: `One reading takes no more rows than this, up to the line above, and the window goes on. ${BY_FIND} ${SHORTER}`,
  size: `One reading keeps no more text than this, up to the line above, and the window goes on. ${BY_FIND} ${SHORTER}`,
  time: `The time for one reading was over here, after the line above, and the window goes on. No look reaches further down, not with find either. ${SHORTER}`,
  app: "The app stopped answering here, after the line above, and the window goes on. Read it again in a moment with text: 1.",
} as const;
export const ONLY_BUILT =
  "A page that builds only the rows in view gives only those. If rows are missing here, scroll, and read it again with text: 1.";
export const TEXT_GONE =
  "The text that was read of that window is not kept any more, and a new reading can have other parts. Start again with text: 1.";
export const NO_TEXT =
  "No text could be read in this window. Look without text, and read it from the picture.";
export const FIND_OR_TEXT =
  "Give find or text, not both. With text you get all that stands in the window, so look for it there.";

const NO_ROWS =
  "This window gave no rows. Look again if the app has only just opened. Without rows you can click by the points of the picture, but not type: tell the person what has to be typed there.";
// By the word the driver starts its reason with.
const WHY_NO_ROWS: { readonly [reason: string]: string } = {
  screen_locked:
    "The Mac's screen is locked or asleep, so no window has rows and nothing can be done there. Ask the person to unlock it, then look again.",
  app_unresponsive:
    "This app is not responding, so its rows could not all be read and nothing sent to it arrives. Look again in a moment. If it stays so, tell the person: it is theirs to quit.",
  ax_app_launching:
    "This app is still starting, so its window has no rows yet. Look again in a moment.",
  ax_window_unresolved:
    "The rows of this window could not be told from those of the app's other windows, so none are here. Use the picture, or look again. Clicks and keys may be refused until it has rows.",
};
/** Why a window has no rows at all, or null when it has some. */
export const whyNoRows = (facts: {
  readonly [key: string]: unknown;
}): string | null => {
  if (facts.degraded !== true) return null;
  const { ax_host_window_id: host, degraded_reason: reason } = facts;
  return typeof host === "number"
    ? `This is a popup, and its rows are in window ${host} of the same app. Look at that one.`
    : (WHY_NO_ROWS[String(reason).split(":")[0]!] ?? NO_ROWS);
};

const NOT_THERE =
  "Something else is at that point than your look showed, such as another window of the app, so nothing was done. Look again. If it is refused once more, leave the click to the person.";
// By the word the driver gives as its reason, when it compared the window with the look and sent nothing.
const WHY_REFUSED: { readonly [reason: string]: string } = {
  hit_mismatch: NOT_THERE,
  window_changed:
    "The window moved, changed its size or closed since your look, so nothing was done. Look again, and aim by what it shows now.",
  occluded:
    "Another window covers that point, so nothing was done. Look again, or choose another point.",
  context_menu_would_raise_window:
    "That opens a menu, which would bring the window above the person's, so nothing was done. Use computer.menu or a shortcut for the same command, or take over with computer.takeOver.",
  popup_menu_would_raise_window:
    "Its menu would bring the window above the person's, so nothing was done. Choose an item with computer.set. If that was refused too, take over with computer.takeOver, or leave it to the person.",
  windowserver_connection_invalid:
    "The Mac driver has no working connection to macOS, so nothing was done, and no click from behind will work now. Take over with computer.takeOver, or leave it to the person, and tell them of it.",
  not_visible:
    "That window is minimized or on another space, so nothing was done. Ask the person to bring it back.",
};
export const CURSOR_IN_PASSWORD =
  "The cursor is in a password field there, and what belongs in one is left to the person, so nothing was done. To type into another field, click it with computer.click first.";
export const PASSWORD =
  "That is a password field, and only the person fills those in, even when the password is on the screen or they gave it to you. Ask them to do it.";
export const FIELD_UNREAD =
  "Tend could not read what stands at that place, so nothing was done. If the field is out of view, bring it into view with computer.scroll first. Then look again and try once more. If it stays so, leave it to the person.";
export const WEB_DROPDOWN =
  "That is a web dropdown, and nothing was done. Take over with computer.takeOver and click it, or leave it to the person. Once you have taken over and its app is in front, computer.set chooses an option by its name.";
export const LASTS =
  "One take-over holds for the whole job, as long as your turn runs and no five minutes pass without an action. While you wait for the person or another Tendy, you keep it for a minute only.";
const TAKE_OVER_ONCE = `Take over once with computer.takeOver for the whole job, and give the computer back when it is done. ${LASTS}`;
export const ONLY_OVER = `That is done there only once you have taken over, since the person may be using that app, or it has to come to the front for it, so nothing was done. ${TAKE_OVER_ONCE} Or leave it to the person.`;
export const OPEN_ALREADY = `That app is open, and the person may be using it, so it was not opened again. You can look and scroll in its windows, which computer.windows lists. Anything else there needs you to take over. ${TAKE_OVER_ONCE}`;
export const NO_KEYBOARD =
  "That field did not take the keyboard of its page, so nothing was done. Click it with computer.click, then look again and set it.";
export const TARGET_CHANGED =
  "What you aimed at moved, changed or went away since your look, so nothing was done. Look again, and aim by what it shows now.";
/** The driver counts what it reads back from the field, which can be late or not all that was typed. */
export const PART_MISSING =
  "Part of the text may be missing or stand in another field. Do not type it again yet: while another window covers this one, a look can be late too. Take over with computer.takeOver and look, or ask the person, before you type the rest.";
export const isPartTyped = (facts: {
  readonly [key: string]: unknown;
}): boolean => facts.code === "type_text_incomplete";
/** Whether the driver could not tell that a row is in the window it was given with. The row can be gone, or in a window of its own whose rows the app shows in this one too. */
export const isElsewhere = (facts: {
  readonly [key: string]: unknown;
}): boolean =>
  facts.code === "element_outside_target_window" &&
  isRecord(facts.escalation) &&
  // For a row of an open menu it advises something else.
  facts.escalation.recommended === "get_window_state";
const ELSEWHERE =
  "That row changed since your look, or it is in another window of the app that shows in this one as well, as a Find bar does, so nothing was done. Look again once and use its new element. If that is refused too, a new look does not help: leave it to the person. To find words on a page, give them as find to computer.look.";
/** What is said of a row that these windows of its app lie over, the front one first. */
export const elsewhereIn = (windows: readonly number[]): string => {
  const [lie, look] =
    windows.length === 1
      ? [
          `window ${windows[0]} of the same app lies over it`,
          `Look at window ${windows[0]} and use the row there: if it has it`,
        ]
      : [
          `windows ${windows.join(" and ")} of the same app lie over it, the front one first`,
          "Look at each in turn until one has the row, and use it there: if one has it",
        ];
  return `Nothing was done. That row could not be told to be in this window, and ${lie}, as a Find bar or a bubble does. ${look}, a new look at this one does not help. If none does, look at this one again. To find words on a page, give them as find to computer.look.`;
};
/** Why the driver did not do it, or not all of it, in Tend's words, or null when its own say enough. */
export const whyRefused = (facts: {
  readonly [key: string]: unknown;
}): string | null => {
  if (facts.code === "select_menu_would_raise_window") return WEB_DROPDOWN;
  if (isPartTyped(facts)) return PART_MISSING;
  if (isElsewhere(facts)) return ELSEWHERE;
  if (typeof facts.reason !== "string") return null;
  return (
    WHY_REFUSED[facts.reason] ??
    (facts.code === "target_changed" ? TARGET_CHANGED : null)
  );
};

/** What a Tendy hears when something of Tend or the Mac did not answer, and trying again may help. */
export const tryAgain = (cause: string): string =>
  `${cause}, so nothing was done. Try again.`;

export const CURSOR_UNREAD = tryAgain(
  "Tend could not read which field has the cursor",
);

const NOTHING_DONE =
  /, so nothing [^.]*\.(?: (?:Try again|Look again, then)[^.]*\.)?/;
/** Why something was refused, without that nothing was done, for when a part of it was. */
export const onlyWhy = (refusal: string): string =>
  refusal.replace(NOTHING_DONE, ".");

// The driver names its own tools and arguments. A Tendy only holds Tend's.
const OURS: readonly (readonly [RegExp, string])[] = [
  [/delivery_mode:\s*"foreground"/g, "computer.takeOver"],
  [/get_window_state/g, "computer.look"],
  [/list_windows/g, "computer.windows"],
  [/launch_app/g, "computer.open"],
  [/invoke_menu/g, "computer.menu"],
  [/set_value/g, "computer.set"],
  [/type_text/g, "computer.type"],
  [/press_key|hotkey/g, "computer.key"],
  [/element_token/g, "element"],
  [/window_id/g, "window"],
];
/** The driver's way to the front, which Tend never takes for it. */
export const TO_THE_FRONT = /foreground|delivery_mode/i;
// It quotes labels of the app, which can be of any length.
const LONGEST_ANSWER = 2_000;
// Its warnings come last.
const middleCut = (words: string): string =>
  words.length <= LONGEST_ANSWER
    ? words
    : `${words.slice(0, LONGEST_ANSWER / 2)} … ${words.slice(-LONGEST_ANSWER / 2)}`;
// The driver names windows of any app by their titles. Tend lists windows itself, by what the person allows.
const DRIVERS_WINDOWS =
  /\s*🪟 (?:Action opened|After the previous action)[\s\S]*$/u;
// A name in the driver's way of writing, such as set_window_frame.
const THEIRS = /\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/;
const THEIR_CODE = new RegExp(`\\s*\\((?:${THEIRS.source})\\)`, "g");
const eachSentence = (words: string): readonly string[] =>
  words.split(/(?<=[.!?])(?=\s)|(?=\n)/);
/** The driver's words without the sentences that name something, each other one where it stood. */
export const without = (words: string, named: RegExp): string =>
  eachSentence(words)
    .filter((one) => !named.test(one))
    .join("")
    .trim();
const NO_WORDS =
  "The Mac driver gave no reason that helps here. Look, and judge by that what came of it.";
/** Without the sentences that still name something only the driver has. What it quotes of an app may be written so too. */
const withoutTheirs = (words: string): string =>
  eachSentence(words.replace(THEIR_CODE, ""))
    .filter((one) => !THEIRS.test(one.replace(/"[^"]*"/g, "")))
    .join("")
    .trim();
/** What the driver says, in the names a Tendy has, or "" when it says nothing a Tendy can use. */
const ours = (text: string): string => {
  const words = withoutNote(text).replace(DRIVERS_WINDOWS, "");
  return middleCut(
    withoutTheirs(
      OURS.reduce((said, [theirs, name]) => said.replace(theirs, name), words),
    ),
  );
};
/** Why the driver refused something. */
export const inOurWords = (why: string): string => ours(why) || NO_WORDS;

/** What the driver says of an act that was sent, beside that it was. */
export const warnings = (text: string): string =>
  ours(without(newsIn(text), TO_THE_FRONT));
