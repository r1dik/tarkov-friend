'use strict';
// How many of an item he has: one count per item and character, changed on Needed items and on Item uses, saved here.
// The user, Jan 1 2027: "add a counter on that page that let me say how many I have that connects also to the items
// needed tab".
const Counts = {
  MAX: 1e6,
  waiting: new Map(), // "mode id" -> the number he set last, until it's saved
  clean: n => Math.max(0, Math.min(Counts.MAX, Math.round(Number(n) || 0))),
  // What to show for a count the server told: the number he just set wins over an answer that was already on its way.
  of: (mode, id, n) => Counts.waiting.get(`${mode} ${id}`) ?? n,
  // Quick clicks go out one after the other, and only the last number of a burst.
  async save(mode, id, n) {
    const k = `${mode} ${id}`, busy = Counts.waiting.has(k);
    Counts.waiting.set(k, Counts.clean(n));
    if (busy) return;
    try {
      for (let sent = null; sent !== Counts.waiting.get(k);) { sent = Counts.waiting.get(k); await api('/api/needed', { method: 'POST', body: JSON.stringify({ mode, id, have: sent }) }); }
      Counts.waiting.delete(k);
    } catch (err) {
      Counts.waiting.delete(k);
      toast(`Couldn't save: ${err.message}`, 'warn');
      if (typeof onNeededChanged === 'function') onNeededChanged();
      if (typeof onUsesChanged === 'function') onUsesChanged();
    }
  },
  // Before a list is drawn anew: remembers the counter he's on, which part of it, and what he has typed so far. What it
  // gives back puts that in the new list. A number being typed carries data-typing until it counts.
  // Chrome says "change" when a box being typed in is taken off the page: that's not him, so drawing is set for it.
  drawing: false,
  keep(root) {
    const on = root.contains(document.activeElement) ? document.activeElement.closest('[data-have]') : null;
    if (!on) return () => {};
    const inp = on.querySelector('input'), id = on.dataset.have, n = [...on.children].indexOf(document.activeElement), typed = inp.dataset.typing ? inp.value : null;
    Counts.drawing = true;
    return () => {
      Counts.drawing = false;
      const now = [...root.querySelectorAll('[data-have]')].find(x => x.dataset.have === id);
      if (!now) return;
      if (typed !== null) Object.assign(now.querySelector('input'), { value: typed }).dataset.typing = '1';
      now.children[n]?.focus({ preventScroll: true });
    };
  },
  // The minus, the number and the plus.
  box: (id, n, label = 'How many you have') => `<div class="nd-have" data-have="${esc(id)}"><button type="button" data-step="-1" aria-label="One less">−</button><input type="number" min="0" max="${Counts.MAX}" value="${n}" aria-label="${esc(label)}"><button type="button" data-step="1" aria-label="One more">+</button></div>`,
};
