/* Tells the app that this page is open, and when it closes, so the app ends with its window. Loaded first. */
'use strict';
window.TF_PAGE = (() => {
  const id = [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('');
  // The app's own window (Edge without tabs) rather than a browser tab.
  const own = !matchMedia('(display-mode: browser)').matches || (window.locationbar && !window.locationbar.visible);
  const query = `page=${id}&own=${own ? 1 : 0}`;
  const tell = what => { try { return navigator.sendBeacon(`/api/page/${what}?${query}`); } catch { return false; } };
  tell('open');
  addEventListener('pagehide', () => tell('close'));
  // Brought back by the Back button: start clean.
  addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
  return { id, own, query };
})();
