import test from "node:test";
import assert from "node:assert/strict";
import { routeUrls } from "../src/Osrm.js";

const waypoints = [{ lat: 51.5, lon: -0.1 }, { lat: 51.5, lon: -0.09 }, { lat: 51.51, lon: -0.09 }];

test("driving tries the direction of travel first, then without", () => {
  const [directed, plain] = routeUrls(waypoints, "car");
  assert.ok(directed.startsWith("https://router.project-osrm.org/route/v1/driving/-0.1,51.5;-0.09,51.5;-0.09,51.51?"));
  assert.ok(directed.endsWith("&bearings=;90,90;0,90"));
  assert.ok(!plain.includes("bearings"));
});

test("cycling uses the bike server and keeps the direction of travel", () => {
  const [directed, plain] = routeUrls(waypoints, "bike");
  assert.ok(directed.startsWith("https://routing.openstreetmap.de/routed-bike/route/v1/driving/-0.1,51.5;"));
  assert.ok(directed.endsWith("&bearings=;90,90;0,90"));
  assert.ok(!plain.includes("bearings"));
});

test("walking uses the foot server, with no direction", () => {
  const urls = routeUrls(waypoints, "foot");
  assert.equal(urls.length, 1);
  assert.ok(urls[0].startsWith("https://routing.openstreetmap.de/routed-foot/route/v1/driving/-0.1,51.5;"));
  assert.ok(!urls[0].includes("bearings"));
});
