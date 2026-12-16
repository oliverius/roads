import test from "node:test";
import assert from "node:assert/strict";
import { bearingDeg, compass, distanceM, lengthM, locate, pointAt, turnDeg } from "../src/Geo.js";

const origin = { lat: 51.5, lon: -0.1 };
/** A point `east` and `north` metres from origin. */
const at = (east, north) => ({
  lat: origin.lat + north / 111195.08,
  lon: origin.lon + east / (111195.08 * Math.cos((origin.lat * Math.PI) / 180)),
});

test("distance and bearing on the local plane", () => {
  assert.ok(Math.abs(distanceM(origin, at(300, 400)) - 500) < 0.5);
  assert.ok(Math.abs(bearingDeg(origin, at(0, 100)) - 0) < 0.1);
  assert.ok(Math.abs(bearingDeg(origin, at(100, 0)) - 90) < 0.1);
  assert.ok(Math.abs(bearingDeg(origin, at(0, -100)) - 180) < 0.1);
  assert.ok(Math.abs(bearingDeg(origin, at(-100, 0)) - 270) < 0.1);
});

test("turn angle is signed, right positive, and wraps through north", () => {
  assert.equal(turnDeg(0, 90), 90);
  assert.equal(turnDeg(90, 0), -90);
  assert.equal(turnDeg(350, 10), 20);
  assert.equal(turnDeg(10, 350), -20);
  assert.equal(turnDeg(0, 180), 180);
  assert.equal(turnDeg(180, 0), 180);
});

test("compass points", () => {
  assert.equal(compass(0), "N");
  assert.equal(compass(359), "N");
  assert.equal(compass(44), "NE");
  assert.equal(compass(200), "S");
  assert.equal(compass(-90), "W");
});

test("length and point along a bent line", () => {
  const line = [at(0, 0), at(0, 100), at(100, 100)];
  assert.ok(Math.abs(lengthM(line) - 200) < 0.2);
  const mid = pointAt(line, 150);
  assert.ok(distanceM(mid, at(50, 100)) < 0.2);
  assert.deepEqual(pointAt(line, -5), line[0]);
  assert.deepEqual(pointAt(line, 999), line[2]);
});

test("locate gives distance along and which side", () => {
  const line = [at(0, 0), at(0, 100), at(100, 100)];
  const right = locate(line, at(10, 50));
  assert.ok(Math.abs(right.alongM - 50) < 0.2);
  assert.ok(Math.abs(right.sideM - 10) < 0.2);
  const left = locate(line, at(50, 120));
  assert.ok(Math.abs(left.alongM - 150) < 0.2);
  assert.ok(Math.abs(left.sideM + 20) < 0.2);
});
