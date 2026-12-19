// @ts-check
import { bearingDeg } from "./Geo.js";

/**
 * Asks an OSRM server for the roads between consecutive waypoints. Both servers are for light
 * use (about one request a second), which tracing a route by hand stays well within; the
 * result is saved, so a saved route never asks again.
 */

/** @typedef {import("./Geo.js").Point} Point */
/** @typedef {import("./Steps.js").OsrmLeg} OsrmLeg */
/** @typedef {import("./Store.js").Profile} Profile */

/**
 * OSRM's own demo server only routes cars. The FOSSGIS servers behind openstreetmap.org's
 * directions run the same software with foot and bike profiles; the "driving" in their path is ignored.
 * @type {Record<Profile, string>}
 */
const SERVERS = {
  car: "https://router.project-osrm.org/route/v1/driving/",
  foot: "https://routing.openstreetmap.de/routed-foot/route/v1/driving/",
  bike: "https://routing.openstreetmap.de/routed-bike/route/v1/driving/",
};
/**
 * A click snaps to the nearest road, and on a dual carriageway that can be the one going the
 * other way: the route then runs on to the next roundabout and comes back. So when driving or
 * cycling (bikes keep to one-way streets too), each click after the first carries the direction
 * from the previous click, and only roads within this many degrees of it may take the click.
 * On foot no way is one-way, so there's nothing to guard against.
 */
const BEARING_TOLERANCE_DEG = 90;

/**
 * The request to try first and, when driving or cycling, the one to fall back on.
 * @param {Point[]} waypoints @param {Profile} profile @returns {string[]}
 */
export function routeUrls(waypoints, profile) {
  const coords = waypoints.map((p) => `${p.lon},${p.lat}`).join(";");
  const plain = `${SERVERS[profile]}${coords}?steps=true&geometries=geojson&overview=false`;
  if (profile === "foot") return [plain];
  const bearings = waypoints
    .map((p, i) => (i ? `${Math.round(bearingDeg(waypoints[i - 1], p)) % 360},${BEARING_TOLERANCE_DEG}` : ""))
    .join(";");
  // A click on a roundabout's far side can face against the traffic there; then any road will do.
  return [`${plain}&bearings=${bearings}`, plain];
}

/** @param {Point[]} waypoints at least two @param {Profile} profile @returns {Promise<OsrmLeg[]>} */
export async function fetchLegs(waypoints, profile) {
  let code = "";
  for (const url of routeUrls(waypoints, profile)) {
    const answer = await request(url);
    if (answer.legs) return answer.legs;
    code = answer.code;
  }
  throw new Error(code === "NoRoute" ? "No road connects those clicks." : "The routing server couldn't route that. Try again.");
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
