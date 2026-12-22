// Loot spots whose height puts them on one floor while the drawing shows them on the next one
// (tools/marker-check.js, Dec 22): each is [x, z, y, floor name or 'ground'] in game metres. Only spots within
// 1 m of their own floor's edge are listed. Regenerate with tools/marker-floors.py from a markers run.
window.MARKER_FLOORS = {};
