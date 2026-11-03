// A window's keys work wherever the focus went: a press that goes away leaves it on the body, where
// the window would never hear them, so such a key goes to the focused pane and the focus stays there.
document.addEventListener('keydown', (event) => {
  const pane = event.target === document.body ? document.querySelector('[data-pane][data-focused="true"]') : null;
  if (pane) {
    pane.focus();
    pane.dispatchEvent(new KeyboardEvent('keydown', event));
  }
}, true);
