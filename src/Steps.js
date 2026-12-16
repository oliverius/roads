// @ts-check
import { bearingDeg, distanceM, lengthM, locate, pointAt, turnDeg } from "./Geo.js";

/**
 * Turns a routing engine's answer into the palace's loci: roads, and the junctions between them.
 * OSRM splits a route at every waypoint and every manoeuvre; here a road is one stretch of the
 * same name, however many pieces it came in, and a junction is wherever the name changes.
 */

/** @typedef {import("./Geo.js").Point} Point */
/** @typedef {"left" | "right" | "straight" | "uturn"} Turn */
/**
 * @typedef {{ id: string, kind: "road", osmName: string, label: string | null, note: string,
 *   bearingDeg: number, distanceM: number, line: Point[] }} Road
 * @typedef {{ id: string, kind: "junction", osmName: string, label: string | null, note: string,
 *   turn: Turn, roundabout: boolean, at: Point }} Junction
 * @typedef {Road | Junction} Step
 * @typedef {{ id: string, label: string, note: string, at: Point }} Pin
 */
/**
 * The parts of an OSRM route (geometries=geojson, steps=true, roundabout_exits=true) used here.
 * @typedef {{ name: string, distance: number, geometry: { coordinates: number[][] },
 *   maneuver: { type: string } }} OsrmStep
 * @typedef {{ steps: OsrmStep[] }} OsrmLeg
 */

/** With roundabout_exits, these steps are the ring itself, from entry to exit. */
const RING_TYPES = new Set(["roundabout", "rotary"]);
/** A small roundabout that OSRM describes as an ordinary turn onto the next road. */
const ROUNDABOUT_TURN = "roundabout turn";
/** Unnamed pieces shorter than this are a junction's connecting bits (a slip lane), not a road. */
const CONNECTOR_MAX_M = 50;
/**
 * A road's heading at a junction is measured over this stretch next to it: far enough out to
 * miss the curve into the junction, near enough to still be that road's direction.
 */
const HEADING_SPAN_M = 30;
const STRAIGHT_MAX_DEG = 30;
const UTURN_MIN_DEG = 150;
/** 6 decimal places of a degree is about 0.1 m: plenty, and keeps the JSON readable. */
const COORD_SCALE = 1e6;

/** @param {OsrmLeg[]} legs @returns {Step[]} */
export function buildSteps(legs) {
  /** @type {{ name: string, line: Point[] }[]} */
  const roads = [];
  /** gaps[i] lies between roads[i] and roads[i + 1]. @type {{ roundabout: boolean, line: Point[] }[]} */
  const gaps = [];
  /** @type {{ roundabout: boolean, line: Point[] } | null} */
  let gap = null;

  for (const leg of legs) {
    for (const step of leg.steps) {
      const type = step.maneuver.type;
      if (type === "arrive") continue;
      const line = step.geometry.coordinates.map(([lon, lat]) => ({ lat: round(lat), lon: round(lon) }));
      const last = roads.at(-1);
      const ring = RING_TYPES.has(type);
      if (last && (ring || (!step.name && step.distance < CONNECTOR_MAX_M))) {
        gap ??= { roundabout: false, line: [] };
        gap.roundabout ||= ring;
        gap.line.push(...line);
      } else if (last && !gap && step.name === last.name && type !== ROUNDABOUT_TURN) {
        appendLine(last.line, line);
      } else {
        if (last) gaps.push({ roundabout: Boolean(gap?.roundabout) || type === ROUNDABOUT_TURN, line: gap?.line ?? [] });
        gap = null;
        roads.push({ name: step.name, line });
      }
    }
  }

  /** @type {Step[]} */
  const steps = [];
  const nextId = () => `s${steps.length + 1}`;
  roads.forEach((road, i) => {
    if (i > 0) {
      const prev = roads[i - 1].line;
      const inHeading = bearingDeg(pointAt(prev, lengthM(prev) - HEADING_SPAN_M), prev[prev.length - 1]);
      const outHeading = bearingDeg(road.line[0], pointAt(road.line, HEADING_SPAN_M));
      const { roundabout, line: gapLine } = gaps[i - 1];
      steps.push({
        id: nextId(), kind: "junction", osmName: road.name, label: null, note: "",
        turn: classifyTurn(turnDeg(inHeading, outHeading)), roundabout,
        at: gapLine.length ? centroid(gapLine) : road.line[0],
      });
    }
    steps.push({
      id: nextId(), kind: "road", osmName: road.name, label: null, note: "",
      bearingDeg: Math.round(bearingDeg(road.line[0], road.line[road.line.length - 1])),
      distanceM: Math.round(lengthM(road.line)), line: road.line,
    });
  });
  return steps;
}

/** @param {number} angle signed degrees, right positive @returns {Turn} */
export function classifyTurn(angle) {
  const size = Math.abs(angle);
  if (size <= STRAIGHT_MAX_DEG) return "straight";
  if (size >= UTURN_MIN_DEG) return "uturn";
  return angle > 0 ? "right" : "left";
}

/** The same junction met from the other side. @param {Turn} turn @returns {Turn} */
export function reverseTurn(turn) {
  return turn === "left" ? "right" : turn === "right" ? "left" : turn;
}

/**
 * @typedef {{ type: "road", road: Road, headingDeg: number }
 *   | { type: "junction", junction: Junction, turn: Turn, onto: Road }
 *   | { type: "pin", pin: Pin, side: "left" | "right" }} Row
 */

/**
 * The route as a list to read, in either direction. Each pin follows the road it is beside,
 * so the list reads "road, then what you pass on it", both ways.
 * @param {Step[]} steps @param {Pin[]} pins @param {boolean} reversed @returns {Row[]}
 */
export function itinerary(steps, pins, reversed) {
  const roads = /** @type {Road[]} */ (steps.filter((s) => s.kind === "road"));
  /** @type {Point[]} */
  const whole = [];
  /** @type {{ road: Road, startM: number, endM: number }[]} */
  const spans = [];
  for (const road of roads) {
    const startM = whole.length ? lengthM(whole) + distanceM(whole[whole.length - 1], road.line[0]) : 0;
    whole.push(...road.line);
    spans.push({ road, startM, endM: lengthM(whole) });
  }

  /** @type {Map<string, { pin: Pin, alongM: number, sideM: number }[]>} */
  const pinsByRoad = new Map();
  for (const pin of pins) {
    if (!spans.length) break;
    const { alongM, sideM } = locate(whole, pin.at);
    const span = spans.reduce((best, s) => (gapTo(s, alongM) < gapTo(best, alongM) ? s : best));
    const list = pinsByRoad.get(span.road.id) ?? [];
    list.push({ pin, alongM, sideM });
    pinsByRoad.set(span.road.id, list);
  }

  /** @type {Row[]} */
  const rows = [];
  const order = reversed ? [...steps].reverse() : steps;
  order.forEach((step, i) => {
    if (step.kind === "junction") {
      const onto = /** @type {Road} */ (order[i + 1]);
      rows.push({ type: "junction", junction: step, turn: reversed ? reverseTurn(step.turn) : step.turn, onto });
      return;
    }
    rows.push({ type: "road", road: step, headingDeg: reversed ? (step.bearingDeg + 180) % 360 : step.bearingDeg });
    const beside = [...(pinsByRoad.get(step.id) ?? [])].sort((a, b) => (reversed ? b.alongM - a.alongM : a.alongM - b.alongM));
    for (const { pin, sideM } of beside) {
      rows.push({ type: "pin", pin, side: (sideM >= 0) !== reversed ? "right" : "left" });
    }
  });
  return rows;
}

/** @param {{ startM: number, endM: number }} span @param {number} m */
function gapTo(span, m) {
  return m < span.startM ? span.startM - m : m > span.endM ? m - span.endM : 0;
}

/** @param {Point[]} into @param {Point[]} more */
function appendLine(into, more) {
  const last = into[into.length - 1];
  const skip = more.length && last && more[0].lat === last.lat && more[0].lon === last.lon ? 1 : 0;
  into.push(...more.slice(skip));
}

/** @param {Point[]} line @returns {Point} */
function centroid(line) {
  const lat = line.reduce((s, p) => s + p.lat, 0) / line.length;
  const lon = line.reduce((s, p) => s + p.lon, 0) / line.length;
  return { lat: round(lat), lon: round(lon) };
}

/** @param {number} degrees */
function round(degrees) {
  return Math.round(degrees * COORD_SCALE) / COORD_SCALE;
}
