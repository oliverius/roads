// @ts-check
import { fetchLegs } from "./Osrm.js";
import { buildSteps } from "./Steps.js";
import { Store, parseDocument, toJson } from "./Store.js";
import { ListView } from "./views/ListView.js";
import { MapView } from "./views/MapView.js";

/** @typedef {import("./Store.js").Route} Route */
/** @typedef {import("./Store.js").Profile} Profile */
/** @typedef {import("./Geo.js").Point} Point */
/** @typedef {"view" | "trace" | "pin"} Mode */

const store = new Store();
let routes = store.load();
/** @type {Route | null} */
let current = routes[0] ?? null;
/** @type {Mode} */
let mode = "view";
let reversed = false;
/** Ticks are for looking, not part of the route, so they aren't saved. */
const ticked = new Set();
/** Set once you agree, while tracing, to re-route a route whose loci have notes. */
let retraceAgreed = false;
/** Only the latest routing request may update the route: clicks can outrun the server. */
let routingRequest = 0;

const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
const routeSelect = /** @type {HTMLSelectElement} */ ($("route-select"));
const routeName = /** @type {HTMLInputElement} */ ($("route-name"));
const importFile = /** @type {HTMLInputElement} */ ($("import-file"));

const map = new MapView($("map"), {
  onClick: (p) => {
    if (mode === "trace") addWaypoint(p);
    else if (mode === "pin") addPin(p);
  },
  onPinMoved: (id, p) => {
    const pin = current?.pins.find((x) => x.id === id);
    if (!pin) return;
    pin.at = roundPoint(p);
    save();
    render();
  },
});

const list = new ListView($("list"), {
  onTick: (id, on) => {
    if (on) ticked.add(id);
    else ticked.delete(id);
    drawMap();
  },
  onEdit: () => {
    save();
    drawMap();
  },
  onDeletePin: (id) => {
    if (!current) return;
    current.pins = current.pins.filter((p) => p.id !== id);
    ticked.delete(id);
    save();
    render();
  },
  onFocus: (p) => map.panTo(p),
});

$("new-route").addEventListener("click", () => {
  current = { id: `r${Date.now().toString(36)}`, name: `Route ${routes.length + 1}`, profile: "foot", waypoints: [], steps: [], pins: [] };
  routes.push(current);
  ticked.clear();
  reversed = false;
  setMode("trace");
  save();
  render();
  routeName.focus();
  routeName.select();
});

$("delete-route").addEventListener("click", () => {
  if (!current) return status("There's no route to delete.");
  if (!confirm(`Delete "${current.name}", with its labels, notes and pins? This can't be undone.`)) return;
  routes = routes.filter((r) => r !== current);
  current = routes[0] ?? null;
  ticked.clear();
  setMode("view");
  save();
  render();
  if (current) map.fit(current);
});

routeSelect.addEventListener("change", () => {
  current = routes.find((r) => r.id === routeSelect.value) ?? null;
  ticked.clear();
  reversed = false;
  setMode("view");
  render();
  if (current) map.fit(current);
});

routeName.addEventListener("input", () => {
  if (!current) return;
  current.name = routeName.value;
  save();
  fillRouteSelect();
});

$("walk").addEventListener("click", () => setProfile("foot"));
$("drive").addEventListener("click", () => setProfile("car"));

$("trace").addEventListener("click", () => {
  if (!current) return status("Create a route first.");
  setMode(mode === "trace" ? "view" : "trace");
});

$("add-pin").addEventListener("click", () => {
  if (!current) return status("Create a route first.");
  setMode(mode === "pin" ? "view" : "pin");
});

$("undo-click").addEventListener("click", () => {
  if (!current?.waypoints.length) return status("No clicks to undo.");
  if (!agreeToRetrace()) return;
  current.waypoints.pop();
  route();
});

$("reverse").addEventListener("click", () => {
  reversed = !reversed;
  $("reverse").setAttribute("aria-pressed", String(reversed));
  render();
});

$("export").addEventListener("click", () => {
  const url = URL.createObjectURL(new Blob([toJson(routes)], { type: "application/json" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: "roads.json" });
  link.click();
  URL.revokeObjectURL(url);
});

$("import").addEventListener("click", () => importFile.click());
importFile.addEventListener("change", async () => {
  const file = importFile.files?.[0];
  importFile.value = "";
  if (!file) return;
  try {
    const imported = parseDocument(await file.text()).routes;
    for (const route of imported) {
      const at = routes.findIndex((r) => r.id === route.id);
      if (at >= 0) routes[at] = route;
      else routes.push(route);
    }
    current = imported[0] ?? current;
    ticked.clear();
    save();
    render();
    if (current) map.fit(current);
    status(`Imported ${imported.length} route${imported.length === 1 ? "" : "s"}.`);
  } catch (error) {
    status(/** @type {Error} */ (error).message);
  }
});

$("place-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const query = /** @type {HTMLInputElement} */ ($("place")).value.trim();
  if (!query) return status("Type a town or a street first.");
  try {
    const response = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`);
    const [place] = await response.json();
    if (!place) return status(`Couldn't find "${query}".`);
    map.showBox(/** @type {[number, number, number, number]} */ (place.boundingbox.map(Number)));
    status("");
  } catch {
    status("Couldn't reach the place search. Check the connection.");
  }
});

/** @param {Point} p */
function addWaypoint(p) {
  if (!current || !agreeToRetrace()) return;
  current.waypoints.push(roundPoint(p));
  route();
}

/** @param {Point} p */
function addPin(p) {
  if (!current) return;
  const next = Math.max(0, ...current.pins.map((x) => Number(x.id.slice(1)) || 0)) + 1;
  current.pins.push({ id: `p${next}`, label: "", note: "", at: roundPoint(p) });
  save();
  render();
  /** @type {HTMLInputElement | null} */ (document.querySelector(`[data-id="p${next}"] .label`))?.focus();
}

/** @param {Profile} profile */
function setProfile(profile) {
  if (!current) return status("Create a route first.");
  if (current.profile === profile) return;
  const traced = current.waypoints.length > 1;
  if (traced && !agreeToRetrace()) return;
  current.profile = profile;
  if (traced) route();
  else {
    save();
    render();
  }
}

/** Re-routing rebuilds the steps, so their labels and notes would go: ask once per tracing. */
function agreeToRetrace() {
  if (!current || retraceAgreed) return true;
  const hasWords = current.steps.some((s) => s.label !== null || s.note !== "");
  if (!hasWords) return true;
  retraceAgreed = confirm("Changing the route rebuilds its roads and junctions, and their labels and notes go with them. Pins stay. Carry on?");
  if (!retraceAgreed) setMode("view");
  return retraceAgreed;
}

/** Asks for the roads through the current waypoints and rebuilds the steps. */
async function route() {
  if (!current) return;
  const target = current;
  const request = ++routingRequest;
  if (target.waypoints.length < 2) {
    target.steps = [];
    save();
    render();
    return;
  }
  status("Finding the roads…");
  render();
  try {
    const legs = await fetchLegs(target.waypoints, target.profile);
    if (request !== routingRequest) return;
    target.steps = buildSteps(legs);
    ticked.clear();
    status("");
  } catch (error) {
    if (request !== routingRequest) return;
    status(/** @type {Error} */ (error).message);
  }
  save();
  render();
}

/** @param {Mode} next */
function setMode(next) {
  mode = next;
  if (next === "trace") retraceAgreed = false;
  $("trace").setAttribute("aria-pressed", String(mode === "trace"));
  $("add-pin").setAttribute("aria-pressed", String(mode === "pin"));
  $("hint").textContent =
    mode === "trace" ? "Click each junction along your route, in order. Click Trace again when you're done."
      : mode === "pin" ? "Click the map to drop a pin. Drag a pin to move it."
        : "";
  drawMap();
}

function save() {
  if (!store.save(routes)) status("This browser isn't saving. Export your routes to keep them.");
}

/** @param {string} text */
function status(text) {
  $("status").textContent = text;
}

function fillRouteSelect() {
  routeSelect.replaceChildren(...routes.map((r) => {
    const option = document.createElement("option");
    option.value = r.id;
    option.textContent = r.name || "Unnamed route";
    return option;
  }));
  if (!routes.length) {
    const option = document.createElement("option");
    option.textContent = "No routes yet";
    routeSelect.append(option);
  }
  if (current) routeSelect.value = current.id;
}

function drawMap() {
  map.render(current, ticked, mode === "trace");
}

function render() {
  fillRouteSelect();
  routeName.value = current?.name ?? "";
  $("walk").setAttribute("aria-pressed", String(current?.profile === "foot"));
  $("drive").setAttribute("aria-pressed", String(current?.profile === "car"));
  list.render(current, reversed, ticked);
  drawMap();
}

/** @param {Point} p */
function roundPoint(p) {
  return { lat: Math.round(p.lat * 1e6) / 1e6, lon: Math.round(p.lon * 1e6) / 1e6 };
}

render();
if (current) map.fit(current);
