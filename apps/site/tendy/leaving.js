// Holds a pressed link for a moment, so that what the press set off is seen
// before the page goes. Whenever there is any doubt, the link is left alone.
const plain = (event, link) =>
  !event.defaultPrevented &&
  event.button === 0 &&
  !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) &&
  (link.target === "" || link.target === "_self") &&
  !link.hasAttribute("download");

// `later(done, ms)` starts a timer and returns what stops it.
export function createLeaving({ later }) {
  let held = null,
    following = false;
  const drop = () => {
    held?.stop();
    held = null;
  };
  const follow = () => {
    if (held === null) return;
    const { link } = held;
    drop();
    following = true;
    link.click();
    following = false;
  };
  return {
    get holding() {
      return held !== null;
    },
    // `show` starts what there is to see, and says whether there is anything.
    press(event, link, show, ms) {
      if (following) return;
      const again = held !== null;
      drop();
      if (again) return;
      let seen = false;
      try {
        seen = show();
      } catch {
        return;
      }
      if (!seen || !plain(event, link)) return;
      event.preventDefault();
      held = { link, stop: later(follow, ms) };
    },
    follow,
    drop,
  };
}
