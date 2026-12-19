// @ts-check
import { fetchLegs } from "./Osrm.js";
import { buildSteps } from "./Steps.js";
import { Settings, Store, parseDocument, toJson } from "./Store.js";
import { makeDivider } from "./views/Divider.js";
import { ListView } from "./views/ListView.js";
import { MapView, ROUTE_COLOURS } from "./views/MapView.js";
import sampleDocument from "./samples.json" with { type: "json" };

/** @typedef {import("./Store.js").Route} Route */
/** @typedef {import("./Store.js").Profile} Profile */
/** @typedef {import("./Geo.js").Point} Point */
/** @typedef {"view" | "trace" | "pin"} Mode */
/** @typedef {import("./views/MapView.js").RouteColour} RouteColour */

const store = new Store();
const settings = new Settings();
let routes = store.load();
/** Samples ship with the page and aren't saved; changing one makes it yours (see `adopt`). */
const freshSamples = () => parseDocument(JSON.stringify(sampleDocument)).routes;
let samples = freshSamples();
/** @type {Route | null} */
let current = byId(settings.get("last")) ?? routes[0] ?? samples[0];
/** @type {Mode} */
let mode = "view";
let reversed = false;
/** Ticks are for looking, not part of the route, so they aren't saved. */
const ticked = new Set();
/** Set once you agree, while tracing, to re-route a route whose loci have notes. */
let retraceAgreed = false;
/** Hiding the route is for a quick look at the road names under it, so it isn't saved. */
let showRoute = true;
/** Only the latest routing request may update the route: clicks can outrun the server. */
let routingRequest = 0;

const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
const routeSelect = /** @type {HTMLSelectElement} */ ($("route-select"));
const routeName = /** @type {HTMLInputElement} */ ($("route-name"));
const importFile = /** @type {HTMLInputElement} */ ($("import-file"));
const helpDialog = /** @type {HTMLDialogElement} */ ($("help-dialog"));
const helpHide = /** @type {HTMLInputElement} */ ($("help-hide"));
const menu = $("menu");
const menuOpen = $("menu-open");
const scrim = $("menu-scrim");
/** Below this width the panel's top rows become a menu that slides in (styles.css says the same). */
const phone = matchMedia("(max-width: 700px)");
const colourOpen = $("colour-open");
const colourList = $("colour-list");

makeDivider($("divider"), /** @type {HTMLElement} */ (document.querySelector(".app")), phone, settings);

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
  current = { id: newId(), name: `Route ${routes.length + 1}`, profile: "foot", waypoints: [], steps: [], pins: [] };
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
  if (isSample(current)) return status("Samples can't be deleted. Change one to make your own copy.");
  if (!confirm(`Delete "${current.name}", with its labels, notes and pins? This can't be undone.`)) return;
  routes = routes.filter((r) => r !== current);
  current = routes[0] ?? samples[0];
  ticked.clear();
  showRoute = true;
  setMode("view");
  save();
  render();
  if (current) map.fit(current);
});

routeSelect.addEventListener("change", () => {
  current = byId(routeSelect.value);
  ticked.clear();
  showRoute = true;
  reversed = false;
  setMode("view");
  render();
  if (current) map.fit(current);
  closeMenu();
});

routeName.addEventListener("input", () => {
  if (!current) return;
  current.name = routeName.value;
  save();
  fillRouteSelect();
  $("route-title").textContent = current.name;
});

$("walk").addEventListener("click", () => setProfile("foot"));
$("bike").addEventListener("click", () => setProfile("bike"));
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
    closeMenu();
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

$("help").addEventListener("click", () => {
  closeMenu();
  helpDialog.showModal();
});
$("help-close").addEventListener("click", () => helpDialog.close());
helpHide.addEventListener("change", () => settings.set("help", helpHide.checked ? "hidden" : "shown"));

menuOpen.addEventListener("click", () => (menu.classList.contains("open") ? closeMenu() : openMenu()));
scrim.addEventListener("click", closeMenu);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && menu.classList.contains("open")) closeMenu();
});
phone.addEventListener("change", closeMenu);

colourList.append(...Object.entries(ROUTE_COLOURS).map(([name, { name: label, value }]) => {
  const button = Object.assign(document.createElement("button"), { className: "swatch-button", ariaLabel: label, title: label });
  button.dataset.colour = name;
  const swatch = Object.assign(document.createElement("span"), { className: "swatch" });
  swatch.style.setProperty("--swatch", value);
  button.append(swatch);
  button.addEventListener("click", () => {
    setColour(/** @type {RouteColour} */ (name));
    closeColours();
    colourOpen.focus();
  });
  return button;
}));
colourOpen.addEventListener("click", () => (colourList.hidden ? openColours() : closeColours()));
document.addEventListener("pointerdown", (event) => {
  if (!colourList.hidden && !colourOpen.closest(".map-tools")?.contains(/** @type {Node} */ (event.target))) closeColours();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !colourList.hidden) {
    closeColours();
    colourOpen.focus();
  }
});

function openColours() {
  colourList.hidden = false;
  colourOpen.setAttribute("aria-expanded", "true");
  /** @type {HTMLElement | null} */ (colourList.querySelector('[aria-pressed="true"]'))?.focus();
}

function closeColours() {
  colourList.hidden = true;
  colourOpen.setAttribute("aria-expanded", "false");
}

$("show-route").addEventListener("click", () => {
  showRoute = !showRoute;
  drawMap();
});

$("fade").addEventListener("click", () => setFaded(!document.querySelector(".map-side")?.classList.contains("faded")));

/** @param {boolean} faded */
function setFaded(faded) {
  /** @type {HTMLElement} */ (document.querySelector(".map-side")).classList.toggle("faded", faded);
  $("fade").setAttribute("aria-pressed", String(faded));
  settings.set("faded", faded ? "yes" : "no");
}

/** @param {RouteColour} name */
function setColour(name) {
  const { value } = ROUTE_COLOURS[name];
  map.routeColour = value;
  settings.set("colour", name);
  /** @type {HTMLElement} */ (colourOpen.querySelector(".swatch")).style.setProperty("--swatch", value);
  for (const button of colourList.querySelectorAll("button")) {
    button.setAttribute("aria-pressed", String(button.dataset.colour === name));
  }
  drawMap();
}

function openMenu() {
  menu.classList.add("open");
  scrim.hidden = false;
  menuOpen.setAttribute("aria-expanded", "true");
  for (const other of outsideMenu()) other.inert = true;
  routeSelect.focus();
}

function closeMenu() {
  if (!menu.classList.contains("open")) return;
  menu.classList.remove("open");
  scrim.hidden = true;
  menuOpen.setAttribute("aria-expanded", "false");
  for (const other of outsideMenu()) other.inert = false;
  if (phone.matches) menuOpen.focus();
}

/** Everything the open menu covers, which keyboard and screen reader should skip until it closes. */
function outsideMenu() {
  const panel = /** @type {HTMLElement} */ (menu.parentElement);
  const rest = /** @type {HTMLElement[]} */ ([...panel.children]).filter((c) => c !== menu && c !== scrim);
  return [/** @type {HTMLElement} */ (document.querySelector(".map-side")), $("divider"), ...rest];
}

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
  adopt();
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
  if (next === "trace") {
    retraceAgreed = false;
    showRoute = true;
  }
  $("trace").setAttribute("aria-pressed", String(mode === "trace"));
  $("add-pin").setAttribute("aria-pressed", String(mode === "pin"));
  $("hint").textContent =
    mode === "trace" ? "Click each junction along your route, in order. Click Trace again when you're done."
      : mode === "pin" ? "Click the map to drop a pin. Drag a pin to move it."
        : "";
  drawMap();
}

/** @param {Route} route */
function isSample(route) {
  return samples.includes(route);
}

/**
 * Every change goes through here (via `save` or `route`): a sample, once changed, becomes one of
 * your routes, and a fresh copy of it goes back among the samples.
 */
function adopt() {
  if (!current || !isSample(current)) return;
  current.id = newId();
  routes.push(current);
  samples = freshSamples();
  fillRouteSelect();
  settings.set("last", current.id);
  status("This is now your own copy of the sample.");
}

function save() {
  adopt();
  if (!store.save(routes)) status("This browser isn't saving. Export your routes to keep them.");
}

/** @param {string} text */
function status(text) {
  $("status").textContent = text;
}

/** @param {string | null} id */
function byId(id) {
  return routes.find((r) => r.id === id) ?? samples.find((r) => r.id === id) ?? null;
}

function newId() {
  return `r${Date.now().toString(36)}`;
}

function fillRouteSelect() {
  /** @param {string} label @param {Route[]} group */
  const optgroup = (label, group) => {
    const element = document.createElement("optgroup");
    element.label = label;
    element.append(...group.map((r) => {
      const option = document.createElement("option");
      option.value = r.id;
      option.textContent = r.name || "Unnamed route";
      return option;
    }));
    return element;
  };
  routeSelect.replaceChildren(...(routes.length ? [optgroup("Your routes", routes)] : []), optgroup("Samples", samples));
  if (current) routeSelect.value = current.id;
}

function drawMap() {
  const hasLine = Boolean(current?.steps.length);
  for (const tool of document.querySelectorAll(".route-tool")) /** @type {HTMLElement} */ (tool).hidden = !hasLine;
  if (!hasLine) closeColours();
  $("show-route").setAttribute("aria-pressed", String(showRoute));
  map.render(current, ticked, mode === "trace", showRoute);
}

/** One-way streets and turn rules apply on a bike and in a car, and the map may not know the latest. */
const ROAD_NOTES = {
  foot: "",
  bike: "Cycle routes keep to one-way streets as the map has them, but maps go out of date: follow the road signs.",
  car: "Driving routes keep to one-way streets as the map has them, but maps go out of date: follow the road signs.",
};

function render() {
  fillRouteSelect();
  routeName.value = current?.name ?? "";
  $("route-title").textContent = current?.name ?? "";
  for (const [id, profile] of /** @type {const} */ ([["walk", "foot"], ["bike", "bike"], ["drive", "car"]])) {
    $(id).setAttribute("aria-pressed", String(current?.profile === profile));
  }
  $("road-note").textContent = current ? ROAD_NOTES[current.profile] : "";
  if (current) settings.set("last", current.id);
  list.render(current, reversed, ticked);
  drawMap();
}

/** @param {Point} p */
function roundPoint(p) {
  return { lat: Math.round(p.lat * 1e6) / 1e6, lon: Math.round(p.lon * 1e6) / 1e6 };
}

setFaded(settings.get("faded") !== "no");
const savedColour = settings.get("colour") ?? "";
setColour(Object.hasOwn(ROUTE_COLOURS, savedColour) ? /** @type {RouteColour} */ (savedColour) : "blue");
render();
if (current) map.fit(current);
helpHide.checked = settings.get("help") === "hidden";
if (!helpHide.checked) helpDialog.showModal();
