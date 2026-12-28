/** What it did it to, as the driver writes it. */
const ON = String.raw`\[\d+\] AX\w*(?: ".*?")?`;
const POP_UP = String.raw`AXPopUpButton \[\d+\] ".*?"`;
const BEHIND = String.raw`through accessibility with the app in the background \(not activated\)`;
const FRESH = "verify the command's semantic effect from fresh state\\.";

/** That it waited for no window, as Tend asks of every act. It ends a refusal with that as well. */
const NOT_WAITED = new RegExp(
  String.raw`⏭️ Window changes not observed: post_action_wait "none" returned without waiting\.(?: A later window change may be reported on the same caller's next action for that process\.)?`,
  "gu",
);
export const withoutNote = (words: string): string =>
  words.replace(NOT_WAITED, "");

/** Tend says this in its own words. */
const DROPS_KEYS = String.raw`Chromium and Electron apps often drop background key events, so this one may not have arrived\.`;
export const mayBeDropped = (words: string): boolean =>
  new RegExp(DROPS_KEYS).test(words);

/** How cua-driver 0.84.1 tells that it did what it was asked, and how. All else it says of an act is news to a Tendy. */
const AS_ASKED: readonly RegExp[] = [
  // A click.
  String.raw`(?:✅ )?Performed AX\w+ on ${ON}(?:\.|; )`,
  String.raw`✅ Posted (?:\w+-)?click (?:at screen-point \([^)]*\) for|to) pid \d+ \((?:foreground: exact window activated|background: the app was told|background CGEvent routed).*? — confirm via screenshot(?: and retry with delivery_mode:"foreground" if nothing changed)?\)\.`,
  String.raw`✅ Posted a click at the center of ${ON}: this web content does not advertise AXPress, so the press would be a no-op \(not driver-verified\)\.`,
  String.raw`✅ PX hit-test (?:focused|pressed) the background element via AX\.`,
  String.raw`PX hit-test pressed the \w+ under the point via AX: it is an item of an open web popup, which a background pointer click would close without choosing\.`,
  String.raw`✅ Focused ${ON}: a text control has no AXPress, so the click set keyboard focus, confirmed by AX read-back\.`,
  String.raw`✅ Focused ${ON} with a pointer click at its centre \([^)]*\): the AXFocused write did not stick; focus confirmed by AX read-back\.`,
  String.raw`✅ Selected nearest AX\w+ for ${ON}(?: after AXPress returned -?\d+)?; (?:confirmed AXSelected=true|AX selection write was unavailable, so a coordinate click was delivered and confirmed by stable AXSelected read-back)\.`,
  // A key.
  String.raw`(?:✅ )?Pressed \S+ on pid \d+(?: \(delivery_mode:foreground\))?\.`,
  String.raw`Read the window before sending it again\.`,
  String.raw`\S+ is the key equivalent of .*?\. Key events do not reach a background app's menus, so no keys were sent\.`,
  DROPS_KEYS,
  // A scroll. How far it went is told apart from this.
  String.raw`✅ Scrolled native macOS control \w+ by \w+ × \d+ through AX\.`,
  String.raw`✅ Sent \w+ scroll by \w+ × \d+ via pixel wheel(?: at \([^)]*\)(?: \(delivery_mode:foreground\))? \(background CGEvent; not driver-verified — confirm via screenshot\))?\.`,
  String.raw`✅ Scrolled \w+(?: about \d+ pt)? in the background through accessibility \(revealed the content just past the \w+'s edge; this Electron/Chromium window drops background wheel events\)\.`,
  String.raw`Sent a \w+ scroll in the background through accessibility \(the \w+'s content changed\), but could not confirm movement in that direction; read the window again\.`,
  // A menu.
  String.raw`Resolved the live native menu path and dispatched its final accessibility action; ${FRESH}`,
  String.raw`Invoked .*? ${BEHIND}; ${FRESH}`,
  String.raw`Pressed .*? ${BEHIND}(?:\.|, but )`,
  // A value, which Tend reads back itself.
  String.raw`(?:✅ Set|📨 Sent \(unverified\)) AXValue on ${ON}(?: after focusing it \(the first write was not applied\))?(?: via AXIncrement/AXDecrement stepping)?\.`,
  String.raw`(?:✅ Cleared|✅ Typed \d+ character\(s\) into|📨 Sent \(unverified\)(?: \d+ character\(s\) into)?) ${ON} through the app's own editing pipeline\.`,
  String.raw`✅ Selected '.*?' in ${POP_UP} (?:by typing its \w+ into the .*? \(.*?\)|via AX menu item AXPress(?: \(.*?\))?)\.`,
  String.raw`✅ '.*?' is already selected in ${POP_UP}; nothing was changed\.`,
  String.raw`Value already matched; write was idempotent\.`,
  String.raw`Read-back did not confirm the value; verify via screenshot\.`,
  String.raw`Value is not readable through AX; could not confirm\.`,
  String.raw`Delivery is not readable through AX\.`,
  String.raw`AXValue read-back is not trusted for web content; verify the renderer via screenshot or use the browser page tools\.`,
  String.raw`A net-zero key edit \(space, backspace\) was sent so the document registers the change and saves it; an accessibility write alone does not\.`,
  String.raw`Committed via .*?\. Typed value retained\.`,
].map((one) => new RegExp(one, "gu"));

/** What the driver says of an act beside that it did it. */
export const newsIn = (words: string): string =>
  AS_ASKED.reduce((left, one) => left.replace(one, ""), words)
    .replace(/[✅📨]/gu, "")
    .replace(/ in the accessibility tree/g, "")
    .replace(
      /Clicked .*? at its centre \([^)]*\), but neither that click nor an AXFocused write gave it keyboard focus; the application still reports another element focused\./g,
      "That field did not take the keyboard: something else has it.",
    )
    .replace(/Cua Driver/g, "Tend's driver")
    .trim();
