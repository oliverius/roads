// @ts-check

/**
 * Saved routes: one JSON document, the same in localStorage and in an exported file, so what
 * you read in an export is exactly what the app keeps.
 */

/** @typedef {import("./Geo.js").Point} Point */
/** @typedef {import("./Steps.js").Step} Step */
/** @typedef {import("./Steps.js").Pin} Pin */
/** How the route is travelled, which decides the roads it may use. @typedef {"foot" | "bike" | "car"} Profile */
/** @typedef {{ id: string, name: string, profile: Profile, waypoints: Point[], steps: Step[], pins: Pin[] }} Route */
/** @typedef {{ version: 1, routes: Route[] }} Document */

export const STORAGE_KEY = "oliverius.roads";
const TURNS = ["left", "right", "straight", "uturn"];
const PROFILES = ["foot", "bike", "car"];

export class Store {
  #storage;

  /** @param {Pick<Storage, "getItem" | "setItem"> | null} storage */
  constructor(storage = safeLocalStorage()) {
    this.#storage = storage;
  }

  /** Saved routes; unreadable data reads as none rather than breaking the app. @returns {Route[]} */
  load() {
    try {
      return parseDocument(this.#storage?.getItem(STORAGE_KEY) ?? '{"version":1,"routes":[]}').routes;
    } catch {
      return [];
    }
  }

  /** @param {Route[]} routes @returns {boolean} false when the browser refused to store it */
  save(routes) {
    try {
      this.#storage?.setItem(STORAGE_KEY, toJson(routes));
      return Boolean(this.#storage);
    } catch {
      return false;
    }
  }
}

/**
 * Small preferences (help at startup, the last route open), each under its own sub-key: they
 * aren't route data, so they stay out of the document and out of exports.
 */
export class Settings {
  #storage;

  /** @param {Pick<Storage, "getItem" | "setItem"> | null} storage */
  constructor(storage = safeLocalStorage()) {
    this.#storage = storage;
  }

  /** @param {string} name @returns {string | null} */
  get(name) {
    try {
      return this.#storage?.getItem(`${STORAGE_KEY}.${name}`) ?? null;
    } catch {
      return null;
    }
  }

  /** @param {string} name @param {string} value */
  set(name, value) {
    try {
      this.#storage?.setItem(`${STORAGE_KEY}.${name}`, value);
    } catch {
      // Not saving a preference costs nothing worth telling anyone about.
    }
  }
}

/** @param {Route[]} routes */
export function toJson(routes) {
  /** @type {Document} */
  const doc = { version: 1, routes };
  return JSON.stringify(doc, null, 2);
}

/**
 * Reads and checks a document, for imports and storage alike.
 * @param {string} text @returns {Document} @throws {Error} saying what is wrong
 */
export function parseDocument(text) {
  /** @type {any} */
  let doc;
  try {
    doc = JSON.parse(text);
  } catch {
    throw new Error("That file isn't JSON.");
  }
  if (!doc || doc.version !== 1 || !Array.isArray(doc.routes)) throw new Error("That file isn't a roads export.");
  doc.routes = doc.routes.map((/** @type {any} */ route, /** @type {number} */ i) => {
    const where = `Route ${i + 1}`;
    check(isText(route?.id) && isText(route.name), `${where} needs an id and a name.`);
    // Routes from before walking existed were all driven.
    const profile = route.profile ?? "car";
    check(PROFILES.includes(profile), `${where} has an unknown profile.`);
    check(Array.isArray(route.waypoints) && route.waypoints.every(isPoint), `${where} has a bad waypoint.`);
    check(Array.isArray(route.steps) && route.steps.every(isStep), `${where} has a bad step.`);
    check(Array.isArray(route.pins) && route.pins.every(isPin), `${where} has a bad pin.`);
    return { id: route.id, name: route.name, profile, waypoints: route.waypoints, steps: route.steps, pins: route.pins };
  });
  return doc;
}

/** @param {unknown} ok @param {string} message */
function check(ok, message) {
  if (!ok) throw new Error(message);
}

/** @param {unknown} v @returns {v is string} */
const isText = (v) => typeof v === "string";

/** @param {any} p */
const isPoint = (p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;

/** @param {any} s */
function isStep(s) {
  if (!isText(s?.id) || !isText(s.osmName) || !isText(s.note) || !(s.label === null || isText(s.label))) return false;
  if (s.kind === "road") {
    return Number.isFinite(s.bearingDeg) && Number.isFinite(s.distanceM) && Array.isArray(s.line) && s.line.length > 0 && s.line.every(isPoint);
  }
  return s.kind === "junction" && TURNS.includes(s.turn) && typeof s.roundabout === "boolean" && isPoint(s.at)
    && (s.line === undefined || (Array.isArray(s.line) && s.line.every(isPoint)));
}

/** @param {any} p */
const isPin = (p) => isText(p?.id) && isText(p.label) && isText(p.note) && isPoint(p.at);

/** @returns {Storage | null} */
function safeLocalStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}
