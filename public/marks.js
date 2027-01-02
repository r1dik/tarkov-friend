'use strict';
// Every mark the boxes under Show put on the map, in one place: the map draws them from here, and so does the legend
// beside the boxes (the user, Dec 28: "a legend next to the toggle on the map that shows what the icon looks like"),
// so the two can't drift apart. Extract and transit signs are exDot in callouts.js, used by both the same way.
const KEY_SVG = '<svg viewBox="0 0 16 16"><circle cx="5" cy="8" r="3.2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 8h7M12 8v3M14.5 8v2.5" stroke="currentColor" stroke-width="2" fill="none"/></svg>';
// A filing cabinet with its drawers, not a letter: F2 beside the floor buttons' 2F read as a floor.
const CABINET_SVG = '<svg viewBox="0 0 10 14" aria-hidden="true"><path d="M1 1h8v12H1zM1 5h8M1 9h8M4 3h2M4 7h2M4 11h2" fill="none" stroke="#111" stroke-width="1.3"/></svg>';
const PUZZLE_SIGN = { key: c => `K${c}`, wheel: () => '⚙', torch: () => '🔥', door: c => `${c}`, switch: () => '⏻', sealed: () => '✂' };
const VALUE_TIERS = [['hi', 300000], ['mid', 100000], ['lo', 0]];
const MARK = {
  // near: the mark is only about there. unsure: not confirmed either, so a ? in it.
  quest: (kind, color, { near = 0, unsure = false } = {}) => `<div class="qm ${kind}${near ? ` about${unsure ? ' unsure' : ''}` : ''}" style="background:${color}">${unsure ? '?' : ''}</div>`,
  // layer: bosses, cultists or untar. faces: [{ name, image, chance }]
  bosses: (layer, faces) => `<div class="bossgrp${layer === 'cultists' ? ' cult' : layer === 'untar' ? ' un' : ''}">${faces.map(f => `<div class="boss">${f.image ? `<img src="${esc(f.image)}" alt="">` : `<div class="bi">${esc(f.name.slice(0, 2))}</div>`}${f.chance == null ? '' : `<span class="bc">${pct(f.chance)}</span>`}</div>`).join('')}</div>`,
  // A small mark on the door itself, with the key's name just beside it (the user, Dec 22: labels hid which door).
  lock: (label, quest) => `<span class="lkw"><i class="lkd"></i>${label == null ? '' : `<span class="lk${quest ? ' quest' : ''}">${KEY_SVG}${esc(label)}</span>`}</span>`,
  switch: () => '<div class="sw"></div>',
  // n: filing cabinets side by side, one mark for them all.
  loot: (kind, n = 1) => `<div class="loot ${kind}${n > 1 ? ' many' : ''}">${kind === 'cabinet' ? CABINET_SVG : kind[0].toUpperCase()}${n > 1 ? n : ''}</div>`,
  valuable: tier => `<div class="val ${tier}">₽</div>`,
  doc: (label, cls = '') => `<div class="bpdoc${cls}">${esc(label)}</div>`,
  puzzle: (kind, chamber, upstairs) => `<div class="puz puz-${kind}${upstairs ? ' up' : ''}" style="--c:${CHAMBER_COLOR[chamber] || '#ddd'}">${(PUZZLE_SIGN[kind] || (() => '?'))(chamber)}</div>`,
  // A red X (the user, Dec 27). one: a single spot of an area he opened (spawns.js), with how many lie on top of each
  // other there and the floor, which shows while that floor doesn't. near: lit up at the raid's start, with the metres
  // from him (0: no number, for the legend).
  spawn: ({ one = false, n = 1, floor = '', near = null } = {}) => `<svg class="spawn${one ? ' one' : ''}${near == null ? '' : ' near'}" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3 13 13M13 3 3 13"/><path d="M3 3 13 13M13 3 3 13"/></svg>${n > 1 ? `<span class="spawn-n">${n}</span>` : ''}${floor ? `<span class="spawn-fl">${floor}</span>` : ''}${near ? `<span class="spawn-m">${near} m</span>` : ''}`,
  place: (name, main) => `<span class="big-place${main ? ' main' : ''}" data-place>${esc(name)}</span>`,
  me: deg => `<svg width="28" height="28" viewBox="0 0 28 28" style="transform:rotate(${deg}deg)"><path d="M14 2 L24 24 L14 18 L4 24 Z" fill="#5be36b" stroke="#0b0c0d" stroke-width="2"/></svg>`,
  stop: first => `<div class="path-stop${first != null ? ' first' : ''}"><i></i>${first ? `<span>${esc(first)}</span>` : ''}<b></b></div>`,
};
// The path's dots: a dark line under a green one.
const PATH_LINES = [{ className: 'path-under', color: '#0b0c0d', weight: 9, dashArray: '0.1 11' }, { className: 'path-line', color: '#5be36b', weight: 5, dashArray: '0.1 11' }];
