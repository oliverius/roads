import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Settings, Store, STORAGE_KEY, parseDocument, toJson } from "../src/Store.js";

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), data };
}

const route = {
  id: "r1",
  name: "Home → Supermarket",
  profile: "foot",
  waypoints: [{ lat: 51.5, lon: -0.1 }, { lat: 51.51, lon: -0.09 }],
  steps: [
    { id: "s1", kind: "road", osmName: "Elm Close", label: null, note: "", bearingDeg: 0, distanceM: 400,
      line: [{ lat: 51.5, lon: -0.1 }, { lat: 51.5036, lon: -0.1 }] },
    { id: "s2", kind: "junction", osmName: "Mill Lane", label: "The cheese corner", note: "giant cheese",
      turn: "right", roundabout: false, at: { lat: 51.5036, lon: -0.1 } },
  ],
  pins: [{ id: "p1", label: "Ice cream", note: "", at: { lat: 51.504, lon: -0.099 } }],
};

test("saves and loads under the agreed key", () => {
  const storage = memoryStorage();
  assert.equal(new Store(storage).save([route]), true);
  assert.ok(storage.data.has(STORAGE_KEY));
  assert.equal(STORAGE_KEY, "oliverius.roads");
  assert.deepEqual(new Store(storage).load(), [route]);
});

test("no storage or bad data reads as no routes", () => {
  assert.deepEqual(new Store(null).load(), []);
  assert.equal(new Store(null).save([route]), false);
  assert.deepEqual(new Store(memoryStorage({ [STORAGE_KEY]: "{oops" })).load(), []);
});

test("export round-trips and imports say what is wrong", () => {
  assert.deepEqual(parseDocument(toJson([route])).routes, [route]);
  assert.throws(() => parseDocument("nope"), /isn't JSON/);
  assert.throws(() => parseDocument('{"version":2,"routes":[]}'), /isn't a roads export/);
  const badPin = { ...route, pins: [{ id: "p1", label: "x", note: "", at: { lat: 99, lon: 0 } }] };
  assert.throws(() => parseDocument(toJson([badPin])), /Route 1 has a bad pin/);
  const badTurn = { ...route, steps: [{ ...route.steps[1], turn: "sideways" }] };
  assert.throws(() => parseDocument(toJson([badTurn])), /bad step/);
});

test("routes saved before walking existed read as driven, and the profile is checked", () => {
  const { profile, ...old } = route;
  const [read] = parseDocument(JSON.stringify({ version: 1, routes: [old] })).routes;
  assert.equal(read.profile, "car");
  assert.deepEqual(Object.keys(read), ["id", "name", "profile", "waypoints", "steps", "pins"]);
  assert.throws(() => parseDocument(toJson([{ ...route, profile: "horse" }])), /unknown profile/);
});

test("settings live under their own sub-keys, apart from the routes", () => {
  const storage = memoryStorage();
  const settings = new Settings(storage);
  assert.equal(settings.get("help"), null);
  settings.set("help", "hidden");
  assert.equal(settings.get("help"), "hidden");
  assert.deepEqual([...storage.data.keys()], ["oliverius.roads.help"]);
});

test("the shipped samples are valid routes, one for each way of travelling", () => {
  const { routes } = parseDocument(readFileSync(new URL("../src/samples.json", import.meta.url), "utf8"));
  assert.deepEqual(routes.map((r) => r.profile), ["foot", "bike", "car"]);
  assert.ok(routes.every((r) => r.id.startsWith("sample-") && r.steps.length > 0));
});
