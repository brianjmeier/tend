// The mouse's back and forward buttons and a two-finger swipe walk the pane under the pointer, by the
// keys that walk a pane. A gesture decides once, on its first wheel events: whatever can still scroll
// that way under the pointer takes the whole gesture, and a swipe walks once however long its momentum
// runs. WebKit gives a wheel event no phase, so a gesture ends when its events stop coming.
(() => {
  const QUIET = 180;
  const REACH = 60;
  const BACK = 3;
  const FORWARD = 4;
  let last = -Infinity;
  let gesture = null;

  const walk = (pane, forward) => {
    pane.focus();
    pane.dispatchEvent(new KeyboardEvent('keydown', { key: forward ? ']' : '[', metaKey: true, bubbles: true, cancelable: true }));
  };

  const scrollsThatWay = (from, dx) => {
    for (let el = from; el && el !== document.documentElement; el = el.parentElement) {
      const { overflowX } = getComputedStyle(el);
      if (overflowX === 'auto' || overflowX === 'scroll') {
        const room = dx < 0 ? el.scrollLeft : el.scrollWidth - el.clientWidth - el.scrollLeft;
        if (room > 1) return true;
      }
    }
    return false;
  };

  document.addEventListener('wheel', (event) => {
    const now = performance.now();
    if (now - last > QUIET) gesture = { across: 0, down: 0, spent: false };
    last = now;
    if (gesture.spent) return;
    gesture.across += event.deltaX;
    gesture.down += Math.abs(event.deltaY);
    if (gesture.down > Math.abs(gesture.across) || scrollsThatWay(event.target, gesture.across)) {
      gesture.spent = true;
    } else if (Math.abs(gesture.across) >= REACH) {
      gesture.spent = true;
      const pane = event.target.closest?.('[data-pane]');
      if (pane) walk(pane, gesture.across > 0);
    }
  }, { passive: true });

  document.addEventListener('mouseup', (event) => {
    if (event.button !== BACK && event.button !== FORWARD) return;
    const pane = event.target.closest?.('[data-pane]');
    if (pane) {
      event.preventDefault();
      walk(pane, event.button === FORWARD);
    }
  });
})();
