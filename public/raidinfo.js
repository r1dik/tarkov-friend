'use strict';
// The raid's information in the bottom right corner of the map (the user, Dec 29 2026: "put the raid information in the
// corner on the map"): how long raids here last, how many players they hold and, once the game's list was read, this
// raid's own extracts. What each extract needs stays in the side panel, where there's room for it. That corner is the
// only one no map uses: zoom buttons top left, a one-building map's floors top right, sectors bottom left.
// It takes no clicks: a drag or a click there goes to the map.

// How many rows fit: the box, one row's height and the "more" line, in pixels. All of them, or as many as leave room
// for the line that says how many are left out.
function rowsThatFit(count, facts, row, room) {
  if (facts + count * row <= room) return count;
  return Math.max(0, Math.min(count, Math.floor((room - facts) / row) - 1));
}
if (typeof module === 'object') module.exports = { rowsThatFit };

function addRaidInfo(map) {
  const c = L.control({ position: 'bottomright' });
  c.onAdd = () => { const d = L.DomUtil.create('div', 'raid-info'); d.id = 'raid-info'; d.hidden = true; return d; };
  c.addTo(map); // over the line that names the map's maker
  map.on('resize', () => { if (app.maps?.length) renderRaidPanel(); });
  map.on('moveend popupopen', clearOfRaidInfo).on('popupclose', () => setTimeout(clearOfRaidInfo, 300)); // it fades out first
}
function raidInfoRows() {
  // In a narrow window or on a phone the list would cover the map; his extracts are lit up on it all the same.
  if (!raidShown(app.state?.raid) || mapView.map.getSize().x < 700) return [];
  const faction = new Map(extractMarksOf(app.viewMap).map(m => [m.key, m.kind === 'transit' ? 'transit' : m.faction]));
  return (raidExtractRows() || []).map(r => `<div class="ri-row ${esc(faction.get(r.keys?.[0]) || '')}${r.red ? ' red' : ''}"><i></i><span>${r.kind ? esc(r.place || r.name) : 'A row I couldn\'t read'}${r.kind ? raidExtractTagHtml(r) : ''}</span></div>`);
}
function renderRaidInfo() {
  const el = document.getElementById('raid-info'), root = mapView.map?.getContainer();
  if (!el || !root) return;
  const minutes = apiMapFor(app.viewMap)?.raidDuration, players = raidPlayers(mapsOf(app.viewMap), app.mode, RAID_WORDS[app.viewMap]), rows = raidInfoRows();
  const legend = root.querySelector('.sector-legend')?.getBoundingClientRect();
  const H = root.clientHeight, key = JSON.stringify([minutes, players?.text, rows.map(r => r.replace(/>[^<]*<\/b>/, '')), root.clientWidth, H, app.viewMap, root.querySelector('.fp-whole')?.offsetHeight, legend?.width]);
  if (el.shownKey === key) return; // a clock in a row runs on by itself
  el.shownKey = key;
  const was = [el.offsetWidth, el.offsetHeight].join();
  const facts = `${minutes ? `<div>Raids here last <b>${minutes} min</b></div>` : ''}${players ? `<div class="raid-players">${esc(players.text)}</div>` : ''}`;
  const fill = n => { el.innerHTML = `${facts}${rows.length ? `<div class="ri-list">${n ? `<h4>Your extracts</h4>${rows.slice(0, n).join('')}` : ''}${n < rows.length ? `<div class="ri-more">${n ? `${rows.length - n} more` : `${rows.length} extracts`} in the side panel</div>` : ''}</div>` : ''}`; };
  el.hidden = !facts && !rows.length;
  el.style.marginRight = '';
  // On a phone it stands beside the sectors' names in the other corner, however long its words are.
  const beside = legend?.width ? Math.floor(root.getBoundingClientRect().right - 10 - legend.right - 8) : Infinity;
  el.style.maxWidth = beside < 250 ? `${beside}px` : '';
  fill(rows.length);
  // Under half the map's height, and never up to the floor list in the corner above.
  const box = root.getBoundingClientRect(), list = root.querySelector('.fp-whole')?.getBoundingClientRect(), below = el.getBoundingClientRect().bottom;
  const room = Math.min(H * 0.45, list?.width ? below - list.bottom - 10 : H);
  if (rows.length && el.offsetHeight > room) {
    const each = [...el.querySelectorAll('.ri-row')], row = each.reduce((a, r) => a + r.offsetHeight, 0) / each.length;
    let n = rowsThatFit(rows.length, el.offsetHeight - row * rows.length, row, room);
    for (fill(n); n && el.offsetHeight > room; fill(n)) n--;
  }
  if (list?.width && el.offsetHeight > below - list.bottom - 6) el.style.marginRight = `${Math.round(box.right - list.left + 10)}px`; // a very low window: beside it
  clearOfRaidInfo();
  if (was !== [el.offsetWidth, el.offsetHeight].join()) queueExtractNames(); // names keep clear of it
}
// A popup is drawn under the box, so the box goes while one reaches it. A quest mark or his own arrow under it: the box
// turns see-through until the map is moved.
function clearOfRaidInfo() {
  const el = document.getElementById('raid-info');
  if (!el || el.hidden || !mapView.map) return;
  const b = el.getBoundingClientRect(), root = mapView.map.getContainer();
  const under = q => [...root.querySelectorAll(q)].some(e => { const r = e.getBoundingClientRect(); return r.width && r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top && !(e.closest('.leaflet-marker-icon')?.style.opacity < 0.3 && e.closest('.leaflet-marker-icon').style.opacity !== ''); });
  el.classList.toggle('aside', under('.leaflet-popup-content-wrapper'));
  el.classList.toggle('see-through', under('.qm, .me'));
}
