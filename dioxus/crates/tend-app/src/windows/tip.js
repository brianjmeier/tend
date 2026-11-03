// The one tooltip: a layer on the body, so no strip or pane clips it. A press names itself with
// `aria-label`, and that is its tip unless its own words already say so; `data-tip` gives words of
// their own (shown only when they add to what shows), `data-tip-keys` its keys, which show beside
// its words if it has nothing else to say; `data-no-tip` none.
(() => {
  const WAIT = 450;
  const WARM = 300;
  const TIPPED = '[data-tip],[data-tip-keys],button[aria-label],a[aria-label],summary[aria-label],label[aria-label],[role="img"][aria-label]';
  let held = null;
  let timer = 0;
  let hiddenAt = 0;

  const layer = () => {
    const found = document.getElementById('tend-tip');
    if (found) return found;
    const made = document.createElement('div');
    made.id = 'tend-tip';
    made.setAttribute('role', 'tooltip');
    made.hidden = true;
    document.body.append(made);
    return made;
  };

  const words = (el) => {
    const shown = el.innerText?.trim() ?? '';
    const own = el.dataset.tip;
    if (own) return own === shown && el.scrollWidth <= el.clientWidth ? '' : own;
    if (el.dataset.tipKeys && !el.hasAttribute('aria-label')) return shown;
    const named = el.getAttribute('aria-label') ?? '';
    return shown.includes(named) ? '' : named;
  };

  const hide = () => {
    clearTimeout(timer);
    if (held) {
      held.removeAttribute('aria-describedby');
      hiddenAt = performance.now();
    }
    held = null;
    layer().hidden = true;
  };

  const show = (el) => {
    const text = el.isConnected ? words(el) : '';
    if (!text) return;
    const tip = layer();
    tip.textContent = text;
    if (el.dataset.tipKeys) {
      const keys = document.createElement('kbd');
      keys.textContent = el.dataset.tipKeys;
      tip.append(keys);
    }
    tip.hidden = false;
    held = el;
    el.setAttribute('aria-describedby', tip.id);
    const at = el.getBoundingClientRect();
    const size = tip.getBoundingClientRect();
    const below = at.bottom + 6;
    const fits = below + size.height + 6 <= window.innerHeight;
    tip.style.top = `${fits ? below : at.top - size.height - 6}px`;
    const centred = at.left + at.width / 2 - size.width / 2;
    tip.style.left = `${Math.max(6, Math.min(centred, window.innerWidth - size.width - 6))}px`;
  };

  const over = (el) => {
    if (el === held) return;
    hide();
    if (!el) return;
    const warm = performance.now() - hiddenAt < WARM;
    timer = setTimeout(() => show(el), warm ? 0 : WAIT);
  };

  const tipped = (target) => {
    const el = target.closest?.(TIPPED) ?? null;
    return el?.hasAttribute('data-no-tip') ? null : el;
  };

  document.addEventListener('pointerover', (event) => {
    if (event.pointerType !== 'touch') over(tipped(event.target));
  });
  document.addEventListener('pointerdown', hide, true);
  document.addEventListener('keydown', hide, true);
  document.addEventListener('scroll', hide, true);
  document.documentElement.addEventListener('pointerleave', hide);
  document.addEventListener('focusin', (event) => {
    const el = tipped(event.target);
    if (el?.matches(':focus-visible')) {
      hide();
      show(el);
    }
  });
  document.addEventListener('focusout', hide);
})();
