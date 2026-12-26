// How long a change is seen before the page goes, most of it with the costume
// whole. WebKit counts a timer as part of a press for one second only.
export const SEEN = 800;

// A press can come before there is anything to show it with. How often to look
// again, how long before the link goes without, and the longest a press waits in all.
const LOOK = 50,
  PATIENCE = 450;
export const LONGEST = 950;

// What does something when pressed. A tap beside these is a stray one.
const PRESSABLE =
  'a[href], button, summary, label, input, select, textarea, [role="button"], [role="link"]';

const plain = (event, link) =>
  !event.defaultPrevented &&
  event.button === 0 &&
  !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) &&
  (link.target === "" || link.target === "_self") &&
  !link.hasAttribute("download");

// Holds a pressed link for a moment, so that what the press set off is seen
// before the page goes. Whenever there is any doubt, the link is left alone.
// `page` is the window, `later(done, ms)` starts a timer and returns what stops it,
// and `now()` is the time in milliseconds.
export function createLeaving({ page, later, now }) {
  let held = null,
    released = null,
    following = false;
  const drop = () => {
    if (held === null) return;
    held.stop();
    held = null;
    page.removeEventListener("click", clicked, true);
    page.removeEventListener("beforeunload", drop);
    page.removeEventListener("pagehide", drop);
  };
  // A click on anything else ends the wait, also one that never gets as far as `press`.
  const clicked = (event) => {
    if (!event.target.closest?.(PRESSABLE)) return;
    released = event;
    drop();
  };
  const follow = () => {
    if (held === null) return;
    const { link } = held;
    drop();
    following = true;
    link.click();
    following = false;
  };
  const look = (show) => {
    try {
      return show();
    } catch {
      return false;
    }
  };
  const watch = (show, ms, since) => {
    const mine = held;
    mine.stop = later(() => {
      const seen = look(show);
      // A change that failed has let the link go already.
      if (held !== mine) return;
      const passed = now() - since;
      if (seen)
        mine.stop = later(follow, Math.max(0, Math.min(ms, LONGEST - passed)));
      else if (seen === null && passed < PATIENCE) watch(show, ms, since);
      else follow();
    }, LOOK);
  };
  return {
    // Still true for the click that ends the wait, until everyone has seen it.
    get holding() {
      return held !== null || (released !== null && released.eventPhase !== 0);
    },
    // `show` starts what there is to see, and says whether there is anything:
    // null is not yet, and then it is asked again for a moment.
    press(event, link, show, ms) {
      if (following || released === event) return;
      drop();
      const seen = look(show);
      if (seen === false || !plain(event, link)) return;
      event.preventDefault();
      held = { link, stop: () => {} };
      if (seen === null) watch(show, ms, now());
      else held.stop = later(follow, ms);
      page.addEventListener("click", clicked, true);
      page.addEventListener("beforeunload", drop);
      page.addEventListener("pagehide", drop);
    },
    follow,
    drop,
  };
}
