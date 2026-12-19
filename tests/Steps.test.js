import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSteps, classifyTurn, itinerary, reverseTurn } from "../src/Steps.js";

const origin = { lat: 51.5, lon: -0.1 };
const M_PER_DEG = 111195.08;
/** [lon, lat] (OSRM's order) for a point `east` and `north` metres from origin. */
const ll = (east, north) => [
  origin.lon + east / (M_PER_DEG * Math.cos((origin.lat * Math.PI) / 180)),
  origin.lat + north / M_PER_DEG,
];
const pt = (east, north) => {
  const [lon, lat] = ll(east, north);
  return { lat, lon };
};
/** An OSRM step through the given [east, north] points. */
const step = (name, type, ...points) => ({
  name,
  distance: points.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - points[i][0], p[1] - points[i][1]), 0),
  geometry: { coordinates: points.map((p) => ll(...p)) },
  maneuver: { type },
});

// Home on Elm Close, north 400 m, right onto Mill Lane for 1100 m, then left at a roundabout
// onto High Street. Two legs, because the user clicked a waypoint halfway along Mill Lane.
const legs = [
  {
    steps: [
      step("Elm Close", "depart", [0, 0], [0, 400]),
      step("Mill Lane", "turn", [0, 400], [550, 400]),
      step("", "arrive", [550, 400]),
    ],
  },
  {
    steps: [
      step("Mill Lane", "depart", [550, 400], [1085, 400]),
      step("", "roundabout", [1085, 400], [1100, 385], [1115, 400], [1100, 415]),
      step("High Street", "exit roundabout", [1100, 415], [1100, 1300]),
      step("", "arrive", [1100, 1300]),
    ],
  },
];

test("roads merge across waypoints, and junctions sit between them", () => {
  const steps = buildSteps(legs);
  assert.deepEqual(steps.map((s) => `${s.kind}:${s.osmName}`), [
    "road:Elm Close", "junction:Mill Lane", "road:Mill Lane", "junction:High Street", "road:High Street",
  ]);
  assert.deepEqual(steps.map((s) => s.id), ["s1", "s2", "s3", "s4", "s5"]);
  const [elm, j1, mill, j2, high] = steps;
  assert.equal(elm.distanceM, 400);
  assert.equal(elm.bearingDeg, 0);
  assert.equal(mill.distanceM, 1085);
  assert.equal(mill.bearingDeg, 90);
  assert.equal(high.bearingDeg, 0);
  assert.equal(j1.turn, "right");
  assert.equal(j1.roundabout, false);
  assert.equal(j2.turn, "left");
  assert.equal(j2.roundabout, true);
  assert.ok(Math.abs(j2.at.lon - pt(1100, 400).lon) < 2e-5);
  // The ring is kept, so the map draws the way round rather than straight across.
  assert.equal(j2.kind === "junction" && j2.line?.length, 4);
  assert.equal(j1.kind === "junction" && j1.line, undefined);
  assert.equal(elm.label, null);
  assert.equal(elm.note, "");
});

test("a short unnamed slip lane belongs to the junction", () => {
  const steps = buildSteps([{
    steps: [
      step("A Road", "depart", [0, 0], [0, 300]),
      step("", "turn", [0, 300], [20, 320]),
      step("B Road", "turn", [20, 320], [400, 320]),
    ],
  }]);
  assert.deepEqual(steps.map((s) => s.osmName), ["A Road", "B Road", "B Road"]);
  assert.equal(steps[1].turn, "right");
});

test("turn classes and their reverse", () => {
  assert.equal(classifyTurn(10), "straight");
  assert.equal(classifyTurn(-90), "left");
  assert.equal(classifyTurn(120), "right");
  assert.equal(classifyTurn(-170), "uturn");
  assert.equal(reverseTurn("left"), "right");
  assert.equal(reverseTurn("right"), "left");
  assert.equal(reverseTurn("straight"), "straight");
});

test("itinerary forward and reversed, pins beside their road", () => {
  const steps = buildSteps(legs);
  const pins = [
    { id: "p1", label: "Church", note: "", at: pt(200, 420) },
    { id: "p2", label: "Post office", note: "", at: pt(1115, 800) },
    { id: "p3", label: "Bench", note: "", at: pt(700, 380) },
  ];
  const describe = (rows) => rows.map((r) =>
    r.type === "road" ? `road ${r.road.osmName} ${r.headingDeg}`
      : r.type === "junction" ? `${r.turn} onto ${r.onto.osmName}`
        : `pin ${r.pin.label} ${r.side}`);

  assert.deepEqual(describe(itinerary(steps, pins, false)), [
    "road Elm Close 0",
    "right onto Mill Lane",
    "road Mill Lane 90",
    "pin Church left",
    "pin Bench right",
    "left onto High Street",
    "road High Street 0",
    "pin Post office right",
  ]);
  assert.deepEqual(describe(itinerary(steps, pins, true)), [
    "road High Street 180",
    "pin Post office left",
    "right onto Mill Lane",
    "road Mill Lane 270",
    "pin Bench left",
    "pin Church right",
    "left onto Elm Close",
    "road Elm Close 180",
  ]);
});

test("a real OSRM route: roundabouts, a U-turn, and a waypoint on a service road", () => {
  const url = new URL("./fixtures/osrm-milton-keynes.json", import.meta.url);
  const route = JSON.parse(readFileSync(url, "utf8")).routes[0];
  const steps = buildSteps(route.legs);
  const junctions = steps.filter((s) => s.kind === "junction")
    .map((j) => `${j.turn}${j.roundabout ? " at roundabout" : ""} onto ${j.osmName}`);
  assert.deepEqual(junctions, [
    "right onto V7 Saxon Gate",
    "uturn onto V7 Saxon Gate",
    "left onto Avebury Boulevard",
    "left at roundabout onto Marlborough Gate",
    "uturn onto Marlborough Gate",
    "left at roundabout onto Avebury Boulevard",
    "right at roundabout onto Enmore Gate",
    "left at roundabout onto H6 Childs Way",
    "left at roundabout onto Overgate",
  ]);
});

test("a waypoint clicked on a roundabout stays part of that junction", () => {
  const steps = buildSteps([
    {
      steps: [
        step("Saxon Gate", "depart", [0, 0], [0, 485]),
        step("South Saxon Roundabout", "rotary", [0, 485], [15, 500], [30, 485]),
        step("South Saxon Roundabout", "arrive", [30, 485]),
      ],
    },
    {
      steps: [
        step("South Saxon Roundabout", "depart", [30, 485], [15, 470]),
        step("Childs Way", "exit rotary", [15, 470], [-400, 470]),
      ],
    },
  ]);
  assert.deepEqual(steps.map((s) => `${s.kind}:${s.osmName}`), ["road:Saxon Gate", "junction:Childs Way", "road:Childs Way"]);
  assert.equal(steps[1].roundabout, true);
  assert.equal(steps[1].turn, "left");
});

test("a cycle track crossing a side street's mouth stays one road; a real turn into the side street doesn't", () => {
  const steps = buildSteps([{
    steps: [
      step("Victoria Embankment", "depart", [0, 0], [0, 200]),
      step("Carmelite Street", "continue", [0, 200], [0, 204]),
      step("Victoria Embankment", "continue", [0, 204], [0, 400]),
      step("Temple Avenue", "turn", [0, 400], [-60, 400]),
    ],
  }]);
  assert.deepEqual(steps.map((s) => (s.kind === "road" ? `${s.osmName} ${s.distanceM}` : s.turn)),
    ["Victoria Embankment 400", "left", "Temple Avenue 60"]);
});

test("straight on along the same road across a crossing is one road, a turn back onto it is not", () => {
  const steps = buildSteps([{
    steps: [
      step("Whitehall", "depart", [0, 0], [0, -160]),
      step("", "continue", [0, -160], [2, -175]),
      step("Whitehall", "continue", [2, -175], [2, -300]),
      step("", "turn", [2, -300], [40, -300]),
      step("Whitehall", "turn", [40, -300], [40, -200]),
    ],
  }]);
  assert.deepEqual(steps.map((s) => (s.kind === "road" ? `road ${s.distanceM}` : s.turn)), ["road 300", "uturn", "road 100"]);
});
