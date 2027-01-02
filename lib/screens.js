'use strict';
// Reads the player position the game writes into screenshot file names, e.g.
//   2026-12-14[21-07]_123.45, 2.10, -56.78_0.00000, 0.70711, 0.00000, 0.70711_10.23 (0).png
// Only the file name is used; the picture is never opened.

const NUM = '(-?\\d+(?:\\.\\d+)?)';
const POS = new RegExp(`^\\d{4}-\\d{2}-\\d{2}\\[\\d{2}-\\d{2}\\]_?${NUM}, ${NUM}, ${NUM}_${NUM}, ${NUM}, ${NUM}, ${NUM}`);

function parseScreenshotName(name) {
  const m = POS.exec(String(name));
  if (!m) return null;
  const [x, y, z, qx, qy, qz, qw] = m.slice(1, 8).map(Number);
  if (![x, y, z, qx, qy, qz, qw].every(Number.isFinite)) return null;
  return { x, y, z, yaw: quaternionToYaw(qx, qy, qz, qw) };
}

// Heading around the vertical (Unity Y) axis, in degrees.
function quaternionToYaw(qx, qy, qz, qw) {
  const siny = 2 * (qw * qy + qx * qz);
  const cosy = 1 - 2 * (qy * qy + qz * qz);
  return Math.atan2(siny, cosy) * 180 / Math.PI;
}

module.exports = { parseScreenshotName, quaternionToYaw };
