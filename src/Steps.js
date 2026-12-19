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
 *   turn: Turn, roundabout: boolean, at: Point, line?: Point[] }} Junction
 * @typedef {Road | Junction} Step
 * @typedef {{ id: string, label: string, note: string, at: Point }} Pin
 */
/**
 * The parts of an OSRM route (geometries=geojson, steps=true) used here.
 * @typedef {{ name: string, distance: number, geometry: { coordinates: number[][] },
 *   maneuver: { type: string, modifier?: string } }} OsrmStep
 * @typedef {{ steps: OsrmStep[] }} OsrmLeg
 */

/** These steps are the ring itself, from entry to exit; the next step ("exit roundabout") leaves it. */
const RING_TYPES = new Set(["roundabout", "rotary"]);
/** A small roundabout that OSRM describes as an ordinary turn onto the next road. */
const ROUNDABOUT_TURN = "roundabout turn";
/** Unnamed pieces shorter than this are a junction's connecting bits (a slip lane), not a road. */
const CONNECTOR_MAX_M = 50;
/**
 * Where a pavement or cycle track crosses the mouth of a side street, OSM names the few metres
 * of crossing after the side street. A named piece shorter than this, with the same road on
 * both sides of it, is such a crossing.
 */
const CROSSING_MAX_M = 20;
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
  /**
   * gaps[i] lies between roads[i] and roads[i + 1]. A U-turn through a gap in a dual
   * carriageway starts out as a turn, so it is taken from OSRM rather than measured.
   * @typedef {{ roundabout: boolean, uturn: boolean, line: Point[] }} Gap
   * @type {Gap[]}
   */
  const gaps = [];
  /** @type {Gap} */
  let gap = { roundabout: false, uturn: false, line: [] };
  /** A waypoint clicked on a roundabout ends one leg inside the ring, and the next leg departs from there, still on it. */
  let inRing = false;

  for (const leg of legs) {
    for (const step of leg.steps) {
      const type = step.maneuver.type;
      if (type === "arrive") continue;
      const line = step.geometry.coordinates.map(([lon, lat]) => ({ lat: round(lat), lon: round(lon) }));
      const last = roads.at(-1);
      /** @type {boolean} */
      const ring = RING_TYPES.has(type) || (type === "depart" && inRing);
      inRing = ring;
      gap.roundabout ||= ring || type === ROUNDABOUT_TURN;
      gap.uturn ||= step.maneuver.modifier === "uturn";
      if (last && (ring || (!step.name && step.distance < CONNECTOR_MAX_M))) {
        gap.line.push(...line);
      } else if (last && step.name === last.name && !gap.roundabout && !gap.uturn && !gap.line.length) {
        appendLine(last.line, line);
      } else {
        if (last) gaps.push(gap);
        gap = { roundabout: false, uturn: false, line: [] };
        roads.push({ name: step.name, line });
      }
    }
  }

  // Carrying straight on along the same road isn't a decision, so it isn't a junction: on foot
  // or by bike, a crossing or a short unnamed pavement often splits a road this way.
  for (let i = 1; i + 1 < roads.length; ) {
    const [before, crossing, after] = roads.slice(i - 1, i + 2);
    const plain = [gaps[i - 1], gaps[i]].every((g) => !g.roundabout && !g.uturn);
    if (before.name === after.name && lengthM(crossing.line) < CROSSING_MAX_M && plain
      && classifyTurn(turnBetween(before.line, after.line)) === "straight") {
      appendLine(before.line, [...gaps[i - 1].line, ...crossing.line, ...gaps[i].line, ...after.line]);
      roads.splice(i, 2);
      gaps.splice(i - 1, 2);
    } else {
      i++;
    }
  }
  for (let i = 1; i < roads.length; ) {
    const gap = gaps[i - 1];
    const straight = classifyTurn(turnBetween(roads[i - 1].line, roads[i].line)) === "straight";
    if (roads[i].name === roads[i - 1].name && straight && !gap.roundabout && !gap.uturn) {
      appendLine(roads[i - 1].line, [...gap.line, ...roads[i].line]);
      roads.splice(i, 1);
      gaps.splice(i - 1, 1);
    } else {
      i++;
    }
  }

  /** @type {Step[]} */
  const steps = [];
  const nextId = () => `s${steps.length + 1}`;
  roads.forEach((road, i) => {
    if (i > 0) {
      const { roundabout, uturn, line: gapLine } = gaps[i - 1];
      steps.push({
        id: nextId(), kind: "junction", osmName: road.name, label: null, note: "",
        turn: uturn ? "uturn" : classifyTurn(turnBetween(roads[i - 1].line, road.line)), roundabout,
        at: gapLine.length ? centroid(gapLine) : road.line[0],
        // The way through (a roundabout's ring, a slip lane): without it the map would cut straight across.
        ...(gapLine.length > 1 ? { line: gapLine } : {}),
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

/** Signed turn from the end of one road onto the start of the next. @param {Point[]} from @param {Point[]} to */
function turnBetween(from, to) {
  const inHeading = bearingDeg(pointAt(from, lengthM(from) - HEADING_SPAN_M), from[from.length - 1]);
  const outHeading = bearingDeg(to[0], pointAt(to, HEADING_SPAN_M));
  return turnDeg(inHeading, outHeading);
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
