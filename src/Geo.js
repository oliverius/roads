// @ts-check

/**
 * Geometry on a city-sized patch of the Earth. Over a few kilometres the sphere departs from a
 * plane by well under a metre, so each calculation projects onto a local plane (equirectangular:
 * longitude scaled by cos(latitude)) and does plane geometry there.
 */

/** @typedef {{ lat: number, lon: number }} Point */

const EARTH_RADIUS_M = 6371008.8;
const RAD = Math.PI / 180;
const M_PER_DEG = EARTH_RADIUS_M * RAD;

/** Metres east (x) and north (y) from `origin` to `p`. @param {Point} origin @param {Point} p */
export function offsetM(origin, p) {
  const cosLat = Math.cos(((origin.lat + p.lat) / 2) * RAD);
  return { x: (p.lon - origin.lon) * M_PER_DEG * cosLat, y: (p.lat - origin.lat) * M_PER_DEG };
}

/** @param {Point} a @param {Point} b */
export function distanceM(a, b) {
  const { x, y } = offsetM(a, b);
  return Math.hypot(x, y);
}

/** Degrees clockwise from north, in [0, 360). @param {Point} a @param {Point} b */
export function bearingDeg(a, b) {
  const { x, y } = offsetM(a, b);
  return (Math.atan2(x, y) / RAD + 360) % 360;
}

/** Signed change of heading in (-180, 180]: positive is a turn to the right. @param {number} before @param {number} after */
export function turnDeg(before, after) {
  const d = ((((after - before) % 360) + 540) % 360) - 180;
  return d === -180 ? 180 : d;
}

const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

/** @param {number} bearing */
export function compass(bearing) {
  return COMPASS[Math.round((((bearing % 360) + 360) % 360) / 45) % 8];
}

/** @param {Point[]} line */
export function lengthM(line) {
  let sum = 0;
  for (let i = 1; i < line.length; i++) sum += distanceM(line[i - 1], line[i]);
  return sum;
}

/** The point `d` metres along `line`, clamped to its ends. @param {Point[]} line @param {number} d @returns {Point} */
export function pointAt(line, d) {
  if (d <= 0) return line[0];
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const seg = distanceM(a, b);
    if (d <= seg) {
      const t = seg ? d / seg : 0;
      return { lat: a.lat + t * (b.lat - a.lat), lon: a.lon + t * (b.lon - a.lon) };
    }
    d -= seg;
  }
  return line[line.length - 1];
}

/**
 * Where `p` sits relative to `line`: metres along it to the nearest point, and the distance to
 * that point, positive when `p` is on the right of the direction of travel.
 * @param {Point[]} line @param {Point} p
 */
export function locate(line, p) {
  if (line.length < 2) return { alongM: 0, sideM: line.length ? distanceM(line[0], p) : 0 };
  let best = { alongM: 0, sideM: Infinity };
  let start = 0;
  for (let i = 1; i < line.length; i++) {
    const ab = offsetM(line[i - 1], line[i]);
    const ap = offsetM(line[i - 1], p);
    const len = Math.hypot(ab.x, ab.y);
    const t = len ? Math.min(1, Math.max(0, (ap.x * ab.x + ap.y * ab.y) / (len * len))) : 0;
    const dist = Math.hypot(ap.x - t * ab.x, ap.y - t * ab.y);
    if (dist < Math.abs(best.sideM)) {
      // With x east and y north, a positive cross product puts p anticlockwise of travel: the left.
      const cross = ab.x * ap.y - ab.y * ap.x;
      best = { alongM: start + t * len, sideM: cross > 0 ? -dist : dist };
    }
    start += len;
  }
  return best;
}
