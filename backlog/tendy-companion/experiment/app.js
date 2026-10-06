(() => {
  'use strict';
  const pages = ['today', 'conversation', 'preferences'];
  const titles = { today: 'Today', conversation: 'Conversation', preferences: 'Preferences' };
  const state = { page: 'today', presence: 'character', draft: '', questionOpener: null };
  const byId = id => document.getElementById(id);
  const go = page => {
    if (!pages.includes(page)) return;
    state.page = page;
    for (const id of pages) byId(id).hidden = id !== page;
    for (const button of document.querySelectorAll('.navigation [data-go]')) {
      if (button.dataset.go === page) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
    byId(`${page}-title`).focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'auto' });
    byId('navigation-status').textContent = `${titles[page]} opened.`;
  };
  for (const button of document.querySelectorAll('[data-go]')) button.addEventListener('click', () => go(button.dataset.go));
  const draft = byId('note-draft');
  draft.addEventListener('input', () => {
    state.draft = draft.value;
    const hasWords = state.draft.trim().length > 0;
    byId('draft-preview').textContent = hasWords ? state.draft : 'No note drafted yet. There is room for a thought.';
    byId('presence-draft').textContent = hasWords ? 'Draft kept' : 'Draft only';
  });
  for (const option of document.querySelectorAll('input[name="presence"]')) option.addEventListener('change', () => {
    if (!option.checked) return;
    state.presence = option.value;
    const presence = byId('presence');
    presence.hidden = state.presence === 'hidden';
    presence.dataset.mode = state.presence;
    const name = state.presence[0].toUpperCase() + state.presence.slice(1);
    byId('presence-status').textContent = `${name} presence selected. Navigation and your draft are unchanged.`;
  });
  const question = byId('workers-question');
  for (const button of document.querySelectorAll('[data-question]')) button.addEventListener('click', () => {
    state.questionOpener = button;
    question.showModal();
    byId('workers-question-title').focus();
  });
  byId('close-question').addEventListener('click', () => question.close());
  question.addEventListener('close', () => {
    if (state.questionOpener?.isConnected) state.questionOpener.focus();
    state.questionOpener = null;
  });
})();
