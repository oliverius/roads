// @ts-check
import { bearingDeg } from "./Geo.js";

/**
 * Asks OSRM's public server for the roads between consecutive waypoints. That server is for
 * light use (about one request a second), which tracing a route by hand stays well within;
 * the result is saved, so a saved route never asks again.
 */

/** @typedef {import("./Geo.js").Point} Point */
/** @typedef {import("./Steps.js").OsrmLeg} OsrmLeg */

const SERVER = "https://router.project-osrm.org/route/v1/driving/";
/**
 * A click snaps to the nearest road, and on a dual carriageway that can be the one going the
 * other way: the route then runs on to the next roundabout and comes back. So each click after
 * the first carries the direction from the previous click, and only roads within this many
 * degrees of it may take the click.
 */
const BEARING_TOLERANCE_DEG = 90;

/** @param {Point[]} waypoints at least two @returns {Promise<OsrmLeg[]>} */
export async function fetchLegs(waypoints) {
  const coords = waypoints.map((p) => `${p.lon},${p.lat}`).join(";");
  const bearings = waypoints
    .map((p, i) => (i ? `${Math.round(bearingDeg(waypoints[i - 1], p)) % 360},${BEARING_TOLERANCE_DEG}` : ""))
    .join(";");
  const base = `${SERVER}${coords}?steps=true&geometries=geojson&overview=false`;
  const directed = await request(`${base}&bearings=${bearings}`);
  if (directed.legs) return directed.legs;
  // A click on a roundabout's far side can face against the traffic there; then any road will do.
  const plain = await request(base);
  return plain.legs ?? fail(plain.code);
}

/** @param {string} url @returns {Promise<{ code: string, legs?: OsrmLeg[] }>} */
async function request(url) {
  let response;
  try {
    response = await fetch(url);
  } catch {
    throw new Error("Couldn't reach the routing server. Check the connection and try again.");
  }
  const body = await response.json().catch(() => null);
  return { code: body?.code ?? `HTTP ${response.status}`, legs: body?.code === "Ok" ? body.routes[0].legs : undefined };
}

/** @param {string} code @returns {never} */
function fail(code) {
  throw new Error(code === "NoRoute" ? "No road connects those clicks." : "The routing server couldn't route that. Try again.");
}
